import { expect, it } from "vitest";
import { estimatedSuccess, type Recognition } from "../src/server/difficulty";
import { fixtures } from "../src/server/catalog";
import { selectFilms } from "../src/server/challenges";
import { dayOffset } from "../src/server/rules";
const base: Recognition = {
  votes: 500,
  popularity: 15,
  year: 1999,
  castRecognition: 12,
  franchise: null,
  curatedTier: null,
  attempts: 0,
  successes: 0,
};
it("preserves recognition of older films and discounts a single success", () => {
  const known = {
    ...base,
    votes: 8000,
    castRecognition: 50,
    franchise: "Collection",
  };
  expect(estimatedSuccess(known, 2026)).toBeGreaterThan(
    estimatedSuccess({ ...base, popularity: 1000, year: 2026 }, 2026),
  );
  const prior = estimatedSuccess(base, 2026);
  expect(
    estimatedSuccess({ ...base, attempts: 1, successes: 1 }, 2026) - prior,
  ).toBeLessThan(0.013);
  expect(
    estimatedSuccess({ ...base, attempts: 1000, successes: 850 }, 2026),
  ).toBeGreaterThan(0.8);
  expect(
    estimatedSuccess({ ...base, attempts: 1000, successes: 100 }, 2026),
  ).toBeLessThan(0.15);
});
it("keeps all six predicted difficulty steps descending across thirty fixture editions", async () => {
  const films = (await fixtures()).map((f) => {
    const cast = f.cast.filter((a) => a.billing < 5);
    return {
      ...f,
      last: null as string | null,
      success: estimatedSuccess(
        {
          ...base,
          ...f,
          curatedTier: f.tier,
          castRecognition:
            cast.reduce((s, a) => s + a.popularity, 0) /
            Math.max(1, cast.length),
        },
        2026,
      ),
    };
  });
  const seen = new Set<number>();
  for (let i = 0; i < 30; i++) {
    const day = dayOffset("2026-01-01", i),
      pick = selectFilms(day, films);
    expect(new Set(pick.map((f) => f.id)).size).toBe(7);
    pick.forEach((f, r) => {
      if (r) expect(f.success).toBeLessThan(pick[r - 1].success);
      f.last = day;
      seen.add(f.id);
    });
  }
  expect(seen.size).toBe(films.length);
});
