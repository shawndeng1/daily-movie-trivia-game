import { createReportBatch } from "./report-batch";
import { sql } from "drizzle-orm";
import { rows, type Executor } from "./db";
import type { RankEntry } from "../lib/contracts";

type Page = {
  leaders: RankEntry[];
  personalRank: RankEntry | null;
  more: boolean;
};
const batchLeaderboard = createReportBatch<Page>();

export function leaderboardPage(
  db: Executor,
  user: string,
  from: string,
  day: string,
  offset: number,
  size: number,
  daily = false,
): Promise<Page> {
  const key = [from, day, offset, size, daily].join("/");
  return batchLeaderboard(db, key, user, async (users) => {
    const ids = sql.join(
      users.map((id) => sql`${id}::uuid`),
      sql`,`,
    );
    const total = daily
      ? sql`sum(points)::float8`
      : sql`sum(points *
      CASE WHEN day IN (SELECT day FROM edition_scales WHERE round_max=1000) THEN 1 ELSE 10 END)::float8/10`;
    const entries = await rows<{
      id: string;
      name: string;
      total: number;
      rank: number;
      pos: number;
    }>(
      db,
      sql`
          WITH contributions AS (
            SELECT user_id,day,total AS points FROM official_games
              WHERE finished_at IS NOT NULL AND day BETWEEN ${from} AND ${day}
            UNION ALL
            SELECT g.user_id,g.day,a.delta FROM ranking_adjustments a JOIN official_games g ON g.id=a.game_id
              WHERE a.delta<>0 AND g.finished_at IS NOT NULL AND g.day BETWEEN ${from} AND ${day}
          ), scores AS (SELECT user_id,${total} AS total FROM contributions GROUP BY user_id),
          ranked AS (SELECT user_id,total,rank() OVER(ORDER BY total DESC)::int AS rank,
            row_number() OVER(ORDER BY total DESC,user_id)::int AS pos FROM scores)
          SELECT u.id,CASE WHEN u.publish_name THEN u.display_name ELSE coalesce(u.public_alias,'Viewer') END AS name,
            total,rank,pos FROM ranked JOIN users u ON u.id=user_id
          WHERE pos BETWEEN ${offset + 1} AND ${offset + size + 1} OR u.id IN (${ids}) ORDER BY pos`,
    );
    const visible = entries.filter(
      (e) => e.pos > offset && e.pos <= offset + size,
    );
    const more = entries.some((e) => e.pos === offset + size + 1);
    return (viewer) => {
      const entry = (e: (typeof entries)[number]) => ({
        name: e.name,
        total: e.total,
        rank: e.rank,
        mine: e.id === viewer,
      });
      const mine = entries.find((e) => e.id === viewer);
      return {
        leaders: visible.map(entry),
        personalRank: mine ? entry(mine) : null,
        more,
      };
    };
  });
}
