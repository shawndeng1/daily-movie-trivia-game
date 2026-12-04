import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { database, rows, type Executor } from "./db";
import { dayOffset, edition, isoDay, matchActor } from "./rules";
import { playerRecords, type RecordOptions } from "./records";
import type { Snapshot } from "./challenges";
import { settlementMs } from "../lib/contracts";
import type {
  Game,
  Outcome,
  RecordEntry,
  Reveal,
  State,
} from "../lib/contracts";

export class GameError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export const Command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), day: z.iso.date() }),
  z.object({
    action: z.literal("answer"),
    day: z.iso.date(),
    round: z.number().int().min(1).max(7),
    answer: z.string().trim().min(1).max(120),
  }),
  z.object({
    action: z.enum(["skip", "timeout", "next"]),
    day: z.iso.date(),
    round: z.number().int().min(1).max(7),
  }),
]);
type Command = z.infer<typeof Command>;
interface Session {
  id: string;
  day: string;
  phase: Game["phase"];
  round: number;
  deadline: string | Date;
  total: number;
}
interface Submission {
  round: number;
  actor_id: number | null;
  outcome: Outcome;
  points: number;
}
async function getSession(
  db: Executor,
  user: string,
  day: string,
  mode: "official" | "practice",
) {
  return (
    await rows<Session>(
      db,
      sql`SELECT id,day::text,phase,round,deadline,total FROM game_sessions
    WHERE user_id=${user} AND day=${day} AND mode=${mode} AND NOT superseded FOR UPDATE`,
    )
  )[0];
}
async function question(db: Executor, g: Session, round = g.round) {
  const [q] = await rows<{ snapshot: Snapshot }>(
    db,
    sql`SELECT snapshot FROM challenge_questions WHERE day=${g.day} AND round=${round}`,
  );
  return q.snapshot;
}
async function resolveRound(
  db: Executor,
  g: Session,
  action: "answer" | "skip" | "timeout",
  answer = "",
  now = Date.now(),
  practice = false,
) {
  const expired = now >= new Date(g.deadline).getTime();
  if (action === "timeout" && !expired)
    throw new GameError("This round is still open.");
  const actor =
    !expired && action === "answer"
      ? matchActor(answer, (await question(db, g)).cast)
      : undefined;
  const outcome: Outcome = expired
    ? "timeout"
    : action === "skip"
      ? "skip"
      : actor
        ? "correct"
        : "incorrect";
  const points = actor?.points ?? 0;
  await db.execute(sql`INSERT INTO player_submissions(game_id,day,round,actor_id,outcome,points)
    VALUES(${g.id},${g.day},${g.round},${actor?.id ?? null},${outcome},${points})`);
  if (actor && !practice)
    await db.execute(sql`INSERT INTO answer_distributions(day,round,actor_id,count) VALUES(${g.day},${g.round},${actor.id},1)
    ON CONFLICT(day,round,actor_id) DO UPDATE SET count=answer_distributions.count+1`);
  await db.execute(
    sql`UPDATE game_sessions SET phase='reveal',total=total+${points},finished_at=CASE WHEN round=7 THEN now() ELSE NULL END WHERE id=${g.id}`,
  );
}
async function databaseTime(db: Executor) {
  const [clock] = await rows<{ now: Date | string }>(
    db,
    sql`SELECT clock_timestamp() AS now`,
  );
  return new Date(clock.now).getTime();
}
async function lockPlayer(db: Executor, user: string) {
  // Materialize the row lock before sampling the clock. A waiting reader
  // must reconcile against the time after the preceding command committed.
  const [locked] = await rows<{ now: Date | string }>(
    db,
    sql`
    WITH locked AS MATERIALIZED (SELECT id FROM users WHERE id=${user} FOR UPDATE)
    SELECT clock_timestamp() AS now FROM locked`,
  );
  if (!locked)
    throw new GameError("Your session changed. Reload the lobby.", 401);
  return new Date(locked.now).getTime();
}
export function submissionTime(
  now: number,
  elapsed: number,
  deadline: number,
  action: "answer" | "skip" | "timeout",
) {
  const arrival = action === "timeout" ? now : now - elapsed;
  if (arrival < deadline - 25000)
    throw new GameError("This round had not started.");
  const eligibleTime = Math.max(arrival, now - settlementMs);
  if (eligibleTime >= deadline && now < deadline + settlementMs)
    throw new GameError("Time is up. Checking for a submitted answer.");
  return eligibleTime;
}
export async function perform(
  user: string,
  cmd: Command,
  at?: number,
  practice = false,
  received?: number,
) {
  const db = await database();
  await db.transaction(async (tx) => {
    await lockPlayer(tx, user);
    const mode = practice ? "practice" : "official";
    const g =
      cmd.action === "start" ? null : await getSession(tx, user, cmd.day, mode);
    // Sample monotonic elapsed time before requesting the database clock.
    // DB response transit can never earn a player additional time.
    const elapsed =
      received === undefined
        ? 0
        : Math.max(0, Math.floor(performance.now() - received));
    const now = at ?? (await databaseTime(tx));
    const day = isoDay(new Date(now));
    if (
      practice &&
      (cmd.day >= day ||
        !(
          await rows(
            tx,
            sql`SELECT day FROM daily_challenges WHERE day=${cmd.day}`,
          )
        ).length)
    )
      throw new GameError("Choose a published past challenge.", 400);
    if (!practice && day !== cmd.day) {
      const timelyAtRollover =
        (cmd.action === "answer" || cmd.action === "skip") &&
        isoDay(new Date(now - Math.min(elapsed, settlementMs))) === cmd.day;
      if (!timelyAtRollover)
        throw new GameError(
          "A new daily challenge is available. Return to the lobby.",
        );
    }
    if (cmd.action === "start") {
      await tx.execute(sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline,mode,started_at)
        VALUES(${randomUUID()},${user},${cmd.day},1,'play',${new Date(now + 25000).toISOString()},${mode},${new Date(now).toISOString()}) ON CONFLICT(user_id,day,mode) WHERE NOT superseded DO NOTHING`);
      return;
    }
    if (!g || g.round !== cmd.round)
      throw new GameError("This round has already changed.");
    if (cmd.action === "next") {
      if (g.phase !== "reveal")
        throw new GameError("This round has already changed.");
      await tx.execute(sql`UPDATE game_sessions SET round=LEAST(round+1,7),phase=CASE WHEN round=7 THEN 'results' ELSE 'play' END,
        deadline=${new Date(now + 25000).toISOString()} WHERE id=${g.id}`);
      return;
    }
    if (g.phase !== "play")
      throw new GameError("Your answer is already recorded.");
    const deadline = new Date(g.deadline).getTime();
    const eligibleTime = submissionTime(now, elapsed, deadline, cmd.action);
    await resolveRound(
      tx,
      g,
      cmd.action,
      cmd.action === "answer" ? cmd.answer : "",
      eligibleTime,
      practice,
    );
  });
}
interface RevealedSubmission extends Submission {
  scoringVersion: number;
  snapshot: Snapshot;
  picks: number;
  attempts: number;
  common_actor: number | null;
}
function reveal(s: RevealedSubmission, completed: boolean): Reveal {
  const q = s.snapshot;
  const actor = q.cast.find((a) => a.id === s.actor_id);
  return {
    round: s.round,
    film: q.film,
    outcome: s.outcome,
    points: s.points,
    example:
      !actor && !completed
        ? {
            name: q.cast[0].name,
            character: q.cast[0].character,
            photo: q.cast[0].photo,
          }
        : undefined,
    name: actor?.name ?? null,
    character: actor?.character ?? null,
    photo: actor?.photo ?? null,
    percent:
      actor && s.attempts >= 10
        ? Math.round((100 * s.picks) / s.attempts)
        : null,
    common: completed
      ? (q.cast.find((a) => a.id === s.common_actor)?.name ?? null)
      : null,
    alternatives: completed
      ? q.cast
          .filter((a) => a.id !== s.actor_id)
          .sort((a, b) => b.points - a.points)
          .slice(0, 2)
          .map((a) => a.name)
      : [],
  };
}
export async function gameView(
  db: Executor,
  user: string,
  day: string,
  now = Date.now(),
  practice = false,
): Promise<Game | null> {
  const g = await getSession(db, user, day, practice ? "practice" : "official");
  if (!g) return null;
  if (
    g.phase === "play" &&
    now >= new Date(g.deadline).getTime() + settlementMs
  ) {
    await resolveRound(db, g, "timeout", "", now, practice);
    g.phase = "reveal";
  }
  const base = {
    ...(practice ? { practice: true as const } : {}),
    day,
    round: g.round,
    phase: g.phase,
    deadline: new Date(g.deadline).getTime(),
    total: g.total,
  };
  const readPrompt = async () => {
    const [prompt] = await rows<Pick<Game, "film" | "scoringVersion">>(
      db,
      sql`
      SELECT jsonb_build_object('title',snapshot->'film'->'title','year',snapshot->'film'->'year') AS film,
        scoring_version AS "scoringVersion"
      FROM challenge_questions JOIN daily_challenges USING(day) WHERE day=${day} AND round=${g.round}`,
    );
    return prompt;
  };
  if (g.phase === "play") return { ...base, ...(await readPrompt()) };
  const completed = g.phase === "results";
  const submissions = await rows<RevealedSubmission>(
    db,
    sql`SELECT s.round,s.actor_id,s.outcome,s.points,q.snapshot,c.scoring_version AS "scoringVersion",
      coalesce(d.count,0) AS picks,
      CASE WHEN s.actor_id IS NOT NULL THEN (SELECT count(*)::int FROM official_submissions p WHERE p.day=s.day AND p.round=s.round) ELSE 0 END AS attempts,
      CASE WHEN ${completed} THEN (SELECT a.actor_id FROM answer_distributions a WHERE a.day=s.day AND a.round=s.round AND a.count>0
       ORDER BY a.count DESC,a.actor_id LIMIT 1) END AS common_actor
      FROM player_submissions s JOIN challenge_questions q USING(day,round) JOIN daily_challenges c USING(day)
      LEFT JOIN answer_distributions d USING(day,round,actor_id)
      WHERE s.game_id=${g.id} AND (${completed} OR s.round=${g.round}) ORDER BY s.round`,
  );
  const current = submissions.find((s) => s.round === g.round);
  const prompt = current
    ? {
        scoringVersion: current.scoringVersion,
        film: {
          title: current.snapshot.film.title,
          year: current.snapshot.film.year,
        },
      }
    : await readPrompt();
  const game: Game = { ...base, ...prompt };
  if (!completed && current) return { ...game, reveal: reveal(current, false) };
  if (!completed) throw new Error("Resolved round has no submission.");
  game.rounds = submissions.map((s) => reveal(s, true));
  if (practice) return game;
  const [position] = await rows<{ n: number; better: number }>(
    db,
    sql`SELECT count(*)::int AS n,count(*) FILTER(WHERE ranked_total>(SELECT ranked_total FROM ranked_games WHERE id=${g.id}))::int AS better
      FROM ranked_games WHERE day=${day}`,
  );
  game.rank = position.better + 1;
  game.percentile =
    position.n >= 10 ? Math.ceil((100 * game.rank) / position.n) : null;
  return game;
}
export function streak(history: Pick<RecordEntry, "day">[], day: string) {
  const played = new Set(history.map((h) => h.day));
  let expected = played.has(day) ? day : dayOffset(day, -1),
    n = 0;
  while (played.has(expected)) {
    n++;
    expected = dayOffset(expected, -1);
  }
  return n;
}
export async function loadState(
  user: string,
  name: string,
  period = "daily",
  at?: number,
  options: RecordOptions = {},
): Promise<State> {
  const db = await database();
  const { game, day, clock, observed } = await db.transaction(async (tx) => {
    const lockedAt = await lockPlayer(tx, user);
    const now = at ?? lockedAt;
    const observed = performance.now();
    const day = isoDay(new Date(now));
    if (options.practiceDay && options.practiceDay >= day)
      throw new GameError("Choose a past challenge.", 400);
    return {
      game: await gameView(
        tx,
        user,
        options.practiceDay ?? day,
        now,
        Boolean(options.practiceDay),
      ),
      day,
      clock: now,
      observed,
    };
  });
  const records = await playerRecords(db, user, day, period, options);
  return {
    day,
    number: edition(options.practiceDay ?? day),
    now: at ?? clock + Math.floor(performance.now() - observed),
    next: Date.parse(dayOffset(day, 1)),
    name,
    game,
    ...records,
  };
}
