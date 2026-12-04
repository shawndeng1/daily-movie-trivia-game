import { discreteTiers } from "../src/lib/scoring";
import { fixtures } from "../src/server/catalog";
import { selectFilms } from "../src/server/challenges";
import { estimatedSuccess } from "../src/server/difficulty";
import {
  freezeScores,
  estimatedPickShares,
  dayOffset,
} from "../src/server/rules";

if (process.env.NODE_ENV === "production" || process.env.VERCEL)
  throw new Error("Gameplay simulations are development-only.");
const days = Number(process.argv[2] ?? 14);
if (!Number.isSafeInteger(days) || days < 1 || days > 366)
  throw new Error("Choose 1–366 days.");
const films = await fixtures();
const start = "2026-01-01";
const candidates = films.map((f) => {
  const top = f.cast.filter((a) => a.billing < 5);
  const success = estimatedSuccess(
    {
      ...f,
      curatedTier: f.tier,
      castRecognition:
        top.reduce((sum, a) => sum + a.popularity, 0) / Math.max(1, top.length),
      attempts: 0,
      successes: 0,
    },
    2026,
  );
  return { ...f, success, last: null as string | null };
});
let reversals = 0,
  minDrop = 1;
const means = Array<number>(7).fill(0);
for (let i = 0; i < days; i++) {
  const day = dayOffset(start, i),
    picks = selectFilms(day, candidates);
  console.log(
    day,
    picks
      .map((f) => `${f.title} (${Math.round(100 * f.success)}%)`)
      .join(" → "),
  );
  picks.forEach((f, round) => {
    f.last = day;
    means[round] += f.success / days;
    if (round > 0) {
      const drop = picks[round - 1].success - f.success;
      if (drop <= 0) reversals++;
      minDrop = Math.min(minDrop, drop);
    }
  });
}
console.log(
  "Mean modeled success by round (%)",
  means.map((p) => (100 * p).toFixed(1)).join(" / "),
);
console.log(
  "Non-decreasing adjacent pairs",
  reversals,
  "of",
  days * 6,
  "· Smallest drop in percentage points",
  (100 * minDrop).toFixed(2),
);

// Compare candidate Deep Cut gates using the same absolute cutoff and posterior.
for (const fraction of [0, 0.85, 0.9, 0.95]) {
  let credits = 0,
    qualifying = 0,
    pickMass = 0;
  for (const film of films) {
    const shares = estimatedPickShares(film.cast, {});
    const required = Math.min(
      shares.length - 1,
      Math.ceil(shares.length * fraction),
    );
    for (const p of shares) {
      credits++;
      if (p < 0.008 && shares.filter((other) => other > p).length >= required) {
        qualifying++;
        pickMass += p;
      }
    }
  }
  console.log(
    "Deep Cut gate",
    fraction,
    "eligible credits %",
    ((100 * qualifying) / credits).toFixed(1),
    "expected correct picks %",
    ((100 * pickMass) / films.length).toFixed(2),
  );
}
// Sensitivity of the whole ladder to looser or stricter absolute cutoffs.
// Equal film weights prevent a large ensemble from dominating modeled player picks.
for (const multiplier of [0.65, 1, 1.5]) {
  const mass = discreteTiers.map(() => 0),
    credits = discreteTiers.map(() => 0);
  for (const film of films) {
    const shares = estimatedPickShares(film.cast, {});
    for (const p of shares) {
      const moreCommon = shares.filter((other) => other > p).length;
      const index = discreteTiers.findLastIndex(
        (t) =>
          p < t.below * multiplier &&
          moreCommon >=
            Math.min(shares.length - 1, Math.ceil(t.fraction * shares.length)),
      );
      mass[index] += p;
      credits[index]++;
    }
  }
  console.log(
    "Cutoff multiplier",
    multiplier,
    "expected % by award",
    mass.map((n) => ((100 * n) / films.length).toFixed(2)).join("/"),
    "credits",
    credits.join("/"),
  );
}
// Two synthetic audiences with different selection habits. Use separate draws
// to train the score table and to measure the points actually earned from it.
let rng = 1501;
function random() {
  rng = (Math.imul(1664525, rng) + 1013904223) >>> 0;
  return rng / 4294967296;
}
function quantiles(points: number[]) {
  points.sort((a, b) => a - b);
  return [0.1, 0.5, 0.9].map(
    (p) => points[Math.floor(p * (points.length - 1))],
  );
}
for (const population of ["casual", "enthusiast"]) {
  for (const sample of [0, 5, 500]) {
    const earned: number[] = [],
      leads: number[] = [],
      deep: number[] = [];
    for (const film of candidates) {
      const cast = film.cast;
      const weights = cast.map(
        (a) =>
          (1 + Math.log1p(a.popularity)) /
          (1 + a.billing) ** (population === "casual" ? 1.8 : 0.8),
      );
      const total = weights.reduce((s, n) => s + n, 0);
      function pick() {
        let draw = random() * total;
        for (let i = 0; i < weights.length; i++) {
          draw -= weights[i];
          if (draw <= 0) return i;
        }
        return weights.length - 1;
      }
      const counts: Record<number, number> = {};
      for (let i = 0; i < sample; i++) {
        const id = cast[pick()].id;
        counts[id] = (counts[id] ?? 0) + 1;
      }
      const frozen = freezeScores(cast, counts);
      leads.push(frozen[0].points);
      deep.push(...frozen.filter((a) => a.billing >= 10).map((a) => a.points));
      const perFilm: number[] = [];
      for (let i = 0; i < 250; i++) perFilm.push(frozen[pick()].points);
      earned.push(...perFilm);
      if (process.argv.includes("--films"))
        console.log(
          film.title,
          population,
          sample,
          "p10/50/90",
          quantiles(perFilm).join("/"),
        );
    }
    console.log(
      population,
      sample,
      "historical correct picks per film · points p10/50/90",
      quantiles(earned).join("/"),
      "· Deep Cut picks %",
      ((100 * earned.filter((p) => p === 100).length) / earned.length).toFixed(
        2,
      ),
      "· median lead / billing 10+",
      quantiles(leads)[1],
      "/",
      quantiles(deep)[1],
    );
  }
}
if (reversals) process.exitCode = 1;
