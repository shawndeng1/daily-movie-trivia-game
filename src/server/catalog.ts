import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { database, rows, type Executor } from "./db";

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
type Source = Pick<CatalogFilm, "id" | "poster" | "country" | "tier">;
export interface MovieProvider {
  load(source: Source): Promise<CatalogFilm>;
}
export const localProvider = {
  async load(source: CatalogFilm) {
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

export class TmdbError extends Error {
  constructor(readonly status: number) {
    super(`TMDB request failed (${status}).`);
  }
}
export class Ineligible extends Error {}
export async function tmdb(endpoint: string, token: string) {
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
      throw new TmdbError(response.status);
    const retry = response.headers.get("retry-after");
    const wait =
      retry === null
        ? NaN
        : Number.isFinite(Number(retry))
          ? Number(retry) * 1000
          : Date.parse(retry) - Date.now();
    const delay = Number.isFinite(wait)
      ? Math.max(0, wait)
      : 500 * 2 ** attempt;
    if (delay > 60000)
      throw new Error(
        "TMDB requested a longer pause. Retry synchronization later.",
      );
    await new Promise((r) => setTimeout(r, delay));
  }
  throw new Error("TMDB unavailable.");
}
const tmdbFilm = z.object({
  id: z.number().int().positive(),
  adult: z.boolean(),
  video: z.boolean(),
  status: z.string(),
  title: z.string(),
  original_title: z.string(),
  release_date: z.string(),
  poster_path: z.string().nullable(),
  genres: z.array(z.object({ name: z.string() })),
  production_countries: z.array(z.object({ iso_3166_1: z.string() })),
  vote_count: z.number(),
  popularity: z.number(),
  belongs_to_collection: z.object({ name: z.string() }).nullable(),
  credits: z.object({
    cast: z.array(
      z.object({
        id: z.number().int().positive(),
        name: z.string(),
        original_name: z.string().optional(),
        character: z.string(),
        order: z.number(),
        popularity: z.number(),
        profile_path: z.string().nullable(),
      }),
    ),
  }),
});
export function tmdbProvider(
  token: string,
  persistentAliases = false,
): MovieProvider {
  const aliasCache = new Map<number, string[]>();
  return {
    async load(source) {
      const f = tmdbFilm.parse(
        await tmdb(`movie/${source.id}?append_to_response=credits`, token),
      );
      if (f.id !== source.id) throw new Error("Unexpected movie ID from TMDB.");
      if (
        f.adult ||
        f.video ||
        f.status !== "Released" ||
        !z.iso.date().safeParse(f.release_date).success ||
        f.release_date < "1880-01-01" ||
        f.release_date > new Date().toISOString().slice(0, 10) ||
        !f.title.trim() ||
        !f.poster_path ||
        !f.genres.some((g) => g.name.trim()) ||
        !f.production_countries.some((c) => /^[A-Z]{2}$/.test(c.iso_3166_1)) ||
        f.vote_count < 25
      )
        throw new Ineligible(
          "Missing release, artwork, audience or classification requirements.",
        );
      const cast: CatalogFilm["cast"] = [];
      const byPerson = new Map<number, (typeof f.credits.cast)[number]>();
      for (const credit of f.credits.cast.sort((a, b) => a.order - b.order)) {
        if (!credit.name.trim() || /\buncredited\b/i.test(credit.character))
          continue;
        const first = byPerson.get(credit.id);
        if (!first) byPerson.set(credit.id, credit);
        else if (
          credit.character &&
          !first.character.split(" / ").includes(credit.character)
        )
          first.character = [first.character, credit.character]
            .filter(Boolean)
            .join(" / ");
      }
      const credits = [...byPerson.values()];
      if (credits.length < 4)
        throw new Ineligible("Fewer than four distinct credited people.");
      const db = persistentAliases ? await database() : null;
      if (db) {
        const saved = await rows<{ actor_id: number; aliases: string[] }>(
          db,
          sql`
          SELECT actor_id,aliases FROM person_metadata WHERE actor_id=ANY(${sql.param([...byPerson.keys()])}::int[])
          AND checked_at>now()-interval '90 days'`,
        );
        for (const row of saved) aliasCache.set(row.actor_id, row.aliases);
      }
      const fetched: { id: number; aliases: string[] }[] = [];
      for (const credit of credits) {
        if (!aliasCache.has(credit.id)) {
          let aliases: string[] = [];
          try {
            const person = z
              .object({ also_known_as: z.array(z.string()) })
              .parse(await tmdb(`person/${credit.id}`, token));
            aliases = person.also_known_as.filter(
              (n) => n.trim() && n.length <= 120,
            );
          } catch (error) {
            if (!(error instanceof TmdbError && error.status === 404))
              throw error;
          }
          aliasCache.set(credit.id, aliases);
          fetched.push({ id: credit.id, aliases });
        }
        cast.push({
          id: credit.id,
          name: credit.name,
          character: credit.character,
          billing: credit.order,
          popularity: credit.popularity,
          aliases: [
            ...new Set([
              ...(aliasCache.get(credit.id) ?? []),
              ...(credit.original_name ? [credit.original_name] : []),
            ]),
          ],
          photo: credit.profile_path
            ? `https://image.tmdb.org/t/p/w185${credit.profile_path}`
            : null,
        });
      }
      if (db && fetched.length)
        await db.execute(sql`
        INSERT INTO person_metadata(actor_id,aliases)
        SELECT id,aliases FROM jsonb_to_recordset(${JSON.stringify(fetched)}::jsonb) AS p(id int,aliases text[])
        ON CONFLICT(actor_id) DO UPDATE SET aliases=excluded.aliases,checked_at=now()`);
      if (db) aliasCache.clear();
      return movieSchema.parse({
        id: f.id,
        title: f.title,
        originalTitle: f.original_title,
        year: Number(f.release_date.slice(0, 4)),
        poster: f.poster_path
          ? `https://image.tmdb.org/t/p/w500${f.poster_path}`
          : source.poster,
        genres: f.genres.map((g) => g.name.trim()).filter(Boolean),
        country: f.production_countries.find((c) =>
          /^[A-Z]{2}$/.test(c.iso_3166_1),
        )!.iso_3166_1,
        tier: source.tier,
        popularity: f.popularity,
        votes: f.vote_count,
        franchise: f.belongs_to_collection?.name ?? null,
        cast,
      });
    },
  };
}
export async function lockFilm(tx: Executor, id: number) {
  // Publication takes the exclusive side while reading candidates and freezing cast.
  await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(412260)`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(1401,${id})`);
}
export async function writeFilm(
  tx: Executor,
  film: CatalogFilm,
  curated: boolean,
) {
  const f = movieSchema.parse(film);
  if (new Set(f.cast.map((a) => a.id)).size < 4)
    throw new Ineligible("Fewer than four distinct people.");
  await tx.execute(sql`INSERT INTO movies (id,title,original_title,release_year,poster,genres,country,tier,popularity,votes,franchise,curated)
      VALUES (${f.id},${f.title},${f.originalTitle},${f.year},${f.poster},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(f.genres)}::jsonb)),${f.country},${f.tier},${f.popularity},${f.votes},${f.franchise},${curated})
      ON CONFLICT(id) DO UPDATE SET title=excluded.title, original_title=excluded.original_title,release_year=excluded.release_year,
      poster=excluded.poster,genres=excluded.genres,country=excluded.country,tier=CASE WHEN excluded.curated THEN excluded.tier ELSE movies.tier END,eligible=true,popularity=excluded.popularity,votes=excluded.votes,franchise=excluded.franchise,updated_at=now()`);
  const cast = JSON.stringify([
    ...new Map(f.cast.map((a) => [a.id, a])).values(),
  ]);
  await tx.execute(sql`INSERT INTO actors SELECT id,name,popularity,photo FROM jsonb_to_recordset(${cast}::jsonb) AS c(id int,name text,popularity float8,photo text) ORDER BY id
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,popularity=excluded.popularity,photo=excluded.photo`);
  if (!curated)
    await tx.execute(sql`DELETE FROM actor_aliases WHERE actor_id IN
      (SELECT id FROM jsonb_to_recordset(${cast}::jsonb) AS c(id int))`);
  await tx.execute(
    sql`INSERT INTO actor_aliases SELECT id,jsonb_array_elements_text(aliases) FROM jsonb_to_recordset(${cast}::jsonb) AS c(id int,aliases jsonb) ON CONFLICT DO NOTHING`,
  );
  await tx.execute(sql`DELETE FROM movie_cast WHERE movie_id=${f.id}`);
  await tx.execute(
    sql`INSERT INTO movie_cast SELECT ${f.id},id,character,billing FROM jsonb_to_recordset(${cast}::jsonb) AS c(id int,character text,billing int)`,
  );
}
export async function importFilm(film: CatalogFilm) {
  const db = await database();
  await db.transaction(async (tx) => {
    await lockFilm(tx, film.id);
    await writeFilm(tx, film, true);
  });
}
export async function seedCatalog(refresh = false) {
  const db = await database();
  const films = await fixtures();
  const existing = await rows<{ id: number }>(
    db,
    sql`SELECT id FROM movies WHERE id=ANY(${sql.param(films.map((f) => f.id))}::int[])`,
  );
  const present = new Set(existing.map((f) => f.id));
  for (const film of films) {
    if (!refresh && present.has(film.id)) continue;
    await db.transaction(async (tx) => {
      await lockFilm(tx, film.id);
      if (refresh) {
        // Offline corrections must never replace a previously reviewed live film.
        if (
          (
            await rows(
              tx,
              sql`SELECT 1 FROM catalog_reviews WHERE movie_id=${film.id}`,
            )
          ).length
        )
          return;
      } else if (
        (await rows(tx, sql`SELECT 1 FROM movies WHERE id=${film.id}`)).length
      )
        return;
      await writeFilm(tx, film, true);
    });
  }
}
