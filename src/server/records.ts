import { createReportBatch } from "./report-batch";
import { currentVersion } from "../lib/scoring";
import { sql } from "drizzle-orm";
import type { RecordEntry, State } from "../lib/contracts";
import { leaderboardPage } from "./standings";
import { rows, type Executor } from "./db";
import { dayOffset, edition } from "./rules";

export interface RecordOptions {
  page?: number;
  view?: string;
  practiceDay?: string;
}
const pageSize = 20;
type ArchiveEntry = State["archive"][number];
const batchArchive = createReportBatch<ArchiveEntry[]>();

function archivePage(db: Executor, user: string, day: string, offset: number) {
  return batchArchive(db, [day, offset].join("/"), user, async (users) => {
    const ids = sql.join(
      users.map((id) => sql`${id}::uuid`),
      sql`,`,
    );
    const page = await rows<{
      day: string;
      scoringVersion: number;
      players: number;
      official: Record<string, number> | null;
      practice: Record<string, number> | null;
    }>(
      db,
      sql`SELECT c.day::text,c.scoring_version AS "scoringVersion",
      (SELECT jsonb_object_agg(user_id,total) FROM official_games WHERE user_id IN (${ids}) AND day=c.day AND finished_at IS NOT NULL) AS official,
      (SELECT jsonb_object_agg(user_id,total) FROM game_sessions WHERE user_id IN (${ids}) AND day=c.day AND mode='practice' AND NOT superseded AND finished_at IS NOT NULL) AS practice,
      (SELECT count(*)::int FROM official_games g WHERE g.day=c.day AND finished_at IS NOT NULL) AS players
      FROM daily_challenges c WHERE c.day<${day} ORDER BY c.day DESC LIMIT ${pageSize + 1} OFFSET ${offset}`,
    );
    return (viewer) =>
      page.map(({ official, practice, ...entry }) => ({
        ...entry,
        number: edition(entry.day),
        officialTotal: official?.[viewer] ?? null,
        practiceTotal: practice?.[viewer] ?? null,
      }));
  });
}

