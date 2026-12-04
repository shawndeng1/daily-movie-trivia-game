import { sql } from "drizzle-orm";
import { z } from "zod";
import {
  createDraft,
  freezeMovie,
  readDraft,
  publishLineup,
  validateLineup,
} from "./challenges";
import { rows, type Executor } from "./db";
import { GameError } from "./game";
import { dayOffset, isoDay } from "./rules";

const id = z.number().int().positive().max(2147483647);
const label = z.string().trim().min(1).max(120);
const day = z.iso.date();
const draft = { day, revision: id };
export const editCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), day }),
  z.object({
    action: z.literal("replace"),
    ...draft,
    round: z.number().int().min(1).max(7),
    movie: id,
  }),
  z.object({ action: z.literal("publish"), ...draft }),
  z.object({
    action: z.literal("movie"),
    movie: id,
    title: label,
    tier: z.number().int().min(1).max(7),
  }),
  z.object({
    action: z.literal("actor"),
    actor: id,
    name: label,
    aliases: z.array(label).max(60),
  }),
  z.object({
    action: z.literal("credit"),
    actor: id,
    movie: id,
    character: label.nullable(),
  }),
  z.object({
    action: z.literal("resolve"),
    caseId: z.uuid(),
    status: z.enum(["upheld", "dismissed"]),
  }),
  z.object({
    action: z.literal("adjust"),
    caseId: z.uuid(),
    delta: z.number().int().min(-7000).max(7000),
    previous: z.number().int(),
  }),
  z.object({
    action: z.literal("investigate"),
    game: z.uuid(),
    round: z.number().int().min(1).max(7),
  }),
  z.object({ action: z.literal("schedule"), enabled: z.boolean() }),
]);
export const editorialInput = z.object({
  reason: z.string().trim().min(3).max(300),
  command: editCommand,
});
type Edit = z.infer<typeof editorialInput>;
type Role = "administrator" | "editor";
export async function operator(tx: Executor, account: string, session: string) {
  const [row] = await rows<{ role: Role }>(
    tx,
    sql`SELECT r.role FROM editorial_roles r JOIN auth_user u ON u.id=r.account_id
    JOIN auth_session s ON s."userId"=u.id WHERE s.id=${session} AND s."expiresAt">clock_timestamp() AND r.account_id=${account} AND u."emailVerified" FOR SHARE OF r,u,s`,
  );
  if (!row) throw new GameError("Editorial access required.", 403);
  return row.role;
}
export async function audit(
  tx: Executor,
  who: string,
  action: string,
  target: string,
  reason: string,
  detail: object = {},
) {
  await tx.execute(
    sql`INSERT INTO editorial_audit(operator,action,target,reason,detail) VALUES(${who},${action},${target},${reason},${JSON.stringify(detail)}::jsonb)`,
  );
}
export async function edit(
  tx: Executor,
  who: string,
  role: Role,
  { command: c, reason }: Edit,
) {
  if (
    ["publish", "adjust", "schedule", "investigate"].includes(c.action) &&
    role !== "administrator"
  )
    throw new GameError("Administrator access required.", 403);
  let target: string,
    detail: object = {};
  if ("day" in c) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(412260)`);
    const today = isoDay();
    if (c.day <= today || c.day > dayOffset(today, 90))
      throw new GameError("Choose a future date within 90 days.", 400);
    target = c.day;
    if (c.action === "create") {
      if (!(await createDraft(tx, c.day)))
        throw new GameError("Edition already exists.");
    } else {
      const d = await readDraft(tx, c.day);
      if (!d || d.revision !== c.revision)
        throw new GameError("The edition has changed. Reload its preview.");
      if (c.action === "replace") {
        if (d.rounds.some((r, i) => i !== c.round - 1 && r.film.id === c.movie))
          throw new GameError("Each movie must be unique.", 400);
        detail = {
          round: c.round,
          from: d.rounds[c.round - 1].film.id,
          to: c.movie,
          revision: c.revision,
        };
        d.rounds[c.round - 1] = await freezeMovie(tx, c.movie, today);
        validateLineup(d.rounds);
        await tx.execute(
          sql`UPDATE edition_drafts SET rounds=${JSON.stringify(d.rounds)}::jsonb,edited=true,revision=revision+1 WHERE day=${c.day}`,
        );
      } else {
        await publishLineup(tx, c.day, d.rounds);
        detail = { revision: c.revision };
      }
    }
  } else if (
    c.action === "movie" ||
    c.action === "actor" ||
    c.action === "credit"
  ) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(412260)`);
    if (
      "movie" in c &&
      !(await rows(tx, sql`SELECT id FROM movies WHERE id=${c.movie}`)).length
    )
      throw new GameError("Unknown movie.", 400);
    if (
      "actor" in c &&
      !(await rows(tx, sql`SELECT id FROM actors WHERE id=${c.actor}`)).length
    )
      throw new GameError("Unknown actor.", 400);
    target = "movie" in c ? String(c.movie) : String(c.actor);
    if (c.action === "movie")
      await tx.execute(
        sql`INSERT INTO movie_edits VALUES(${c.movie},${c.title},${c.tier}) ON CONFLICT(movie_id) DO UPDATE SET title=excluded.title,tier=excluded.tier`,
      );
    if (c.action === "actor")
      await tx.execute(
        sql`INSERT INTO actor_edits VALUES(${c.actor},${c.name},${sql.param(c.aliases)}::text[]) ON CONFLICT(actor_id) DO UPDATE SET name=excluded.name,aliases=excluded.aliases`,
      );
    if (c.action === "credit")
      await tx.execute(
        sql`INSERT INTO credit_edits VALUES(${c.movie},${c.actor},${c.character}) ON CONFLICT(movie_id,actor_id) DO UPDATE SET character_name=excluded.character_name`,
      );
    detail = c;
  } else if (c.action === "investigate") {
    target = c.game;
    const created = await rows(
      tx,
      sql`INSERT INTO review_cases(game_id,round,note) SELECT g.id,${c.round},${reason} FROM ranked_games g JOIN player_submissions s ON s.game_id=g.id AND s.round=${c.round} WHERE g.id=${target} ON CONFLICT DO NOTHING RETURNING id`,
    );
    if (!created.length)
      throw new GameError("No eligible finish or a case already exists.");
    detail = { case: created[0], round: c.round };
  } else if (c.action === "schedule") {
    target = "catalog";
    await tx.execute(
      sql`UPDATE job_status SET enabled=${c.enabled} WHERE name='catalog'`,
    );
    detail = { enabled: c.enabled };
  } else {
    const [dispute] = await rows<{ game_id: string; status: string }>(
      tx,
      sql`SELECT game_id,status FROM review_cases WHERE id=${c.caseId} FOR UPDATE`,
    );
    if (!dispute) throw new GameError("Review case unavailable.", 404);
    target = dispute.game_id;
    if (c.action === "resolve") {
      if (dispute.status === "appealed" && role !== "administrator")
        throw new GameError("Administrator appeal review required.", 403);
      await tx.execute(
        sql`UPDATE review_cases SET status=${c.status},resolution=${reason},resolved_at=now() WHERE id=${c.caseId}`,
      );
      detail = { caseId: c.caseId, from: dispute.status, to: c.status };
    } else {
      const [game] = await rows<{ total: number; maximum: number }>(
        tx,
        sql`SELECT total,7*round_max AS maximum FROM game_sessions g JOIN edition_scales USING(day) WHERE id=${target} AND mode='official' AND NOT superseded AND finished_at IS NOT NULL FOR UPDATE OF g`,
      );
      if (!game || (dispute.status !== "upheld" && c.delta !== 0))
        throw new GameError("An upheld case and eligible finish are required.");
      const [current] = await rows<{ delta: number }>(
        tx,
        sql`SELECT delta FROM ranking_adjustments WHERE game_id=${target}`,
      );
      if (
        c.previous !== (current?.delta ?? 0) ||
        game.total + c.delta < 0 ||
        game.total + c.delta > game.maximum
      )
        throw new GameError(
          "Check the previous adjustment and resulting total.",
        );
      await tx.execute(
        sql`INSERT INTO ranking_adjustments VALUES(${target},${c.delta}) ON CONFLICT(game_id) DO UPDATE SET delta=excluded.delta`,
      );
      detail = {
        caseId: c.caseId,
        from: c.previous,
        to: c.delta,
        awarded: game.total,
      };
    }
  }
  await audit(tx, who, c.action, target, reason, detail);
}

