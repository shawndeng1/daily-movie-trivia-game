import { expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { database, migrate, rows } from "../src/server/db";
import { playerRecords } from "../src/server/records";
import { isolatedDatabase } from "./test-database";

isolatedDatabase();
it.runIf(process.env.LEADERBOARD_SCALE_TEST === "1")(
  "pages standings for 2,000 synthetic players across 28 editions",
  async () => {
    await migrate();
    const db = await database();
    await db.execute(sql`INSERT INTO users(id,display_name,public_alias)
    SELECT gen_random_uuid(),'Test player','Viewer '||n FROM generate_series(1,2000) n`);
    await db.execute(sql`INSERT INTO daily_challenges(day,scoring_version)
    SELECT date '2026-06-01'+n,2 FROM generate_series(0,27) n`);
    await db.execute(sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline,total,finished_at)
    SELECT gen_random_uuid(),u.id,c.day,7,'results',now(),(ascii(left(u.id::text,1))*extract(day FROM c.day)::int)%7001,now()
    FROM users u CROSS JOIN daily_challenges c`);
    await db.execute(sql`ANALYZE game_sessions`);
    const [viewer] = await rows<{ id: string }>(
      db,
      sql`SELECT id FROM users ORDER BY id LIMIT 1`,
    );
    for (const period of ["daily", "weekly", "monthly", "all"]) {
      const start = performance.now();
      const board = await playerRecords(db, viewer.id, "2026-06-28", period, {
        view: "Leaderboard",
        page: 50,
      });
      expect(board.leaders).toHaveLength(20);
      expect(board.personalRank?.mine).toBe(true);
      console.info(
        "Standings with 56,000 results",
        period,
        Math.round(performance.now() - start),
        "ms",
      );
    }
  },
  120000,
);

it("starts a fresh report snapshot for arrivals during a read and recovers after a failed read", async () => {
  const { createReportBatch } = await import("../src/server/report-batch");
  const read = createReportBatch<string>();
  const db = await database();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const batches: string[][] = [];
  async function fetchPage(users: string[]) {
    const snapshot = batches.push(users);
    if (snapshot === 1) {
      started.resolve();
      await release.promise;
      throw new Error("Read interrupted");
    }
    return (viewer: string) => snapshot + "/" + viewer;
  }
  const first = read(db, "page", "first", fetchPage);
  await started.promise;
  const later = Promise.all(
    ["second", "third"].map((viewer) => read(db, "page", viewer, fetchPage)),
  );
  const failed = expect(first).rejects.toThrow("Read interrupted");
  release.resolve();
  await failed;
  expect(await later).toEqual(["2/second", "2/third"]);
  expect(batches).toEqual([["first"], ["second", "third"]]);
  expect(await read(db, "page", "third", fetchPage)).toBe("3/third");
});
