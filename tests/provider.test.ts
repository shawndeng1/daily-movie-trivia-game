import { afterEach, expect, it, vi } from "vitest";
import { tmdbProvider, type CatalogFilm } from "../src/server/catalog";
const source: CatalogFilm = {
  id: 123,
  title: "Fixture",
  originalTitle: "Fixture",
  year: 1990,
  poster: "/fixture.jpg",
  genres: ["Drama"],
  country: "US",
  tier: 1,
  popularity: 1,
  votes: 12,
  franchise: null,
  cast: [],
};
const credit = (id: number, character: string) => ({
  id,
  name: "Actor " + id,
  order: id - 1,
  character,
  popularity: 3,
  profile_path: null,
});
const details = {
  adult: false,
  video: false,
  status: "Released",
  id: 123,
  title: "Fixture",
  original_title: "Fixture",
  release_date: "1990-06-24",
  poster_path: "/poster.jpg",
  genres: [{ name: "Drama" }],
  production_countries: [{ iso_3166_1: "US" }],
  vote_count: 42,
  popularity: 4,
  belongs_to_collection: null,
  credits: {
    cast: [
      credit(1, "Lead"),
      credit(2, "Friend"),
      credit(3, "Driver"),
      credit(4, "Sister"),
      credit(4, "Second Role"),
      credit(5, "Guest (uncredited)"),
    ],
  },
};
afterEach(() => vi.unstubAllGlobals());
it("validates credits, deduplicates people, excludes uncredited roles and caches aliases", async () => {
  const fetcher = vi.fn(async (url: string) =>
    Response.json(
      url.includes("/movie/") ? details : { also_known_as: ["Other name"] },
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  const provider = tmdbProvider("fixture-token"),
    film = await provider.load(source);
  expect(film.cast.map((a) => a.id)).toEqual([1, 2, 3, 4]);
  expect(film.cast[3].character).toBe("Sister / Second Role");
  expect(film.cast[0].aliases).toEqual(["Other name"]);
  expect(film.poster).toContain("/w500/poster.jpg");
  await provider.load(source);
  expect(
    fetcher.mock.calls.filter(([url]) => url.includes("/person/")),
  ).toHaveLength(4);
});
it("honors retry-after and retries rate-limited movie requests", async () => {
  const fetcher = vi.fn(async (url: string) =>
    Response.json(url.includes("/movie/") ? details : { also_known_as: [] }),
  );
  fetcher.mockResolvedValueOnce(
    new Response(null, { status: 429, headers: { "Retry-After": "0.001" } }),
  );
  vi.stubGlobal("fetch", fetcher);
  expect((await tmdbProvider("fixture-token").load(source)).cast).toHaveLength(
    4,
  );
  expect(fetcher).toHaveBeenCalledTimes(6);
});
it("rejects invalid provider data and reports authorization failures", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: 123 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 })),
  );
  const provider = tmdbProvider("fixture-token");
  await expect(provider.load(source)).rejects.toThrow();
  await expect(provider.load(source)).rejects.toThrow("401");
});
