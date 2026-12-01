import { sql } from "drizzle-orm";
import { z } from "zod";
import { database, rows, type Executor } from "./db";
import {
  Ineligible,
  lockFilm,
  tmdb,
  tmdbProvider,
  TmdbError,
  writeFilm,
  type CatalogFilm,
} from "./catalog";
import { dayOffset, isoDay } from "./rules";

interface Stream {
  key: string;
  filters: Record<string, string>;
}
function streams(day: string): Stream[] {
  const year = Number(day.slice(0, 4));
  const result: Stream[] = [];
  for (let decade = 1920; decade <= year; decade += 10) {
    const dates = {
      "primary_release_date.gte":
        decade === 1920 ? "1880-01-01" : decade + "-01-01",
      "primary_release_date.lte": Math.min(decade + 9, year) + "-12-31",
    };
    const lanes: [string, Record<string, string>][] = [
      ["audience", { sort_by: "vote_count.desc" }],
      ["acclaimed", { sort_by: "vote_average.desc", "vote_count.gte": "200" }],
      [
        "limited-release",
        { sort_by: "vote_average.desc", "vote_count.lte": "600" },
      ],
      ["independent", { sort_by: "vote_count.desc", with_keywords: "10183" }],
      ["cult", { sort_by: "vote_count.desc", with_keywords: "34117" }],
      ...["fr", "ja", "ko", "hi", "es", "zh", "de"].map(
        (language): [string, Record<string, string>] => [
          "language-" + language,
          { sort_by: "vote_count.desc", with_original_language: language },
        ],
      ),
      ...["16", "27", "35", "878"].map(
        (genre): [string, Record<string, string>] => [
          "genre-" + genre,
          { sort_by: "vote_count.desc", with_genres: genre },
        ],
      ),
    ];
    for (const [lane, filters] of lanes)
      result.push({
        key: decade + "/" + lane,
        filters: { ...dates, ...filters },
      });
  }
  return result;
}
const pageSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  results: z.array(z.object({ id: z.number().int().positive() })),
});
async function discover(
  token: string,
  filters: Record<string, string>,
  page: number,
) {
  const params = new URLSearchParams({
    include_adult: "false",
    include_video: "false",
    "vote_count.gte": "25",
    ...filters,
    page: String(page),
  });
  const result = pageSchema.parse(
    await tmdb("discover/movie?" + params, token),
  );
  if (result.page !== page)
    throw new Error("TMDB returned a different discovery page.");
  return result;
}
async function recent(db: Executor, ids: number[], since?: string) {
  const records = await rows<{ movie_id: number }>(
    db,
    sql`SELECT movie_id FROM catalog_reviews
    WHERE movie_id=ANY(${sql.param(ids)}::int[]) AND checked_at>=coalesce(${since ?? null}::timestamptz,now()-interval '30 days')`,
  );
  return new Set(records.map((r) => r.movie_id));
}
export async function catalogCount() {
  const [row] = await rows<{ n: number }>(
    await database(),
    sql`SELECT count(*)::int AS n
    FROM catalog_reviews r JOIN movies m ON r.movie_id=m.id WHERE r.reason IS NULL AND m.eligible`,
  );
  return row.n;
}
export async function syncCatalog(token: string, target = 5000) {
  if (!Number.isSafeInteger(target) || target < 1)
    throw new Error("Expected a positive catalog target.");
  const db = await database(),
    provider = tmdbProvider(token, true);
  async function review(ids: number[], since?: string) {
    const unique = [...new Set(ids)],
      fresh = await recent(db, unique, since);
    for (const id of unique) {
      if (fresh.has(id)) continue;
      let film: CatalogFilm | undefined,
        reason: string | null = null;
      try {
        film = await provider.load({ id, poster: "", country: "", tier: 4 });
      } catch (error) {
        if (error instanceof Ineligible) reason = error.message;
        else if (error instanceof TmdbError && error.status === 404)
          reason = "Movie removed from TMDB.";
        else throw error;
      }
      await db.transaction(async (tx) => {
        await lockFilm(tx, id);
        if ((await recent(tx, [id], since)).size) return;
        if (film) await writeFilm(tx, film, false);
        else
          await tx.execute(
            sql`UPDATE movies SET eligible=false WHERE id=${id}`,
          );
        await tx.execute(sql`INSERT INTO catalog_reviews(movie_id,reason) VALUES(${id},${reason})
          ON CONFLICT(movie_id) DO UPDATE SET checked_at=now(),reason=excluded.reason`);
      });
    }
  }
  // Bound refresh work independently of the initial backfill. Rejections age out too.
  const stale = await rows<{ id: number }>(
    db,
    sql`
    SELECT id FROM (SELECT m.id,r.checked_at FROM movies m LEFT JOIN catalog_reviews r ON r.movie_id=m.id
      UNION ALL SELECT r.movie_id,r.checked_at FROM catalog_reviews r WHERE NOT EXISTS
        (SELECT 1 FROM movies m WHERE m.id=r.movie_id)) known
    WHERE checked_at IS NULL OR checked_at<=now()-interval '30 days' ORDER BY checked_at NULLS FIRST,id LIMIT 250`,
  );
  await review(stale.map((f) => f.id));
  const day = isoDay();
  await db.execute(
    sql`INSERT INTO catalog_changes VALUES(true,${day},1) ON CONFLICT DO NOTHING`,
  );
  // The feed is finite. Thirty-day revalidation also covers gaps after long outages.
  const earliest = dayOffset(day, -13);
  await db.execute(
    sql`UPDATE catalog_changes SET day=${earliest},next_page=1 WHERE day<${earliest}`,
  );
  for (;;) {
    const [cursor] = await rows<{ day: string; next_page: number }>(
      db,
      sql`SELECT day::text,next_page FROM catalog_changes`,
    );
    if (cursor.day >= day) break;
    const page = cursor.next_page;
    const changes = pageSchema.parse(
      await tmdb(
        `movie/changes?start_date=${cursor.day}&end_date=${cursor.day}&page=${page}`,
        token,
      ),
    );
    if (changes.page !== page) throw new Error("Unexpected TMDB changes page.");
    const ids = changes.results.map((f) => f.id);
    const known = await rows<{ movie_id: number }>(
      db,
      sql`SELECT movie_id FROM catalog_reviews WHERE movie_id=ANY(${sql.param(ids)}::int[])`,
    );
    const nextDay = dayOffset(cursor.day, 1);
    await review(
      known.map((f) => f.movie_id),
      nextDay + "T00:00:00Z",
    );
    const complete = page >= changes.total_pages;
    await db.execute(sql`UPDATE catalog_changes SET day=${complete ? nextDay : cursor.day},next_page=${complete ? 1 : page + 1}
      WHERE day=${cursor.day} AND next_page=${page}`);
  }
  const newReleases = await discover(
    token,
    { sort_by: "primary_release_date.desc", "primary_release_date.lte": day },
    1,
  );
  await review(newReleases.results.map((f) => f.id));

  const lanes = streams(day);
  const saved = await rows<{
    stream: string;
    next_page: number;
    exhausted: boolean;
  }>(db, sql`SELECT stream,next_page,exhausted FROM catalog_pages`);
  const cursors = new Map(saved.map((row) => [row.stream, row]));
  let count = await catalogCount();
  while (count < target) {
    const active = lanes.filter((lane) => !cursors.get(lane.key)?.exhausted);
    active.sort(
      (a, b) =>
        (cursors.get(a.key)?.next_page ?? 1) -
        (cursors.get(b.key)?.next_page ?? 1),
    );
    const lane = active[0];
    if (!lane)
      throw new Error(
        `Discovery exhausted with ${count}/${target} eligible movies.`,
      );
    const page = cursors.get(lane.key)?.next_page ?? 1;
    const found = await discover(token, lane.filters, page);
    await review(found.results.map((f) => f.id));
    const exhausted = page >= Math.min(500, found.total_pages);
    await db.execute(sql`INSERT INTO catalog_pages(stream,next_page,exhausted) VALUES (${lane.key},${page + 1},${exhausted})
      ON CONFLICT(stream) DO UPDATE SET next_page=excluded.next_page,exhausted=excluded.exhausted,checked_at=now()
      WHERE catalog_pages.next_page<=${page}`);
    cursors.set(lane.key, { stream: lane.key, next_page: page + 1, exhausted });
    count = await catalogCount();
  }
  return count;
}
