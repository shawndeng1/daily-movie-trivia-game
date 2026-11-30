import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { database, rows } from "./db";

const member = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  character: z.string(),
  billing: z.number().int().nonnegative(),
  popularity: z.number().nonnegative(),
  aliases: z.array(z.string()),
  photo: z.string().nullable(),
});
const movieSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  originalTitle: z.string(),
  year: z.number().int().min(1880),
  poster: z.string(),
  genres: z.array(z.string()).min(1),
  country: z.string(),
  tier: z.number().int().min(1).max(7),
  popularity: z.number().nonnegative(),
  votes: z.number().int().nonnegative(),
  franchise: z.string().nullable(),
  cast: z.array(member).min(4),
});
export type CatalogFilm = z.infer<typeof movieSchema>;
export interface MovieProvider {
  load(source: CatalogFilm): Promise<CatalogFilm>;
}
export const localProvider: MovieProvider = {
  async load(source) {
    return movieSchema.parse(source);
  },
};
export async function fixtures() {
  return z
    .array(movieSchema)
    .parse(
      JSON.parse(await readFile(path.resolve("src/data/catalog.json"), "utf8")),
    );
}

async function tmdb(endpoint: string, token: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    let response: Response;
    try {
      response = await fetch(`https://api.themoviedb.org/3/${endpoint}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      continue;
    }
    if (response.ok) return response.json() as Promise<unknown>;
    if ((response.status !== 429 && response.status < 500) || attempt === 3)
      throw new Error(`TMDB request failed (${response.status}).`);
    const delay =
      Number(response.headers.get("retry-after")) * 1000 || 500 * 2 ** attempt;
    if (delay > 60000)
      throw new Error(
        "TMDB requested a longer pause. Retry synchronization later.",
      );
    await new Promise((r) => setTimeout(r, delay));
  }
  throw new Error("TMDB unavailable.");
}
const tmdbFilm = z.object({
  id: z.number(),
  title: z.string(),
  original_title: z.string(),
  release_date: z.iso.date(),
  poster_path: z.string().nullable(),
  genres: z.array(z.object({ name: z.string() })),
  production_countries: z.array(z.object({ iso_3166_1: z.string() })),
  vote_count: z.number(),
  popularity: z.number(),
  belongs_to_collection: z.object({ name: z.string() }).nullable(),
  credits: z.object({
    cast: z.array(
      z.object({
        id: z.number(),
        name: z.string(),
        character: z.string(),
        order: z.number(),
        popularity: z.number(),
        profile_path: z.string().nullable(),
      }),
    ),
  }),
});
export function tmdbProvider(token: string): MovieProvider {
  const aliasCache = new Map<number, string[]>();
  return {
    async load(source) {
      const f = tmdbFilm.parse(
        await tmdb(`movie/${source.id}?append_to_response=credits`, token),
      );
      const cast: CatalogFilm["cast"] = [];
      const seen = new Set<number>();
      for (const credit of f.credits.cast.sort((a, b) => a.order - b.order)) {
        if (seen.has(credit.id) || /\buncredited\b/i.test(credit.character))
          continue;
        seen.add(credit.id);
        if (!aliasCache.has(credit.id)) {
          const person = z
            .object({ also_known_as: z.array(z.string()) })
            .parse(await tmdb(`person/${credit.id}`, token));
          aliasCache.set(credit.id, person.also_known_as);
        }
        cast.push({
          id: credit.id,
          name: credit.name,
          character: credit.character,
          billing: credit.order,
          popularity: credit.popularity,
          aliases: aliasCache.get(credit.id)!,
          photo: credit.profile_path
            ? `https://image.tmdb.org/t/p/w185${credit.profile_path}`
            : null,
        });
      }
      return movieSchema.parse({
        id: f.id,
        title: f.title,
        originalTitle: f.original_title,
        year: Number(f.release_date.slice(0, 4)),
        poster: f.poster_path
          ? `https://image.tmdb.org/t/p/w500${f.poster_path}`
          : source.poster,
        genres: f.genres.map((g) => g.name),
        country: f.production_countries[0]?.iso_3166_1 || source.country,
        tier: source.tier,
        popularity: f.popularity,
        votes: f.vote_count,
        franchise: f.belongs_to_collection?.name ?? null,
        cast,
      });
    },
  };
}
export async function importFilm(film: CatalogFilm) {
  const f = movieSchema.parse(film);
  const db = await database();
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${f.id})`);
    await tx.execute(sql`INSERT INTO movies (id,title,original_title,release_year,poster,genres,country,tier,popularity,votes,franchise)
      VALUES (${f.id},${f.title},${f.originalTitle},${f.year},${f.poster},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(f.genres)}::jsonb)),${f.country},${f.tier},${f.popularity},${f.votes},${f.franchise})
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, original_title=excluded.original_title,release_year=excluded.release_year,
      poster=excluded.poster,genres=excluded.genres,country=excluded.country,tier=excluded.tier,popularity=excluded.popularity,votes=excluded.votes,franchise=excluded.franchise,updated_at=now()`);
    const cast = JSON.stringify([
      ...new Map(f.cast.map((a) => [a.id, a])).values(),
    ]);
    await tx.execute(sql`INSERT INTO actors SELECT id,name,popularity,photo FROM jsonb_to_recordset(${cast}::jsonb) AS c(id int,name text,popularity float8,photo text)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,popularity=excluded.popularity,photo=excluded.photo`);
    await tx.execute(
      sql`INSERT INTO actor_aliases SELECT id,jsonb_array_elements_text(aliases) FROM jsonb_to_recordset(${cast}::jsonb) AS c(id int,aliases jsonb) ON CONFLICT DO NOTHING`,
    );
    await tx.execute(sql`DELETE FROM movie_cast WHERE movie_id=${f.id}`);
    await tx.execute(
      sql`INSERT INTO movie_cast SELECT ${f.id},id,character,billing FROM jsonb_to_recordset(${cast}::jsonb) AS c(id int,character text,billing int)`,
    );
  });
}
export async function seedCatalog(refresh = false) {
  const db = await database();
  const existing = new Set(
    (await rows<{ id: number }>(db, sql`SELECT id FROM movies`)).map(
      (x) => x.id,
    ),
  );
  const provider =
    refresh && process.env.TMDB_READ_TOKEN
      ? tmdbProvider(process.env.TMDB_READ_TOKEN)
      : localProvider;
  for (const source of await fixtures()) {
    if (!refresh && existing.has(source.id)) continue;
    await importFilm(await provider.load(source));
  }
}