export async function playerRecords(
  db: Executor,
  user: string,
  day: string,
  period: string,
  options: RecordOptions,
) {
  const offset = ((options.page ?? 1) - 1) * pageSize;
  const [summary] = await rows<
    State["summary"] & { streak: number; scoringVersion: number }
  >(
    db,
    sql`
    WITH games AS (SELECT id,day,total*factor AS tenths,day-row_number() OVER(ORDER BY day)::int AS island
      FROM official_games JOIN edition_scales USING(day) WHERE user_id=${user} AND finished_at IS NOT NULL),
    runs AS (SELECT count(*)::int AS length,max(day) AS last FROM games GROUP BY island)
    SELECT count(*)::int AS games,coalesce(max(tenths),0)::float8/10 AS best,coalesce(round(avg(tenths)/10),0)::int AS average,
      coalesce((SELECT scoring_version FROM daily_challenges WHERE day=${options.practiceDay ?? day}),${currentVersion}) AS "scoringVersion",
      coalesce((SELECT round(100.0 * count(*) FILTER(WHERE s.outcome='correct')/nullif(count(*),0))
      FROM player_submissions s JOIN games ON games.id=s.game_id),0)::int AS accuracy,
      coalesce((SELECT max(length) FROM runs),0) AS longest,
      coalesce((SELECT max(length) FROM runs WHERE last BETWEEN ${day}::date-1 AND ${day}::date),0) AS streak FROM games`,
  );
  const history =
    options.view && options.view !== "Statistics"
      ? []
      : await rows<RecordEntry>(
          db,
          sql`SELECT g.day::text,g.total,c.scoring_version AS "scoringVersion",
    (SELECT count(*)::int FROM player_submissions s WHERE s.game_id=g.id AND outcome='correct') AS correct,
    1+(SELECT count(*)::int FROM official_games o WHERE o.finished_at IS NOT NULL AND o.day=g.day AND o.total>g.ranked_total)
      +coalesce((SELECT sum(((o.total+a.delta)>g.ranked_total)::int-(o.total>g.ranked_total)::int)::int
        FROM ranking_adjustments a JOIN official_games o ON o.id=a.game_id WHERE o.finished_at IS NOT NULL AND o.day=g.day AND a.delta<>0),0) AS rank
    FROM ranked_games g JOIN daily_challenges c USING(day) WHERE g.user_id=${user} ORDER BY g.day DESC LIMIT ${pageSize + 1} OFFSET ${options.view === "Statistics" ? offset : 0}`,
        );
  const from =
    period === "all"
      ? "0001-01-01"
      : period === "monthly"
        ? day.slice(0, 7) + "-01"
        : period === "weekly"
          ? dayOffset(day, -((new Date(day).getUTCDay() + 6) % 7))
          : day;
  const boardOffset = options.view === "Leaderboard" ? offset : 0;
  const board =
    options.view && options.view !== "Leaderboard"
      ? { leaders: [], personalRank: null, more: false }
      : await leaderboardPage(
          db,
          user,
          from,
          day,
          boardOffset,
          pageSize,
          period === "daily",
        );
  const archive =
    options.view && options.view !== "Archive"
      ? []
      : await archivePage(
          db,
          user,
          day,
          options.view === "Archive" ? offset : 0,
        );
  return {
    scoringVersion: summary.scoringVersion,
    summary,
    streak: summary.streak,
    history: history.slice(0, pageSize),
    leaders: board.leaders,
    personalRank: board.personalRank,
    archive: archive.slice(0, pageSize),
    more: {
      archive: archive.length > pageSize,
      history: history.length > pageSize,
      leaders: board.more,
    },
    ...(options.view === "Statistics"
      ? { statistics: await statistics(db, user) }
      : {}),
  };
}
async function statistics(
  db: Executor,
  user: string,
): Promise<NonNullable<State["statistics"]>> {
  const eligible = sql`FROM official_games g JOIN edition_scales c ON c.day=g.day JOIN player_submissions s ON s.game_id=g.id
    WHERE g.user_id=${user} AND g.finished_at IS NOT NULL`;
  const rounds = await rows<{
    round: number;
    average: number;
    accuracy: number;
  }>(
    db,
    sql`SELECT s.round,round(avg(s.points*c.factor)/10)::int AS average,
    round(100.0*count(*) FILTER(WHERE s.outcome='correct')/count(*))::int AS accuracy ${eligible} GROUP BY s.round ORDER BY s.round`,
  );
  const distribution = await rows<{ band: number; games: number }>(
    db,
    sql`SELECT least(total*factor/1000,6) AS band,count(*)::int AS games
    FROM official_games JOIN edition_scales USING(day) WHERE user_id=${user} AND finished_at IS NOT NULL GROUP BY 1 ORDER BY 1`,
  );
  const [rarest] = await rows<{
    name: string;
    film: string;
    points: number;
    scoringVersion: number;
  }>(
    db,
    sql`WITH best AS (
    SELECT s.day,s.round,s.actor_id,s.points,c.scoring_version AS "scoringVersion" ${eligible} AND s.outcome='correct' ORDER BY s.points*c.factor DESC,s.day,s.round LIMIT 1)
    SELECT actor->>'name' AS name,snapshot->'film'->>'title' AS film,points,"scoringVersion" FROM best JOIN challenge_questions USING(day,round)
    CROSS JOIN LATERAL jsonb_array_elements(snapshot->'cast') actor WHERE (actor->>'id')::int=actor_id`,
  );
  const [practice] = await rows<{ games: number; best: number }>(
    db,
    sql`SELECT count(*)::int AS games,coalesce(max(total*factor),0)::float8/10 AS best
    FROM game_sessions JOIN edition_scales USING(day) WHERE user_id=${user} AND mode='practice' AND NOT superseded AND finished_at IS NOT NULL`,
  );
  return { rounds, distribution, rarest: rarest ?? null, practice };
}
