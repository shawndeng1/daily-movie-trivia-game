import { beforeAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { database, rows, migrate } from "../src/server/db";
import { prepareDay, type Snapshot } from "../src/server/challenges";
import { importFilm } from "../src/server/catalog";
import { isoDay, dayOffset, freezeScores } from "../src/server/rules";
import { loadState, perform } from "../src/server/game";
import { isolatedDatabase } from "./test-database";
import { identity } from "../src/server/identity";
isolatedDatabase();
const day = isoDay(),
  start = Date.parse(day + "T12:00:00Z"),
  id = randomUUID(),
  other = randomUUID();
beforeAll(async () => {
  await migrate();
  for (let tier = 1; tier <= 7; tier++) {
    await importFilm({
      id: 2000000000 + tier,
      title: "Test film " + tier,
      originalTitle: "Test film " + tier,
      year: 1980 + tier,
      poster: "/test.jpg",
      genres: ["Drama"],
      country: "US",
      tier,
      popularity: 1,
      votes: 5,
      franchise: null,
      cast: ["Alex One", "Blair Two", "Casey Three", "Drew Four"].map(
        (name, i) => ({
          id: -2000000000 + i,
          name,
          character: "Role " + i,
          billing: i,
          popularity: 1,
          aliases: [],
          photo: null,
        }),
      ),
    });
  }
  await migrate();
  await prepareDay(day);
  const db = await database();
  for (const user of [id, other])
    await db.execute(
      sql`INSERT INTO users(id,display_name) VALUES(${user},'Test viewer')`,
    );
});
it("runs one complete official game, enforces the deadline and freezes scoring across players", async () => {
  const db = await database();
  const [first] = await rows<{ snapshot: Snapshot }>(
    db,
    sql`SELECT snapshot FROM challenge_questions WHERE day=${day} AND round=1`,
  );
  await perform(id, { action: "start", day }, start);
  const state = await loadState(id, "Test", undefined, start);
  expect(state.game?.round).toBe(1);
  expect(state.game?.deadline).toBe(start + 25000);
  expect(JSON.stringify(state)).not.toContain('"cast"');
  expect(state.game?.rounds).toBeUndefined();
  await expect(
    perform(id, { action: "skip", day, round: 2 }, start + 1),
  ).rejects.toThrow();
  const cmd = {
    action: "answer",
    day,
    round: 1,
    answer: first.snapshot.cast[0].name,
  } as const;
  const both = await Promise.allSettled([
    perform(id, cmd, start + 1000),
    perform(id, cmd, start + 1000),
  ]);
  expect(both.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const firstResult = (await loadState(id, "Test", undefined, start + 1500))
    .game!;
  expect(firstResult.reveal?.points).toBe(first.snapshot.cast[0].points);
  expect(firstResult.reveal?.percent).toBeNull();
  await perform(other, { action: "start", day }, start + 3000);
  await perform(other, cmd, start + 4000);
  expect(
    (await loadState(other, "Test", undefined, start + 4000)).game?.total,
  ).toBe(firstResult.total);
  let now = start + 5000;
  for (let round = 2; round <= 7; round++) {
    await perform(id, { action: "next", day, round: round - 1 }, now);
    if (round === 2) {
      await expect(
        perform(id, { action: "timeout", day, round }, now + 1),
      ).rejects.toThrow();
      now += 25000;
      await perform(
        id,
        { action: "answer", day, round, answer: "Any name" },
        now,
      );
      expect(
        (await loadState(id, "Test", undefined, now)).game?.reveal?.outcome,
      ).toBe("timeout");
    } else await perform(id, { action: "skip", day, round }, now + 1);
    now += 1000;
  }
  await perform(id, { action: "next", day, round: 7 }, now);
  await perform(id, { action: "start", day }, now + 1);
  const end = await loadState(id, "Test", undefined, now);
  expect(end.game?.phase).toBe("results");
  expect(end.game?.rounds).toHaveLength(7);
  expect(end.history[0].correct).toBe(1);
  expect(end.game?.total).toBe(firstResult.total);
  expect(end.game?.rank).toBe(1);
  await prepareDay(day);
  const [saved] = await rows<{ snapshot: Snapshot }>(
    db,
    sql`SELECT snapshot FROM challenge_questions WHERE day=${day} AND round=1`,
  );
  expect(saved.snapshot).toEqual(first.snapshot);
});

it("rejects invalid or expired mutation identities without allocating another player", async () => {
  process.env.SESSION_SECRET = "a-test-secret-long-enough-for-signed-cookies";
  const db = await database();
  const issued = await identity();
  expect((await identity(issued!.cookie, false))?.id).toBe(issued!.id);
  await db.execute(
    sql`UPDATE anonymous_sessions SET expires_at=now()+interval '14 days' WHERE id=${issued!.sessionId}`,
  );
  expect((await identity(issued!.cookie, false))?.setCookie).toBe(true);
  const users = () => rows(db, sql`SELECT id FROM users`);
  const before = await users();
  expect(await identity("invalid", false)).toBeNull();
  await db.execute(
    sql`UPDATE anonymous_sessions SET expires_at=now()-interval '1 second' WHERE id=${issued!.sessionId}`,
  );
  expect(await identity(issued!.cookie, false)).toBeNull();
  expect(await users()).toHaveLength(before.length);
});
it("serializes concurrent starts and records one timeout across simultaneous resumes", async () => {
  const db = await database(),
    player = randomUUID();
  await db.execute(
    sql`INSERT INTO users(id,display_name) VALUES(${player},'Resume')`,
  );
  await Promise.all([
    perform(player, { action: "start", day }, start),
    perform(player, { action: "start", day }, start + 100),
  ]);
  const deadline = (await loadState(player, "Resume", undefined, start)).game!
    .deadline;
  const both = await Promise.all([
    loadState(player, "Resume", undefined, deadline),
    loadState(player, "Resume", undefined, deadline),
  ]);
  expect(both.map((s) => s.game?.reveal?.outcome)).toEqual([
    "timeout",
    "timeout",
  ]);
  const saved = await rows(
    db,
    sql`SELECT 1 FROM player_submissions s JOIN game_sessions g ON s.game_id=g.id WHERE g.user_id=${player}`,
  );
  expect(saved).toHaveLength(1);
  await expect(
    perform(
      player,
      { action: "next", day, round: 1 },
      Date.parse(day) + 86400000,
    ),
  ).rejects.toThrow("new daily");
});

it("trains the next edition from earlier correct picks and keeps skips out of actor rarity", async () => {
  const db = await database(),
    past = dayOffset(day, -4),
    next = dayOffset(past, 1);
  await prepareDay(past);
  const read = async (date: string) =>
    rows<{ movie_id: number; snapshot: Snapshot }>(
      db,
      sql`SELECT movie_id,snapshot FROM challenge_questions WHERE day=${date} ORDER BY round`,
    );
  const first = (await read(past))[0],
    actor = first.snapshot.cast[0];
  const when = Date.parse(past + "T12:00:00Z");
  for (const player of [id, other])
    await perform(player, { action: "start", day: past }, when);
  await perform(
    id,
    { action: "answer", day: past, round: 1, answer: actor.name },
    when + 1,
  );
  await perform(other, { action: "skip", day: past, round: 1 }, when + 1);
  await prepareDay(next);
  const updated = (await read(next)).find(
    (q) => q.movie_id === first.movie_id,
  )!;
  expect(updated.snapshot.cast).toEqual(
    freezeScores(first.snapshot.cast, { [actor.id]: 1 }),
  );
  expect(updated.snapshot.cast[0].points).toBeLessThan(actor.points);
  expect((await read(past))[0]).toEqual(first);
});
