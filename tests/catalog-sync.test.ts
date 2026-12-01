import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { catalogCount, syncCatalog } from "../src/server/catalog-sync";
import { database, migrate, rows } from "../src/server/db";
import { prepareDay } from "../src/server/challenges";
import { dayOffset, isoDay } from "../src/server/rules";
import { isolatedDatabase } from "./test-database";

isolatedDatabase();
beforeAll(migrate);
afterEach(() => vi.unstubAllGlobals());
const people = [1, 2, 3, 4].map((id) => ({
  id,
  name: "Actor " + id,
  character: "Role " + id,
  order: id - 1,
  popularity: id,
  profile_path: null,
}));
function details(id: number) {
  return {
    id,
    adult: false,
    video: false,
    status: "Released",
    title: "Film " + id,
    original_title: "Film " + id,
    release_date: 1940 + (id % 80) + "-01-01",
    poster_path: "/test.jpg",
    genres: [{ name: "Drama" }],
    production_countries: [{ iso_3166_1: "FR" }],
    vote_count: 40 + id,
    popularity: id % 20,
    belongs_to_collection: null,
    credits: { cast: people },
  };
}
it("resumes a partial page, deduplicates credits, retires changed titles and preserves published editions", async () => {
  let interrupt = true,
    retired = false;
  const detailsRequested: number[] = [];
  const fetcher = vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/movie/changes"))
      return Response.json({ page: 1, total_pages: 1, results: [{ id: 20 }] });
    if (url.pathname.endsWith("/discover/movie")) {
      const latest =
        url.searchParams.get("sort_by") === "primary_release_date.desc";
      return Response.json({
        page: Number(url.searchParams.get("page")),
        total_pages: 1,
        results: (latest ? [] : [20, 21, 22, 23, 24, 25, 26, 27, 28]).map(
          (id) => ({ id }),
        ),
      });
    }
    if (url.pathname.includes("/person/"))
      return Response.json({ also_known_as: ["Full Alias"] });
    const id = Number(url.pathname.split("/").at(-1));
    detailsRequested.push(id);
    if (id === 22 && interrupt) return new Response(null, { status: 401 });
    return Response.json({
      ...details(id),
      adult: id === 28 || (id === 20 && retired),
    });
  });
  vi.stubGlobal("fetch", fetcher);
  await expect(syncCatalog("mock", 8)).rejects.toThrow("401");
  expect(await catalogCount()).toBe(2);
  const db = await database();
  expect(await rows(db, sql`SELECT stream FROM catalog_pages`)).toHaveLength(0);
  interrupt = false;
  expect(await syncCatalog("mock", 8)).toBe(8);
  expect(detailsRequested.filter((id) => id === 20)).toHaveLength(1);
  expect(
    fetcher.mock.calls.filter(([url]) => url.includes("/person/")),
  ).toHaveLength(4);
  const day = isoDay();
  await prepareDay(day);
  const frozen = await rows(
    db,
    sql`SELECT snapshot FROM challenge_questions ORDER BY round`,
  );
  retired = true;
  await db.execute(
    sql`UPDATE catalog_reviews SET checked_at=now()-interval '2 days'`,
  );
  await db.execute(
    sql`UPDATE catalog_changes SET day=${dayOffset(day, -1)},next_page=1`,
  );
  expect(await syncCatalog("mock", 7)).toBe(7);
  expect(
    await rows(db, sql`SELECT id FROM movies WHERE id=20 AND eligible`),
  ).toHaveLength(0);
  await prepareDay(day);
  expect(
    await rows(
      db,
      sql`SELECT snapshot FROM challenge_questions ORDER BY round`,
    ),
  ).toEqual(frozen);
});
// Exercise the actual import path with paginated, synthetic provider responses.
it.runIf(process.env.CATALOG_SCALE_TEST === "1")(
  "imports at least 5,000 distinct eligible films and publishes seven from that pool",
  async () => {
    let nextId = 10000;
    const byPage = new Map<string, number[]>();
    vi.stubGlobal("fetch", async (input: string) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/discover/movie")) {
        const page = Number(url.searchParams.get("page"));
        if (!byPage.has(input))
          byPage.set(
            input,
            Array.from({ length: 20 }, () => ++nextId),
          );
        return Response.json({
          page,
          total_pages: 100,
          results: byPage.get(input)!.map((id) => ({ id })),
        });
      }
      if (url.pathname.includes("/person/"))
        return Response.json({ also_known_as: [] });
      return Response.json(details(Number(url.pathname.split("/").at(-1))));
    });
    expect(await syncCatalog("synthetic")).toBeGreaterThanOrEqual(5000);
    const db = await database();
    expect(
      (
        await rows<{ n: number }>(
          db,
          sql`SELECT max(next_page)::int AS n FROM catalog_pages`,
        )
      )[0].n,
    ).toBeGreaterThan(2);
    const day = dayOffset(isoDay(), 1);
    await prepareDay(day);
    expect(
      await rows(
        db,
        sql`SELECT DISTINCT movie_id FROM challenge_questions WHERE day=${day}`,
      ),
    ).toHaveLength(7);
  },
  300000,
);
