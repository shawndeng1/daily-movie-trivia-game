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
  await migrate();
  await migrate();
  await prepareDay(day);
  expect(
    await rows(
      db,
      sql`SELECT scoring_version,snapshot,points,total FROM daily_challenges JOIN challenge_questions USING(day)
    JOIN player_submissions USING(day,round) JOIN game_sessions ON game_sessions.id=game_id`,
    ),
  ).toEqual([{ scoring_version: 1, snapshot, points: 619, total: 619 }]);
});
