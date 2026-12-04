import { describe, expect, it } from "vitest";
import {
  freezeScores as scoreCast,
  matchActor,
  normalizeName,
  type CastMember,
} from "../src/server/rules";
import { selectFilms } from "../src/server/challenges";
import { streak } from "../src/server/game";
import { shareText } from "../src/lib/contracts";
function actor(
  id: number,
  name: string,
  billing = 0,
  aliases: string[] = [],
): CastMember {
  return {
    id,
    name,
    billing,
    popularity: 4,
    aliases,
    character: "Character",
    photo: null,
  };
}
const cast = [
  actor(1, "Christian Bale"),
  actor(2, "Cillian Murphy", 1),
  actor(3, "Penélope Cruz", 2),
  actor(4, "Robert Downey Jr.", 3, ["Robert Downey Junior"]),
  actor(5, "Jean-Claude Van Damme", 12),
  actor(6, "Lupita Nyong’o", 50),
];
const freezeScores = (
  cast: Parameters<typeof scoreCast>[0],
  counts: Record<number, number>,
) => scoreCast(cast, counts, 80, 2);

describe("frozen scoring v2", () => {
  it("uses billing and popularity for a finite bounded cold start", () => {
    const frozen = freezeScores(cast, {});
    expect(frozen[0].points).toBeLessThan(frozen[5].points);
    expect(frozen.every((a) => a.points >= 100 && a.points <= 1000)).toBe(true);
    expect(freezeScores([actor(1, "One")], {})[0].points).toBe(100);
    expect(
      freezeScores([{ ...cast[0], popularity: 100 }, actor(2, "Two")], {})[0]
        .points,
    ).toBeLessThan(freezeScores([cast[0], actor(2, "Two")], {})[0].points);
  });
  it("rewards extremely rare answers and discounts popular picks", () => {
    const f = freezeScores(cast, { 1: 1000000, 2: 1 });
    expect(f[0].points).toBe(100);
    expect(f[5].points).toBeGreaterThanOrEqual(999);
    expect(f[1].points).toBeGreaterThan(980);
  });
  it("smooths small samples without changing saved weights", () => {
    const base = freezeScores(cast, {}),
      one = freezeScores(cast, { 6: 1 });
    expect(base[5].points - one[5].points).toBeLessThan(140);
    expect(base).toEqual(freezeScores(cast, {}));
    expect(one).not.toEqual(base);
  });
});
describe("credited full-name validation", () => {
  it.each([
    [" christian BALE ", 1],
    ["Cillian Murphey", 2],
    ["Penelope Cruz", 3],
    ["Robert Downey Jr", 4],
    ["Robert Downey Junior", 4],
    ["Jean Claude Van Damme", 5],
    ["Lupita Nyongo", 6],
    ["Ciillian Murphy", 2],
    ["Cillain Murphy", 2],
  ])("matches %s", (name, id) =>
    expect(matchActor(name as string, cast)?.id).toBe(id),
  );
  it("rejects partial, unrelated and ambiguous names", () => {
    for (const name of [
      "Murphy",
      "Robert",
      "Tom Cruise",
      "",
      "Robert Jr",
      "C Murp",
    ])
      expect(matchActor(name, cast)).toBeUndefined();
    expect(
      matchActor("Cillian Murphey", [
        ...cast,
        actor(7, "Cillian Murphey", 5),
        actor(8, "Cillian Murphey", 4),
      ]),
    ).toBeUndefined();
    expect(
      matchActor("Robin Hoods", [
        actor(1, "Robin Hood"),
        actor(2, "Robin Woods"),
      ]),
    ).toBeUndefined();
  });
  it("normalizes composed and decomposed Unicode equally", () =>
    expect(normalizeName("Pene\u0301lope")).toBe(normalizeName("Penélope")));
});
it("generates a deterministic seven-tier selection and penalizes yesterday's films", () => {
  const all = Array.from({ length: 21 }, (_, i) => ({
    id: i + 1,
    title: String(i),
    year: 2001,
    success: 1 - (i % 7) / 7,
    last: i < 7 ? "2026-05-09" : null,
    genres: ["Drama"],
    country: "US",
    franchise: null,
    poster: "",
  }));
  const chosen = selectFilms("2026-05-10", all);
  expect(chosen.map((f) => 1 + Math.round((1 - f.success) * 7))).toEqual([
    1, 2, 3, 4, 5, 6, 7,
  ]);
  expect(chosen.every((f) => f.id > 7)).toBe(true);
  expect(selectFilms("2026-05-10", [...all].reverse())).toEqual(chosen);
});
it("keeps yesterday's streak active until today's deadline", () => {
  const history = ["2026-05-05", "2026-05-04", "2026-05-02"].map((day) => ({
    day,
    total: 0,
    correct: 0,
  }));
  expect(streak(history, "2026-05-06")).toBe(2);
  expect(streak(history, "2026-05-07")).toBe(0);
});
it("shares only points and aggregate statistics", () => {
  const result = shareText(
    4,
    [
      {
        film: {
          title: "Hidden Film",
          id: 3,
          year: 2000,
          genres: [],
          poster: "",
        },
        name: "Hidden Person",
        round: 1,
        outcome: "correct",
        points: 980,
        photo: null,
        character: null,
        percent: null,
        common: null,
        alternatives: [],
      },
    ],
    null,
    "https://example.org",
    2,
  );
  expect(result).toContain("🟪 980");
  expect(result).not.toContain("Hidden");
  expect(result).not.toContain("Top");
});

it("rejects a partial-name alias but accepts a genuine credited mononym", () => {
  const cast = [actor(1, "Alex Example", 0, ["Alex"]), actor(2, "Cher", 1)];
  expect(matchActor("Alex", cast)).toBeUndefined();
  expect(matchActor("Cher", cast)?.id).toBe(2);
});
it("can award a supporting celebrity fewer points than the lead", () => {
  const [lead, cameo] = freezeScores(
    [actor(1, "Lead", 0), { ...actor(2, "Celebrity", 1), popularity: 400 }],
    {},
  );
  expect(cameo.points).toBeLessThan(lead.points);
});
