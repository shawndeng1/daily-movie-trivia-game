import { createHash } from "node:crypto";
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
import type { Film } from "../lib/contracts";
export interface Snapshot {
  film: Film;
  cast: FrozenActor[];
}
interface Candidate extends Film {
  tier: number;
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
export function selectFilms(day: string, candidates: Candidate[]) {
  const selected: Candidate[] = [];
  for (let tier = 1; tier <= 7; tier++) {
    const options = candidates.filter((m) => m.tier === tier);
    function cost(f: Candidate) {
      const age = f.last
        ? (Date.parse(day) - Date.parse(f.last)) / 86400000
        : Infinity;
      const repeat = Math.max(0, 14 - age) * 4;
      return (
        repeat +
        noise(day, f.id) * 3 +
        selected.reduce(
          (s, m) =>
            s +
            (m.franchise && m.franchise === f.franchise ? 8 : 0) +
            (m.genres[0] === f.genres[0] ? 1.5 : 0) +
            (Math.floor(m.year / 10) === Math.floor(f.year / 10) ? 1 : 0) +
            (m.country === f.country ? 0.3 : 0),
          0,
        )
      );
    }
    options.sort((a, b) => cost(a) - cost(b) || a.id - b.id);
    if (!options[0]) throw new Error(`No eligible film for tier ${tier}`);
    selected.push(options[0]);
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
    const candidates = await rows<Candidate>(
      tx,
      sql`SELECT id,title,release_year AS year,poster,genres,country,franchise,tier,
      (SELECT max(q.day)::text FROM challenge_questions q WHERE q.movie_id=m.id AND q.day<${day}) AS last FROM movies m
      WHERE (SELECT count(*) FROM movie_cast c WHERE c.movie_id=m.id)>=4`,
    );
    const films = selectFilms(day, candidates);
    await tx.execute(
      sql`INSERT INTO daily_challenges(day,scoring_version) VALUES (${day},1)`,
    );
    const [config] = await rows<{ prior_strength: number }>(
      tx,
      sql`SELECT prior_strength FROM scoring_configurations WHERE version=1`,
    );
    const cutoff = day < isoDay() ? day : isoDay();
    for (const f of films) {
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
      const [sample] = await rows<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM player_submissions s JOIN challenge_questions q USING(day,round) WHERE q.movie_id=${f.id} AND q.day<${cutoff}`,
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
          sample.n,
        ),
      };
      await tx.execute(
        sql`INSERT INTO challenge_questions VALUES (${day},${f.tier},${f.id},${JSON.stringify(snap)}::jsonb)`,
      );
    }
  });
}
const cache = globalThis as typeof globalThis & {
  castCallReady?: Promise<void>;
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
export async function prepareWindow(day = isoDay()) {
  await initialize();
  if (cache.castPrepared?.day === day) return cache.castPrepared.promise;
  const promise = (async () => {
    for (let i = 0; i <= 2; i++) await prepareDay(dayOffset(day, i));
  })().catch((e) => {
    delete cache.castPrepared;
    throw e;
  });
  cache.castPrepared = { day, promise };
  return promise;
}
