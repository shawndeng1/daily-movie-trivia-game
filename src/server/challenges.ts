import { currentVersion, discreteVersion, discreteTiers } from "../lib/scoring";
import { createHash, randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { database, migrate, rows, type Executor } from "./db";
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
export async function publicationCandidates(tx: Executor, day: string) {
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
        FROM editorial_cast c JOIN actors a ON a.id=c.actor_id GROUP BY c.movie_id
      ), history AS (
        SELECT q.movie_id,count(*)::int AS attempts,count(*) FILTER(WHERE s.outcome='correct')::int AS successes
        FROM official_submissions s JOIN challenge_questions q USING(day,round) WHERE q.day<${cutoff} GROUP BY q.movie_id
      )
      SELECT m.id,coalesce(e.title,m.title) AS title,release_year AS year,poster,genres,country,franchise,votes,popularity,
        coalesce(e.tier,CASE WHEN curated THEN m.tier END) AS "curatedTier", credits.recognition AS "castRecognition",
        coalesce(attempts,0) AS attempts,coalesce(successes,0) AS successes,
        greatest((SELECT max(q.day) FROM challenge_questions q WHERE q.movie_id=m.id AND q.day<${day}),
          recent.last)::text AS last
      FROM movies m LEFT JOIN movie_edits e ON e.movie_id=m.id
      LEFT JOIN (SELECT (film->'film'->>'id')::int AS movie_id,max(day) AS last FROM edition_drafts,
        LATERAL jsonb_array_elements(scheduled) film WHERE day<${day} GROUP BY 1) recent ON recent.movie_id=m.id
      JOIN credits ON credits.movie_id=m.id LEFT JOIN history ON history.movie_id=m.id
      WHERE eligible AND credits.n>=4`,
  );
  const year = Number(day.slice(0, 4));
  return candidates.map((f) => ({ ...f, success: estimatedSuccess(f, year) }));
}
async function createLineup(tx: Executor, day: string) {
  const cutoff = day < isoDay() ? day : isoDay();
  const films = selectFilms(
    day,
    await publicationCandidates(tx, day),
    randomBytes(16).toString("hex"),
  );
  const rounds: Snapshot[] = [];
  for (const film of films) rounds.push(await freezeMovie(tx, film.id, cutoff));
  return rounds;
}

export async function freezeMovie(
  tx: Executor,
  movieId: number,
  cutoff: string,
): Promise<Snapshot> {
  const [f] = await rows<Film>(
    tx,
    sql`SELECT m.id,coalesce(e.title,m.title) AS title,m.release_year AS year,m.genres,m.poster FROM movies m LEFT JOIN movie_edits e ON e.movie_id=m.id WHERE m.id=${movieId} AND m.eligible`,
  );
  if (!f) throw new Error("Choose an eligible movie.");
  const cast = await rows<CastMember>(
    tx,
    sql`SELECT a.id,coalesce(e.name,a.name) AS name,a.photo,a.popularity,c.billing,c.character_name AS character,
        coalesce(e.aliases, ARRAY(SELECT alias FROM actor_aliases x WHERE x.actor_id=a.id)) AS aliases
        FROM editorial_cast c JOIN actors a ON a.id=c.actor_id LEFT JOIN actor_edits e ON e.actor_id=a.id
        WHERE c.movie_id=${movieId} ORDER BY c.billing,a.id`,
  );
  if (cast.length < 4)
    throw new Error("Choose a movie with at least four credited performers.");
  return { film: f, cast: await scoreCast(tx, f.id, cast, cutoff) };
}

async function scoreCast(
  tx: Executor,
  movieId: number,
  cast: CastMember[],
  cutoff: string,
) {
  const [config] = await rows<{ prior_strength: number }>(
    tx,
    sql`SELECT prior_strength FROM scoring_configurations WHERE version=${currentVersion}`,
  );
  const past = await rows<{ actor_id: number; n: number }>(
    tx,
    sql`SELECT d.actor_id,sum(d.count)::int AS n FROM answer_distributions d
        JOIN challenge_questions q USING(day,round) WHERE q.movie_id=${movieId} AND q.day<${cutoff} GROUP BY d.actor_id`,
  );
  return freezeScores(
    cast,
    Object.fromEntries(past.map((p) => [p.actor_id, p.n])),
    config.prior_strength,
  );
}

type Draft = {
  rounds: Snapshot[];
  scheduled: Snapshot[];
  revision: number;
  scoring_version: number;
};
export async function readDraft(tx: Executor, day: string) {
  const [draft] = await rows<Draft>(
    tx,
    sql`SELECT rounds,scheduled,revision,scoring_version FROM edition_drafts WHERE day=${day} FOR UPDATE`,
  );
  if (!draft || draft.scoring_version === currentVersion) return draft;
  // Preserve each editorial cut, including unapproved changes and the scheduled fallback.
  const cutoff = day < isoDay() ? day : isoDay();
  const upgrade = async (lineup: Snapshot[]) => {
    for (const round of lineup)
      round.cast = await scoreCast(tx, round.film.id, round.cast, cutoff);
  };
  await upgrade(draft.rounds);
  await upgrade(draft.scheduled);
  draft.revision++;
  draft.scoring_version = currentVersion;
  await tx.execute(
    sql`UPDATE edition_drafts SET rounds=${JSON.stringify(draft.rounds)}::jsonb,scheduled=${JSON.stringify(draft.scheduled)}::jsonb,revision=${draft.revision},scoring_version=${currentVersion} WHERE day=${day}`,
  );
  return draft;
}

export function validateLineup(
  rounds: Snapshot[],
  version: number = currentVersion,
) {
  if (
    rounds.length !== 7 ||
    new Set(rounds.map((r) => r.film.id)).size !== 7 ||
    rounds.some(
      (r) =>
        r.cast.length < 4 ||
        !r.film.title ||
        !r.film.poster ||
        r.cast.some((a) =>
          version === discreteVersion
            ? !discreteTiers.some((t) => t.min === a.points)
            : ![1, 2].includes(version) ||
              !Number.isInteger(a.points) ||
              a.points < 100 ||
              a.points > 1000,
        ),
    )
  )
    throw new Error("Invalid edition lineup.");
}

export async function publishLineup(
  tx: Executor,
  day: string,
  rounds: Snapshot[],
) {
  validateLineup(rounds);
  await tx.execute(
    sql`INSERT INTO daily_challenges(day,scoring_version) VALUES (${day},${currentVersion})`,
  );
  for (const [i, round] of rounds.entries())
    await tx.execute(
      sql`INSERT INTO challenge_questions VALUES (${day},${i + 1},${round.film.id},${JSON.stringify(round)}::jsonb)`,
    );
  await tx.execute(sql`DELETE FROM edition_drafts WHERE day=${day}`);
}

export async function createDraft(tx: Executor, day: string) {
  if (
    (
      await rows(
        tx,
        sql`SELECT day FROM daily_challenges WHERE day=${day} UNION ALL SELECT day FROM edition_drafts WHERE day=${day}`,
      )
    ).length
  )
    return false;
  const lineup = await createLineup(tx, day);
  validateLineup(lineup);
  const data = JSON.stringify(lineup);
  await tx.execute(
    sql`INSERT INTO edition_drafts(day,rounds,scheduled) VALUES(${day},${data}::jsonb,${data}::jsonb)`,
  );
  return true;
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
    const draft = await readDraft(tx, day);
    await publishLineup(
      tx,
      day,
      draft?.scheduled ?? (await createLineup(tx, day)),
    );
  });
}
const cache = globalThis as typeof globalThis & {
  castCallReady?: Promise<void>;
  castCurrent?: { day: string; promise: Promise<void> };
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
  await prepareDay(day);
  const db = await database();
  const missed = await rows<{ day: string }>(
    db,
    sql`SELECT day::text FROM edition_drafts WHERE day<${day} ORDER BY day`,
  );
  for (const edition of missed) await prepareDay(edition.day);
  for (let i = 1; i <= 30; i++)
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(412260)`);
      await createDraft(tx, dayOffset(day, i));
    });
}
