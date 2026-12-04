import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import { isolatedDatabase } from "./test-database";
import { fixtures } from "../src/server/catalog";
import {
  initialize,
  publishLineup,
  readDraft,
  prepareDay,
  type Snapshot,
} from "../src/server/challenges";
import { database, rows } from "../src/server/db";
import { gameView, perform } from "../src/server/game";
import { playerRecords } from "../src/server/records";
import { freezeScores, estimatedPickShares } from "../src/server/rules";
import { awardTier, discreteTiers } from "../src/lib/scoring";
import { shareText, type Reveal } from "../src/lib/contracts";

isolatedDatabase();
const modern = "2025-09-02",
  classic = "2025-09-01";
const a = randomUUID(),
  b = randomUUID();
let lineup: Snapshot[];
beforeAll(async () => {
  await initialize();
  const db = await database();
  lineup = (await fixtures())
    .slice(0, 7)
    .map(({ id, title, year, genres, poster, cast }) => ({
      film: { id, title, year, genres, poster },
      cast: cast.map((actor, i) => ({ ...actor, points: i === 0 ? 100 : 10 })),
    }));
  await db.transaction((tx) => publishLineup(tx, modern, lineup));
  await db.execute(
    sql`INSERT INTO daily_challenges(day,scoring_version) VALUES (${classic},2)`,
  );
  for (const [i, r] of lineup.entries()) {
    const cast = r.cast.map((actor, j) => ({
      ...actor,
      points: j === 0 ? 1000 : 500,
    }));
    await db.execute(
      sql`INSERT INTO challenge_questions VALUES (${classic},${i + 1},${r.film.id},${JSON.stringify({ ...r, cast })}::jsonb)`,
    );
  }
  await db.execute(
    sql`INSERT INTO users(id,display_name) VALUES(${a},'A'),(${b},'B')`,
  );
});

it("calibrates six monotonic awards, smooths one observation, and limits the rarest tail across cast sizes", async () => {
  const films = await fixtures();
  const seen = new Set<number>();
  for (const film of films) {
    const weights = estimatedPickShares(film.cast, {});
    const updated = estimatedPickShares(film.cast, { [film.cast[0].id]: 1 });
    expect(weights.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 10);
    expect(updated[0]).toBeCloseTo((80 * weights[0] + 1) / 81, 10);
    const cast = freezeScores(film.cast, {});
    expect(cast.filter((r) => r.points === 100).length).toBeLessThanOrEqual(
      Math.max(1, Math.floor(cast.length / 10)),
    );
    const ranked = cast
      .map((actor, i) => ({ points: actor.points, p: weights[i] }))
      .sort((x, y) => y.p - x.p);
    expect(ranked.map((r) => r.points)).toEqual(
      ranked.map((r) => r.points).sort((x, y) => x - y),
    );
    for (const actor of cast) seen.add(actor.points);
  }
  expect([...seen].sort((x, y) => x - y)).toEqual([10, 15, 30, 60, 85, 100]);
  expect(
    [10, 15, 30, 60, 85, 100].map((points) => awardTier(points, 3).label),
  ).toEqual([
    "Blockbuster",
    "Box Office Hit",
    "Fan Favourite",
    "Cult Classic",
    "Hidden Gem",
    "Deep Cut",
  ]);
  expect(() => awardTier(99, 3)).toThrow();
  expect(awardTier(100, 2).label).toBe("Common");
  expect(awardTier(100, 3).label).toBe("Deep Cut");
});

it("shares the exact new scale without exposing the film, and retains the two classic formats", () => {
  const rounds = [...discreteTiers.map((t) => t.min), 0].map((points) => ({
    points,
    outcome: points ? "correct" : "skip",
    film: lineup[0].film,
    name: lineup[0].cast[0].name,
  })) as Reveal[];
  expect(shareText(42, rounds, 1, "https://example.org", 3)).toBe(
    "Cast Call #042\n\n⬜ 10\n🟦 15\n🟩 30\n🟪 60\n🟨 85\n🟥 100\n⬛ 0\n\n300/700 · 6/7\n\nhttps://example.org",
  );
  for (const version of [1, 2])
    expect(
      shareText(42, [{ ...rounds[0], points: 619 }], 1, "url", version),
    ).toBe(
      "🎬 Cast Call · Daily Challenge #42\n🟩 619\nTotal: 619 / 7,000\n1/7 correct\nTop 1%\nurl",
    );
});

