import { createHash, randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { database, migrate, rows } from "./db";
import { seedCatalog } from "./catalog";
import {
  dayOffset,
  freezeScores,
  isoDay,
  type CastMember,
  type FrozenActor,
} from "./rules";
import { estimatedSuccess } from "./difficulty";
import type { Film } from "../lib/contracts";
export interface Snapshot {
  film: Film;
  cast: FrozenActor[];
}
export interface Candidate extends Film {
  success: number;
  country: string;
  franchise: string | null;
  last: string | null;
}
function noise(day: string, id: number) {
  return (
    createHash("sha256")
      .update(day + "/" + id)
      .digest()
      .readUInt32BE() /
    2 ** 32
  );
}
export function selectFilms(day: string, candidates: Candidate[], seed = day) {
  if (candidates.length < 7)
    throw new Error("At least seven eligible films are required.");
  const ordered = [...candidates].sort(
    (a, b) => b.success - a.success || a.id - b.id,
  );
  const selected: Candidate[] = [];
  // Disjoint familiarity bands preserve the slope while leaving room for variety.
  for (let round = 0; round < 7; round++) {
    const band = ordered.slice(
      Math.floor((round * ordered.length) / 7),
      Math.floor(((round + 1) * ordered.length) / 7),
    );
    let best = band[0],
      bestCost = Infinity;
    for (const film of band) {
      const age = film.last
        ? (Date.parse(day) - Date.parse(film.last)) / 86400000
        : Infinity;
      let cost = Math.max(0, 14 - age) * 4 + noise(seed, film.id) * 3;
      for (const previous of selected) {
        if (film.franchise && film.franchise === previous.franchise) cost += 8;
        if (film.genres[0] === previous.genres[0]) cost += 1.5;
        if (Math.floor(film.year / 10) === Math.floor(previous.year / 10))
          cost += 1;
        if (film.country === previous.country) cost += 0.3;
      }
      if (cost < bestCost) {
        best = film;
        bestCost = cost;
      }
    }
    selected.push(best);
  }
  return selected;
}
export async function prepareDay(day: string) {
  const db = await database();
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(412260)`);
    if (
      (await rows(tx, sql`SELECT day FROM daily_challenges WHERE day=${day}`))
        .length
    )
      return;
    const cutoff = day < isoDay() ? day : isoDay();
    const candidates = await rows<
      Omit<Candidate, "success"> & {
        votes: number;
        popularity: number;
        castRecognition: number;
        curatedTier: number | null;
        attempts: number;
        successes: number;
      }
    >(
      tx,
      sql`
      WITH credits AS (
        SELECT c.movie_id, count(*) AS n, coalesce(avg(a.popularity) FILTER (WHERE c.billing<5),0) AS recognition
        FROM movie_cast c JOIN actors a ON a.id=c.actor_id GROUP BY c.movie_id
      ), history AS (
        SELECT q.movie_id,count(*)::int AS attempts,count(*) FILTER(WHERE s.outcome='correct')::int AS successes
        FROM official_submissions s JOIN challenge_questions q USING(day,round) WHERE q.day<${cutoff} GROUP BY q.movie_id
      )
      SELECT m.id,title,release_year AS year,poster,genres,country,franchise,votes,popularity,
        CASE WHEN curated THEN tier END AS "curatedTier", credits.recognition AS "castRecognition",
        coalesce(attempts,0) AS attempts,coalesce(successes,0) AS successes,
        (SELECT max(q.day)::text FROM challenge_questions q WHERE q.movie_id=m.id AND q.day<${day}) AS last
      FROM movies m JOIN credits ON credits.movie_id=m.id LEFT JOIN history ON history.movie_id=m.id
      WHERE eligible AND credits.n>=4`,
    );
    const year = Number(day.slice(0, 4));
    const films = selectFilms(
      day,
      candidates.map((f) => ({ ...f, success: estimatedSuccess(f, year) })),
      randomBytes(16).toString("hex"),
    );
    await tx.execute(
      sql`INSERT INTO daily_challenges(day,scoring_version) VALUES (${day},2)`,
    );
    const [config] = await rows<{ prior_strength: number }>(
      tx,
      sql`SELECT prior_strength FROM scoring_configurations WHERE version=2`,
    );
    for (const [i, f] of films.entries()) {
      const cast = await rows<CastMember>(
        tx,
        sql`SELECT a.id,a.name,a.photo,a.popularity,c.billing,c.character_name AS character,
        ARRAY(SELECT alias FROM actor_aliases x WHERE x.actor_id=a.id) AS aliases FROM movie_cast c JOIN actors a ON a.id=c.actor_id
        WHERE c.movie_id=${f.id} ORDER BY c.billing,a.id`,
      );
      const past = await rows<{ actor_id: number; n: number }>(
        tx,
        sql`SELECT d.actor_id,sum(d.count)::int AS n FROM answer_distributions d
        JOIN challenge_questions q USING(day,round) WHERE q.movie_id=${f.id} AND q.day<${cutoff} GROUP BY d.actor_id`,
      );
      const snap: Snapshot = {
        film: {
          id: f.id,
          title: f.title,
          year: f.year,
          genres: f.genres,
          poster: f.poster,
        },
        cast: freezeScores(
          cast,
          Object.fromEntries(past.map((p) => [p.actor_id, p.n])),
          config.prior_strength,
        ),
      };
      await tx.execute(
        sql`INSERT INTO challenge_questions VALUES (${day},${i + 1},${f.id},${JSON.stringify(snap)}::jsonb)`,
      );
    }
  });
}
const cache = globalThis as typeof globalThis & {
  castCallReady?: Promise<void>;
  castCurrent?: { day: string; promise: Promise<void> };
  castPrepared?: { day: string; promise: Promise<void> };
};
export async function initialize() {
  cache.castCallReady ??= (async () => {
    await migrate();
    await seedCatalog();
  })().catch((e) => {
    delete cache.castCallReady;
    throw e;
  });
  await cache.castCallReady;
}
export async function prepareCurrent(day = isoDay()) {
  await initialize();
  if (cache.castCurrent?.day !== day) {
    const promise = prepareDay(day).catch((error) => {
      if (cache.castCurrent?.day === day) delete cache.castCurrent;
      throw error;
    });
    cache.castCurrent = { day, promise };
  }
  return cache.castCurrent.promise;
}
export async function prepareWindow(day = isoDay()) {
  await initialize();
  if (cache.castPrepared?.day === day) return cache.castPrepared.promise;
  const promise = (async () => {
    for (let i = 0; i <= 2; i++) await prepareDay(dayOffset(day, i));
  })().catch((e) => {
    if (cache.castPrepared?.day === day) delete cache.castPrepared;
    throw e;
  });
  cache.castPrepared = { day, promise };
  return promise;
}
