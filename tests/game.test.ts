import { beforeAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { database, rows, migrate } from "../src/server/db";
import { prepareDay, type Snapshot } from "../src/server/challenges";
import { importFilm } from "../src/server/catalog";
import { isoDay } from "../src/server/rules";
import { loadState, perform } from "../src/server/game";
const day = isoDay(),
  start = Date.parse(day + "T12:00:00Z"),
  id = randomUUID(),
  other = randomUUID();
beforeAll(async () => {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "";
  process.env.LOCAL_DB_DIR = "memory://";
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
