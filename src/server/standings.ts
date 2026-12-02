import { sql } from "drizzle-orm";
import { rows, type Executor } from "./db";
import type { RankEntry } from "../lib/contracts";

type Page = {
  leaders: RankEntry[];
  personalRank: RankEntry | null;
  more: boolean;
};
type Viewer = {
  user: string;
  resolve: (page: Page) => void;
  reject: (error: unknown) => void;
};
const pending = new WeakMap<Executor, Map<string, Viewer[]>>();

// Compute a common page and all requested personal ranks in one fresh SQL snapshot.
// Only requests received before the query starts may join it.
export function leaderboardPage(
  db: Executor,
  user: string,
  from: string,
  day: string,
  offset: number,
  size: number,
): Promise<Page> {
  const key = [from, day, offset, size].join("/");
  const pages = pending.get(db) ?? new Map<string, Viewer[]>();
  pending.set(db, pages);
  return new Promise((resolve, reject) => {
    const viewer = { user, resolve, reject };
    const current = pages.get(key);
    if (current && current.length < 128) {
      current.push(viewer);
      return;
    }
    const batch = [viewer];
    pages.set(key, batch);
    setTimeout(async () => {
      if (pages.get(key) === batch) pages.delete(key);
      try {
        const ids = sql.join(
          batch.map((v) => sql`${v.user}::uuid`),
          sql`,`,
        );
        const entries = await rows<{
          id: string;
          name: string;
          total: number;
          rank: number;
          pos: number;
        }>(
          db,
          sql`
          WITH scores AS (SELECT user_id,sum(ranked_total)::float8 AS total FROM ranked_games
            WHERE day BETWEEN ${from} AND ${day} GROUP BY user_id),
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
        for (const v of batch) {
          const entry = (e: (typeof entries)[number]) => ({
            name: e.name,
            total: e.total,
            rank: e.rank,
            mine: e.id === v.user,
          });
          const mine = entries.find((e) => e.id === v.user);
          v.resolve({
            leaders: visible.map(entry),
            personalRank: mine ? entry(mine) : null,
            more,
          });
        }
      } catch (error) {
        for (const v of batch) v.reject(error);
      }
    }, 5);
  });
}