it("awards 700 for seven Deep Cuts and normalizes mixed-era ranks, statistics, raw history and practice", async () => {
  const db = await database();
  async function finish(
    player: string,
    day: string,
    actor: number,
    practice = false,
  ) {
    const now = Date.parse((practice ? modern : day) + "T12:00:00Z");
    await perform(player, { day, action: "start" }, now, practice);
    const game = await gameView(db, player, day, now, practice);
    expect(game?.film).toEqual({
      title: lineup[0].film.title,
      year: lineup[0].film.year,
    });
    for (const [i, r] of lineup.entries()) {
      const round = i + 1;
      await perform(
        player,
        { day, round, action: "answer", answer: r.cast[actor].name },
        now + round * 2,
        practice,
      );
      await perform(
        player,
        { day, round, action: "next" },
        now + round * 2 + 1,
        practice,
      );
    }
    return gameView(db, player, day, now + 20, practice);
  }
  expect((await finish(a, modern, 0))?.total).toBe(700);
  expect((await finish(b, classic, 0))?.total).toBe(7000);
  const board = () =>
    playerRecords(db, a, modern, "all", { view: "Leaderboard" });
  expect((await board()).leaders.map((p) => [p.total, p.rank])).toEqual([
    [700, 1],
    [700, 1],
  ]);
  await finish(a, classic, 1);
  expect((await board()).personalRank?.total).toBe(1050);
  const stats = await playerRecords(db, a, modern, "all", {
    view: "Statistics",
  });
  expect(stats.summary).toMatchObject({
    best: 700,
    average: 525,
    accuracy: 100,
    games: 2,
  });
  expect(
    stats.statistics?.rounds.every(
      (r) => r.average === 75 && r.accuracy === 100,
    ),
  ).toBe(true);
  expect(stats.statistics?.distribution).toEqual([
    { band: 3, games: 1 },
    { band: 6, games: 1 },
  ]);
  expect(stats.history.map((h) => [h.scoringVersion, h.total])).toEqual([
    [3, 700],
    [2, 3500],
  ]);
  expect((await finish(a, classic, 0, true))?.total).toBe(7000);
  const [archiveA, archiveB] = await Promise.all(
    [a, b].map((user) =>
      playerRecords(db, user, modern, "daily", { view: "Archive" }),
    ),
  );
  expect(archiveA.archive[0]).toMatchObject({
    officialTotal: 3500,
    practiceTotal: 7000,
    players: 2,
  });
  expect(archiveB.archive[0]).toMatchObject({
    officialTotal: 7000,
    practiceTotal: null,
    players: 2,
  });
  expect((await board()).personalRank?.total).toBe(1050);
});

it("rejects out-of-era awards, nonzero misses and totals beyond 700 in the database", async () => {
  const db = await database();
  const invalidDay = "2025-10-02";
  await db.execute(
    sql`INSERT INTO daily_challenges(day,scoring_version) VALUES(${invalidDay},3)`,
  );
  const invalid = structuredClone(lineup[0]);
  invalid.cast[0].points = 619;
  await expect(
    db.execute(
      sql`INSERT INTO challenge_questions VALUES(${invalidDay},1,${invalid.film.id},${JSON.stringify(invalid)}::jsonb)`,
    ),
  ).rejects.toMatchObject({ cause: { code: "23514" } });
  for (const [day, points, outcome] of [
    [modern, 99, "correct"],
    [modern, 619, "correct"],
    [classic, 15, "correct"],
    [modern, 10, "skip"],
    [modern, 15, "timeout"],
    [modern, 10, "incorrect"],
  ] as const) {
    const user = randomUUID(),
      game = randomUUID();
    await db.execute(
      sql`INSERT INTO users(id,display_name) VALUES(${user},'Test')`,
    );
    await db.execute(
      sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline) VALUES(${game},${user},${day},1,'play',now())`,
    );
    await expect(
      db.execute(sql`INSERT INTO player_submissions(game_id,day,round,outcome,actor_id,points)
      VALUES(${game},${day},1,${outcome},${outcome === "correct" ? lineup[0].cast[0].id : null},${points})`),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    if (day === modern)
      await expect(
        db.execute(sql`UPDATE game_sessions SET total=701 WHERE id=${game}`),
      ).rejects.toMatchObject({ cause: { code: "23514" } });
  }
});

it("converts edited and scheduled legacy drafts independently and freezes only the scheduled cut on turnover", async () => {
  const day = "2025-10-01",
    db = await database();
  const rounds = lineup.map((r) => ({
    ...r,
    cast: freezeScores(r.cast, {}, 80, 2),
  }));
  const edited = structuredClone(rounds);
  edited[0].film.title = "Pending title correction";
  await db.execute(
    sql`INSERT INTO edition_drafts(day,rounds,scheduled,scoring_version,edited) VALUES(${day},${JSON.stringify(edited)}::jsonb,${JSON.stringify(rounds)}::jsonb,2,true)`,
  );
  const draft = await db.transaction((tx) => readDraft(tx, day));
  expect(draft).toMatchObject({ revision: 2, scoring_version: 3 });
  expect(draft.rounds[0].film.title).toBe(edited[0].film.title);
  await prepareDay(day);
  expect(
    await rows(
      db,
      sql`SELECT snapshot,scoring_version FROM challenge_questions JOIN daily_challenges USING(day) WHERE day=${day} AND round=1`,
    ),
  ).toEqual([{ snapshot: draft.scheduled[0], scoring_version: 3 }]);
});