export async function dashboard(
  tx: Executor,
  role: Role,
  date: string,
  search: string,
) {
  const today = isoDay();
  const calendar = await rows(
    tx,
    sql`SELECT d::date::text AS day,coalesce(p.scoring_version,e.scoring_version) AS scoring_version,CASE WHEN p.day IS NOT NULL THEN 'published' WHEN e.edited THEN 'awaiting approval' WHEN e.day IS NOT NULL THEN 'scheduled' ELSE 'missing' END AS state
    FROM generate_series(${today}::date,${today}::date+30,interval '1 day') d LEFT JOIN daily_challenges p ON p.day=d::date LEFT JOIN edition_drafts e ON e.day=d::date ORDER BY d`,
  );
  const draft = await readDraft(tx, date);
  const preview = draft && {
    rounds: draft.rounds,
    revision: draft.revision,
    scoringVersion: draft.scoring_version,
  };
  const movies = await rows(
    tx,
    sql`SELECT m.id,coalesce(e.title,m.title) AS title,coalesce(e.tier,m.tier) AS tier FROM movies m LEFT JOIN movie_edits e ON e.movie_id=m.id WHERE m.eligible AND (coalesce(e.title,m.title) ILIKE ${"%" + search + "%"} OR m.id::text=${search}) ORDER BY title LIMIT 30`,
  );
  const actors = await rows(
    tx,
    sql`SELECT a.id,coalesce(e.name,a.name) AS name,coalesce(e.aliases,ARRAY(SELECT alias FROM actor_aliases x WHERE x.actor_id=a.id)) AS aliases FROM actors a LEFT JOIN actor_edits e ON e.actor_id=a.id WHERE coalesce(e.name,a.name) ILIKE ${"%" + search + "%"} OR a.id::text=${search} ORDER BY name LIMIT 30`,
  );
  const cases = await rows(
    tx,
    sql`SELECT c.id,c.game_id,c.status,c.note,c.appeal_note,c.resolution,c.round,g.day::text,g.total AS awarded,sc.round_max*7 AS maximum,sc.scoring_version,g.superseded,coalesce(a.delta,0) AS adjustment,
    s.points,s.outcome,(SELECT actor->>'name' FROM jsonb_array_elements(q.snapshot->'cast') actor WHERE (actor->>'id')::int=s.actor_id) AS matched_performer,q.snapshot->'film'->>'title' AS film FROM review_cases c JOIN game_sessions g ON g.id=c.game_id JOIN edition_scales sc ON sc.day=g.day JOIN player_submissions s ON s.game_id=g.id AND s.round=c.round JOIN challenge_questions q ON q.day=g.day AND q.round=c.round LEFT JOIN ranking_adjustments a ON a.game_id=g.id ORDER BY (c.id::text=${search} OR g.id::text=${search}) DESC,(c.status IN ('open','appealed')) DESC,c.created_at ASC LIMIT 100`,
  );
  const participation = await rows(
    tx,
    sql`SELECT day::text,count(*)::int AS started,count(finished_at)::int AS finished FROM official_games WHERE day>=${dayOffset(today, -30)} GROUP BY day ORDER BY day DESC`,
  );
  const answers = await rows(
    tx,
    sql`SELECT round,outcome,actor_id,count(*)::int AS picks FROM official_submissions WHERE day=${date} GROUP BY round,outcome,actor_id ORDER BY round,picks DESC LIMIT 300`,
  );
  const scores = await rows(
    tx,
    sql`SELECT least(total/round_max,6)*round_max AS band_start,7*round_max AS maximum,count(*)::int AS players FROM ranked_games JOIN edition_scales USING(day) WHERE day=${date} GROUP BY 1,2 ORDER BY 1`,
  );
  const catalog = await rows(
    tx,
    sql`SELECT count(*) FILTER(WHERE reason IS NULL)::int AS accepted,count(*) FILTER(WHERE reason IS NOT NULL)::int AS rejected,max(checked_at) AS last_review FROM catalog_reviews`,
  );
  const base = {
    role,
    calendar,
    preview: preview ?? null,
    movies,
    actors,
    cases,
    participation,
    answers,
    scores,
    catalog,
  };
  if (role !== "administrator") return base;
  const flags = await rows(
    tx,
    sql`SELECT id AS game,day::text,total,round_max*7 AS maximum,extract(epoch FROM finished_at-started_at)::int AS seconds FROM ranked_games JOIN edition_scales USING(day)
    WHERE day>=${dayOffset(today, -7)} AND finished_at-started_at<interval '8 seconds' ORDER BY day DESC LIMIT 40`,
  );
  const jobs = await rows(
    tx,
    sql`SELECT name,state,enabled,started_at,completed_at FROM job_status ORDER BY name`,
  );
  const errors = await rows(
    tx,
    sql`SELECT area,last_seen,request_id,occurrences::text FROM operational_errors ORDER BY last_seen DESC`,
  );
  const history = await rows(
    tx,
    sql`SELECT id::text,at,operator,action,target,reason,detail FROM editorial_audit ORDER BY (target=${search} OR coalesce(detail->>'caseId','')=nullif(${search},'')) DESC NULLS LAST,id DESC LIMIT 60`,
  );
  return { ...base, flags, jobs, errors, history };
}
