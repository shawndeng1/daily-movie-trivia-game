import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { sql } from "drizzle-orm";
import { database, rows } from "./db";
import { prepareWindow } from "./challenges";
import { syncCatalog } from "./catalog-sync";

import { integerSetting } from "./config";

export async function prune() {
  const db = await database();
  const grantGrace = integerSetting("EXPIRED_GRANT_DAYS", 7);
  const historyDays = integerSetting("UNCLAIMED_HISTORY_DAYS", 365);
  const throttleMinutes = integerSetting("THROTTLE_RETENTION_MINUTES", 10);
  const auditDays = integerSetting("AUDIT_RETENTION_DAYS", 730);
  await db.transaction(async (tx) => {
    await tx.execute(sql`WITH expired AS (
      DELETE FROM anonymous_sessions WHERE expires_at < now() - make_interval(days=>${grantGrace}) RETURNING user_id,expires_at
    ) UPDATE users u SET unclaimed_since=e.expires_at FROM expired e WHERE u.id=e.user_id AND u.account_id IS NULL`);
    const stale = sql`u.account_id IS NULL AND u.unclaimed_since < now()-make_interval(days=>${historyDays})
      AND NOT EXISTS(SELECT 1 FROM anonymous_sessions a WHERE a.user_id=u.id)`;
    // Retain official cohorts, contribution counts, published scores and ranking order.
    await tx.execute(
      sql`DELETE FROM player_submissions s USING game_sessions g,users u WHERE s.game_id=g.id AND g.user_id=u.id AND g.mode='practice' AND ${stale}`,
    );
    await tx.execute(
      sql`DELETE FROM game_sessions g USING users u WHERE g.user_id=u.id AND g.mode='practice' AND ${stale}`,
    );
    await tx.execute(
      sql`DELETE FROM users u WHERE ${stale} AND NOT EXISTS(SELECT 1 FROM game_sessions g WHERE g.user_id=u.id)`,
    );
    await tx.execute(
      sql`UPDATE users u SET display_name='Archived viewer',public_alias='Archived viewer',publish_name=false,unclaimed_since=NULL WHERE ${stale}`,
    );
    await tx.execute(
      sql`DELETE FROM auth_throttle WHERE window_start < now()-make_interval(mins=>${throttleMinutes})`,
    );
    await tx.execute(
      sql`DELETE FROM auth_verification WHERE "expiresAt"<now()`,
    );
    await tx.execute(sql`DELETE FROM auth_session WHERE "expiresAt"<now()`);
    await tx.execute(
      sql`DELETE FROM editorial_audit WHERE action <> 'adjust' AND at<now()-make_interval(days=>${auditDays})`,
    );
    await tx.execute(
      sql`DELETE FROM review_cases WHERE status IN ('upheld','dismissed') AND resolved_at<now()-make_interval(days=>${auditDays}) AND NOT EXISTS(SELECT 1 FROM ranking_adjustments a WHERE a.game_id=review_cases.game_id AND a.delta<>0)`,
    );
  });
}

type Job = "daily" | "catalog" | "retention";
const active = new Set<Job>();
const locks = { daily: 414201, catalog: 414202, retention: 414203 };
export async function runJob(name: Job, work?: () => Promise<unknown>) {
  const db = await database();
  if (active.has(name)) return "busy";
  active.add(name);
  const client = process.env.DATABASE_URL
    ? new Client({
        connectionString:
          process.env.JOB_DATABASE_URL || process.env.DATABASE_URL,
      })
    : null;
  const id = randomUUID();
  try {
    // A dedicated direct connection owns the lock through all checkpoint commits.
    if (client) {
      await client.connect();
      if (
        !(
          await client.query("SELECT pg_try_advisory_lock($1) AS acquired", [
            locks[name],
          ])
        ).rows[0].acquired
      )
        return "busy";
    }
    const claimed = await rows(
      db,
      sql`UPDATE job_status SET run_id=${id},started_at=now(),completed_at=NULL,state='running' WHERE name=${name} AND enabled RETURNING name`,
    );
    if (!claimed.length) return "paused";
    try {
      if (work) await work();
      else if (name === "daily") await prepareWindow();
      else if (name === "retention") await prune();
      else {
        if (!process.env.TMDB_READ_TOKEN)
          throw new Error("Catalog credentials missing");
        await syncCatalog(process.env.TMDB_READ_TOKEN);
      }
      await db.execute(
        sql`UPDATE job_status SET state='ok',completed_at=now() WHERE name=${name} AND run_id=${id}`,
      );
      return "ok";
    } catch (error) {
      await db.execute(
        sql`UPDATE job_status SET state='failed',completed_at=now() WHERE name=${name} AND run_id=${id}`,
      );
      throw error;
    }
  } finally {
    active.delete(name);
    if (client) await client.end();
  }
}
