import { sql } from "drizzle-orm";
import { database, rows } from "@/server/db";
import { observe } from "@/server/telemetry";
import { schedulerAuthorized } from "@/server/scheduler-auth";
import { validateLineup, type Snapshot } from "@/server/challenges";
import { isoDay } from "@/server/rules";

export const dynamic = "force-dynamic";
export const GET = observe("health", async (request) => {
  const deep = new URL(request.url).searchParams.get("scope") === "jobs";
  if (deep && !schedulerAuthorized(request))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  const db = await database();
  const ready = await rows(
    db,
    sql`SELECT 1 FROM schema_migrations WHERE name='009_discrete_rarity.sql'`,
  );
  if (!ready.length || !deep)
    return Response.json(
      { ready: !!ready.length },
      { status: ready.length ? 200 : 503 },
    );
  const day = isoDay();
  const dates = await rows<{ lineup: Snapshot[] | null; version: number }>(
    db,
    sql`SELECT coalesce(p.scoring_version,e.scoring_version) AS version,coalesce((SELECT jsonb_agg(q.snapshot ORDER BY round) FROM challenge_questions q WHERE q.day=d::date),e.scheduled) AS lineup
    FROM generate_series(${day}::date,${day}::date+30,interval '1 day') d LEFT JOIN daily_challenges p ON p.day=d::date LEFT JOIN edition_drafts e ON e.day=d::date`,
  );
  const invalid = dates.filter((d) => {
    try {
      validateLineup(d.lineup ?? [], d.version);
      return false;
    } catch {
      return true;
    }
  }).length;
  const jobs = await rows<{ name: string; healthy: boolean }>(
    db,
    sql`SELECT name, (NOT enabled OR
    CASE WHEN state='running' THEN started_at>now()-interval '3 hours'
         ELSE state='ok' AND completed_at>now()-interval '28 hours' END) AS healthy FROM job_status`,
  );
  const healthy = invalid === 0 && jobs.every((j) => j.healthy);
  return Response.json(
    { healthy, missingOrInvalid: invalid, jobs },
    { status: healthy ? 200 : 503 },
  );
});
