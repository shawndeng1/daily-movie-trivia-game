import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { database, rows, type Executor } from "./db";
import { dayOffset, edition, isoDay, matchActor } from "./rules";
import type { Snapshot } from "./challenges";
import type {
  Game,
  Outcome,
  RankEntry,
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
  lock = false,
) {
  return (
    await rows<Session>(
      db,
      sql`SELECT id,day::text,phase,round,deadline,total FROM game_sessions
    WHERE user_id=${user} AND day=${day} ${lock ? sql`FOR UPDATE` : sql``}`,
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
) {
  const expired = now >= new Date(g.deadline).getTime();
  if (action === "timeout" && !expired)
    throw new GameError("This round is still open.");
  const q = await question(db, g);
  const actor =
    !expired && action === "answer" ? matchActor(answer, q.cast) : undefined;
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
  if (actor)
    await db.execute(sql`INSERT INTO answer_distributions(day,round,actor_id,count) VALUES(${g.day},${g.round},${actor.id},1)
    ON CONFLICT(day,round,actor_id) DO UPDATE SET count=answer_distributions.count+1`);
  await db.execute(
    sql`UPDATE game_sessions SET phase='reveal',total=total+${points},finished_at=CASE WHEN round=7 THEN now() ELSE NULL END WHERE id=${g.id}`,
  );
}
export async function perform(user: string, cmd: Command, now = Date.now()) {
  const day = isoDay(new Date(now));
  if (day !== cmd.day)
    throw new GameError(
      "A new daily challenge is available. Return to the lobby.",
    );
  const db = await database();
  await db.transaction(async (tx) => {
    if (cmd.action === "start") {
      await tx.execute(sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline)
        VALUES(${randomUUID()},${user},${day},1,'play',${new Date(now + 25000).toISOString()}) ON CONFLICT(user_id,day) DO NOTHING`);
      return;
    }
    const g = await getSession(tx, user, day, true);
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
    await resolveRound(
      tx,
      g,
      cmd.action,
      cmd.action === "answer" ? cmd.answer : "",
      now,
    );
  });
}
async function reveal(
  db: Executor,
  g: Session,
  s: Submission,
  completed: boolean,
): Promise<Reveal> {
  const q = await question(db, g, s.round);
  const actor = q.cast.find((a) => a.id === s.actor_id);
  const distribution = await rows<{ actor_id: number; count: number }>(
    db,
    sql`SELECT actor_id,count FROM answer_distributions
    WHERE day=${g.day} AND round=${s.round} ORDER BY count DESC,actor_id`,
  );
  const [sample] = await rows<{ n: number }>(
    db,
    sql`SELECT count(*)::int AS n FROM player_submissions WHERE day=${g.day} AND round=${s.round}`,
  );
  const count = distribution.find((d) => d.actor_id === s.actor_id)?.count ?? 0;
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
      actor && sample.n >= 10 ? Math.round((100 * count) / sample.n) : null,
    common: completed
      ? (q.cast.find((a) => a.id === distribution[0]?.actor_id)?.name ?? null)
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
): Promise<Game | null> {
  const g = await getSession(db, user, day, true);
  if (!g) return null;
  if (g.phase === "play" && now >= new Date(g.deadline).getTime()) {
    await resolveRound(db, g, "timeout", "", now);
    g.phase = "reveal";
  }
  const { film } = await question(db, g);
  const game: Game = {
    day,
    round: g.round,
    phase: g.phase,
    deadline: new Date(g.deadline).getTime(),
    total: g.total,
    film,
  };
  if (g.phase === "play") return game;
  const submissions = await rows<Submission>(
    db,
    sql`SELECT round,actor_id,outcome,points FROM player_submissions WHERE game_id=${g.id} ORDER BY round`,
  );
  if (g.phase === "reveal")
    game.reveal = await reveal(
      db,
      g,
      submissions[submissions.length - 1],
      false,
    );
  if (g.phase === "results") {
    game.rounds = [];
    for (const s of submissions) game.rounds.push(await reveal(db, g, s, true));
    const [position] = await rows<{ n: number; better: number }>(
      db,
      sql`SELECT count(*)::int AS n,count(*) FILTER(WHERE total>${g.total})::int AS better
      FROM game_sessions WHERE day=${day} AND finished_at IS NOT NULL`,
    );
    game.rank = position.better + 1;
    game.percentile =
      position.n >= 10 ? Math.ceil((100 * game.rank) / position.n) : null;
  }
  return game;
}
export function streak(history: RecordEntry[], day: string) {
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
  now = Date.now(),
): Promise<State> {
  const day = isoDay(new Date(now)),
    db = await database();
  return db.transaction(async (tx) => {
    const game = await gameView(tx, user, day, now);
    const history = await rows<RecordEntry>(
      tx,
      sql`SELECT g.day::text,g.total,count(*) FILTER(WHERE s.outcome='correct')::int AS correct
      FROM game_sessions g JOIN player_submissions s ON s.game_id=g.id WHERE g.user_id=${user} AND g.finished_at IS NOT NULL
      GROUP BY g.id ORDER BY g.day DESC`,
    );
    const from =
      period === "all"
        ? "1900-01-01"
        : period === "monthly"
          ? day.slice(0, 7) + "-01"
          : period === "weekly"
            ? dayOffset(day, -((new Date(day).getUTCDay() + 6) % 7))
            : day;
    const leaders = await rows<RankEntry>(
      tx,
      sql`WITH scores AS (SELECT u.id,u.display_name AS name,sum(g.total)::int AS total FROM game_sessions g
      JOIN users u ON u.id=g.user_id WHERE g.finished_at IS NOT NULL AND g.day BETWEEN ${from} AND ${day} GROUP BY u.id)
      SELECT name,total,(id=${user}) AS mine,rank() OVER(ORDER BY total DESC)::int AS rank FROM scores ORDER BY total DESC,name LIMIT 100`,
    );
    const archive = await rows<{ day: string; players: number }>(
      tx,
      sql`SELECT c.day::text,count(g.finished_at)::int AS players FROM daily_challenges c
      LEFT JOIN game_sessions g ON c.day=g.day WHERE c.day<${day} GROUP BY c.day ORDER BY c.day DESC LIMIT 60`,
    );
    return {
      day,
      number: edition(day),
      now: Date.now(),
      next: Date.parse(dayOffset(day, 1)),
      name,
      game,
      history,
      streak: streak(history, day),
      archive: archive.map((a) => ({ ...a, number: edition(a.day) })),
      leaders,
    };
  });
}
