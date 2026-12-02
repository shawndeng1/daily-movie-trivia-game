import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { database, migrate, rows } from "../src/server/db";
import { prepareDay, type Snapshot } from "../src/server/challenges";
import { isolatedDatabase } from "./test-database";

isolatedDatabase();
it("upgrades a Milestone 1 database while preserving its published score and edition", async () => {
  const db = await database();
  await db.execute(
    sql`CREATE TABLE schema_migrations(name text PRIMARY KEY,applied_at timestamptz DEFAULT now())`,
  );
  for (const name of [
    "001_initial.sql",
    "002_command_limits.sql",
    "003_live_distribution_index.sql",
  ]) {
    for (const statement of (await readFile("migrations/" + name, "utf8"))
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean))
      await db.execute(sql.raw(statement));
    await db.execute(sql`INSERT INTO schema_migrations(name) VALUES(${name})`);
  }
  const user = randomUUID(),
    id = randomUUID(),
    day = "2025-12-31";
  const snapshot: Snapshot = {
    film: {
      id: 1,
      title: "Published film",
      year: 1985,
      genres: ["Drama"],
      poster: "/poster.jpg",
    },
    cast: [
      {
        id: 1,
        name: "Original Name",
        billing: 0,
        aliases: [],
        character: "Lead",
        photo: null,
        popularity: 1,
        points: 619,
      },
    ],
  };
  await db.execute(
    sql`INSERT INTO users(id,display_name) VALUES(${user},'Returning viewer')`,
  );
  await db.execute(
    sql`INSERT INTO anonymous_sessions(id,user_id) VALUES(${randomUUID()},${user})`,
  );
  await db.execute(sql`INSERT INTO movies(id,title,original_title,release_year,poster,genres,country,tier,popularity,votes) VALUES
    (1,'Published film','Published film',1985,'/poster.jpg',ARRAY['Drama'],'US',2,5,100)`);
  await db.execute(sql`INSERT INTO actors VALUES(1,'Original Name',1,null)`);
  await db.execute(
    sql`INSERT INTO daily_challenges(day,scoring_version) VALUES(${day},1)`,
  );
  await db.execute(
    sql`INSERT INTO challenge_questions VALUES(${day},1,1,${JSON.stringify(snapshot)}::jsonb)`,
  );
  await db.execute(sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline,total) VALUES
    (${id},${user},${day},1,'reveal',now(),619)`);
  await db.execute(sql`INSERT INTO player_submissions(game_id,day,round,actor_id,outcome,points)
    VALUES(${id},${day},1,1,'correct',619)`);
  // Stop at the actual 1.5 schema with a live deadline before applying 005.
  const baseline = "004_catalog_and_game.sql";
  for (const statement of (await readFile("migrations/" + baseline, "utf8"))
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await db.execute(sql.raw(statement));
  await db.execute(
    sql`INSERT INTO schema_migrations(name) VALUES(${baseline})`,
  );
  const before = await rows(
    db,
    sql`SELECT id,deadline,phase,round,total FROM game_sessions`,
  );
  const upgrade = await readFile(
    "migrations/005_accounts_and_practice.sql",
    "utf8",
  );
  await expect(
    db.transaction(async (tx) => {
      for (const stmt of upgrade
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean))
        await tx.execute(sql.raw(stmt));
      expect(
        await rows(
          tx,
          sql`SELECT id,deadline,phase,round,total FROM official_games`,
        ),
      ).toEqual(before);
      throw new Error("rehearsed rollback");
    }),
  ).rejects.toThrow("rehearsed rollback");
  expect(
    await rows(db, sql`SELECT to_regclass('official_games')::text AS migrated`),
  ).toEqual([{ migrated: null }]);
  expect(
    await rows(
      db,
      sql`SELECT id,deadline,phase,round,total FROM game_sessions`,
    ),
  ).toEqual(before);
  // Materialize a signed-in M2 player alongside the existing guest history.
  for (const stmt of upgrade
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await db.execute(sql.raw(stmt));
  await db.execute(
    sql`INSERT INTO schema_migrations(name) VALUES('005_accounts_and_practice.sql')`,
  );
  const account = randomUUID(),
    player = randomUUID();
  await db.execute(
    sql`INSERT INTO auth_user VALUES(${account},'Account','upgrade@example.test',false,null,now(),now())`,
  );
  await db.execute(
    sql`INSERT INTO users(id,account_id,display_name) VALUES(${player},${account},'Player')`,
  );
  await db.execute(
    sql`INSERT INTO auth_session(id,token,"userId","expiresAt","createdAt","updatedAt") VALUES(${randomUUID()},'fixture-token',${account},now()+interval '1 day',now(),now())`,
  );
  const capture = () =>
    rows(
      db,
      sql`SELECT (SELECT jsonb_agg(a) FROM auth_session a) AS sessions,(SELECT jsonb_agg(a) FROM auth_user a) AS accounts,
    (SELECT jsonb_agg(a) FROM anonymous_sessions a) AS grants,(SELECT jsonb_agg(g) FROM game_sessions g) AS games,
    (SELECT jsonb_agg(q) FROM challenge_questions q) AS lineup,(SELECT jsonb_agg(s) FROM player_submissions s) AS submissions`,
    );
  const previous = await capture();
  await migrate();
  await migrate();
  expect(await capture()).toEqual(previous);
  expect(
    await rows(
      db,
      sql`SELECT id,deadline,phase,round,total FROM official_games`,
    ),
  ).toEqual(before);
  expect(
    await rows(db, sql`SELECT public_alias FROM users WHERE id=${user}`),
  ).toEqual([{ public_alias: "Returning viewer" }]);
  await prepareDay(day);
  expect(
    await rows(
      db,
      sql`SELECT scoring_version,snapshot,points,total FROM daily_challenges JOIN challenge_questions USING(day)
    JOIN player_submissions USING(day,round) JOIN game_sessions ON game_sessions.id=game_id`,
    ),
  ).toEqual([{ scoring_version: 1, snapshot, points: 619, total: 619 }]);
});
