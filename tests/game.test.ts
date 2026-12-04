import { beforeAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { database, rows, migrate } from "../src/server/db";
import { prepareDay, type Snapshot } from "../src/server/challenges";
import { importFilm } from "../src/server/catalog";
import { isoDay, dayOffset, freezeScores } from "../src/server/rules";
import { loadState, perform, submissionTime } from "../src/server/game";
import { isolatedDatabase } from "./test-database";
import { settlementMs } from "../src/lib/contracts";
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
      now += 25000 + settlementMs;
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
    loadState(player, "Resume", undefined, deadline + settlementMs),
    loadState(player, "Resume", undefined, deadline + settlementMs),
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
  expect(updated.snapshot.cast[0].points).toBeLessThanOrEqual(actor.points);
  expect((await read(past))[0]).toEqual(first);
});

it("uses complete server-observed input at the exclusive deadline, even when processing is queued", () => {
  const deadline = start + 25000;
  for (const delay of [0, 1, 400, settlementMs - 2]) {
    expect(
      submissionTime(deadline - 1 + delay, delay, deadline, "answer"),
    ).toBe(deadline - 1);
    for (const late of [0, 1]) {
      expect(() =>
        submissionTime(deadline + late + delay, delay, deadline, "answer"),
      ).toThrow("Time is up");
    }
  }
  expect(
    submissionTime(
      deadline + settlementMs,
      settlementMs + 1,
      deadline,
      "answer",
    ),
  ).toBe(deadline);
  expect(() => submissionTime(start + 15, 16, deadline, "answer")).toThrow(
    "had not started",
  );
});

it("settles an on-time answer across UTC rollover without reopening the old edition", async () => {
  const db = await database();
  const { id: player } = (await identity())!;
  const [question] = await rows<{ name: string }>(
    db,
    sql`SELECT snapshot->'cast'->0->>'name' AS name FROM challenge_questions WHERE day=${day} AND round=1`,
  );
  const midnight = Date.parse(dayOffset(day, 1));
  const answer = {
    action: "answer",
    round: 1,
    day,
    answer: question.name,
  } as const;
  await perform(player, { action: "start", day }, midnight - 10000);
  await expect(perform(player, answer, midnight + 1)).rejects.toThrow(
    "new daily",
  );
  await expect(
    perform(
      player,
      answer,
      midnight + settlementMs,
      false,
      performance.now() - 2 * settlementMs,
    ),
  ).rejects.toThrow("new daily");
  await perform(player, answer, midnight + 100, false, performance.now() - 300);
  const outcomes = await rows(
    db,
    sql`SELECT s.outcome FROM game_sessions g JOIN player_submissions s ON s.game_id=g.id WHERE g.user_id=${player}`,
  );
  expect(outcomes).toEqual([{ outcome: "correct" }]);
  await expect(
    perform(player, { action: "next", day, round: 1 }, midnight + 101),
  ).rejects.toThrow("new daily");
});

it.runIf(process.env.TEST_DATABASE_URL)(
  "accepts a complete HTTP command held behind a database lock and rejects a forged arrival",
  async () => {
    const { POST, GET } = await import("../src/app/api/game/route");
    const { NextRequest } = await import("next/server");
    const { setTimeout: delay } = await import("node:timers/promises");
    const db = await database(),
      guest = (await identity())!;
    const request = (body?: object) =>
      new NextRequest("http://localhost:3000/api/game?view=Daily%20challenge", {
        method: body ? "POST" : "GET",
        headers: {
          "content-type": "application/json",
          cookie: "cast_session=" + guest.cookie,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    await GET(request());
    await POST(request({ action: "start", day }));
    const [q] = await rows<{ name: string }>(
      db,
      sql`SELECT snapshot->'cast'->0->>'name' AS name FROM challenge_questions WHERE day=${day} AND round=1`,
    );
    const command = { action: "answer", round: 1, day, answer: q.name };
    // Keep the handler waiting on the user lock until after the exclusive deadline.
    let response: Promise<Response> | undefined;
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM users WHERE id=${guest.id} FOR UPDATE`,
      );
      await tx.execute(
        sql`UPDATE game_sessions SET deadline=clock_timestamp()+interval '400 milliseconds' WHERE user_id=${guest.id}`,
      );
      response = POST(request(command));
      await delay(650);
    });
    expect((await (await response!).json()).game.reveal.outcome).toBe(
      "correct",
    );
    expect((await POST(request(command))).status).toBe(409);
    await POST(request({ action: "next", day, round: 1 }));
    await db.execute(
      sql`UPDATE game_sessions SET deadline=clock_timestamp()-interval '2 seconds' WHERE user_id=${guest.id}`,
    );
    const late = await POST(
      request({ ...command, round: 2, received: 0, now: 0, submittedAt: 0 }),
    );
    expect((await late.json()).game.reveal.outcome).toBe("timeout");
  },
);
