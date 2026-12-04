import { randomUUID } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { isolatedDatabase } from "./test-database";
import { database, rows } from "../src/server/db";
import {
  initialize,
  prepareDay,
  type Snapshot,
} from "../src/server/challenges";
import { dayOffset, isoDay } from "../src/server/rules";
import { loadState, perform } from "../src/server/game";
import { identity } from "../src/server/identity";
import { linkPlayer, deletePlayer } from "../src/server/players";
import { throttleAuth } from "../src/server/auth";

isolatedDatabase();
const today = isoDay(),
  past = dayOffset(today, -1);
const noon = (day: string) => Date.parse(day + "T12:00:00Z");
async function guest() {
  return (await identity())!;
}
async function owner() {
  const id = randomUUID(),
    db = await database();
  await db.execute(sql`INSERT INTO auth_user(id,name,email,"emailVerified","createdAt","updatedAt")
    VALUES(${id},'Private',${id + "@example.test"},false,now(),now())`);
  return id;
}
beforeAll(async () => {
  process.env.SESSION_SECRET = "isolated-tests-session-key-for-gameplay";
  await initialize();
  await prepareDay(today);
  await prepareDay(past);
});
async function finish(
  user: string,
  day: string,
  correct: boolean,
  practice = false,
) {
  const time = noon(practice ? today : day);
  const db = await database();
  const questions = await rows<{ snapshot: Snapshot }>(
    db,
    sql`SELECT snapshot FROM challenge_questions WHERE day=${day} ORDER BY round`,
  );
  await perform(user, { action: "start", day }, time, practice);
  let total = 0;
  for (const [i, q] of questions.entries()) {
    const actor = q.snapshot.cast[0],
      round = i + 1;
    if (correct) {
      await perform(
        user,
        { action: "answer", round, day, answer: actor.name },
        time + i * 2 + 1,
        practice,
      );
      total += actor.points;
    } else
      await perform(
        user,
        { action: "skip", day, round },
        time + i * 2 + 1,
        practice,
      );
    await perform(
      user,
      { action: "next", round, day },
      time + i * 2 + 2,
      practice,
    );
  }
  return total;
}
it("links concurrent devices once, keeps the earlier active deadline, and consumes the guest grant", async () => {
  const account = await owner(),
    a = await guest(),
    b = await guest(),
    now = noon(today);
  await perform(a.id, { action: "start", day: today }, now);
  await perform(b.id, { action: "start", day: today }, now + 1000);
  const linked = await Promise.all([
    linkPlayer(account, b),
    linkPlayer(account, a),
    linkPlayer(account, a),
  ]);
  expect(new Set(linked.map((p) => p.id)).size).toBe(1);
  const user = linked[0].id;
  expect(
    (await loadState(user, "Viewer", undefined, now + 2000)).game?.deadline,
  ).toBe(now + 25000);
  expect(await identity(a.cookie, false)).toBeNull();
  await expect(
    perform(a.id, { action: "start", day: today }, now),
  ).rejects.toThrow();
  const attempts = await Promise.allSettled(
    [1, 2].map(() =>
      perform(user, { action: "skip", round: 1, day: today }, now + 26500),
    ),
  );
  expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    (await loadState(user, "Viewer", undefined, now + 26501)).game?.reveal
      ?.outcome,
  ).toBe("timeout");
});
it("retains the first published result, original conflicting points, streaks, statistics and daily rank", async () => {
  const account = await owner(),
    a = await guest(),
    b = await guest(),
    db = await database();
  const original = await finish(a.id, past, true);
  const retained = await finish(a.id, today, false);
  const other = await finish(b.id, today, true);
  await linkPlayer(account, b);
  const linked = await linkPlayer(account, a);
  const state = await loadState(linked.id, linked.name, "all", noon(today), {
    view: "Statistics",
  });
  expect(state.summary).toMatchObject({
    games: 2,
    best: original,
    average: Math.round(original / 2),
    accuracy: 50,
    longest: 2,
    streak: 2,
  });
  expect(state.statistics?.rounds).toHaveLength(7);
  expect(state.statistics?.rounds.map((r) => r.accuracy)).toEqual(
    Array(7).fill(50),
  );
  expect(state.statistics?.rarest?.points).toBeGreaterThan(0);
  expect(
    state.statistics?.distribution.reduce((n, row) => n + row.games, 0),
  ).toBe(2);
  expect(state.game?.total).toBe(retained);
  expect(state.history[0].rank).toBe(state.game?.rank);
  const board = await loadState(linked.id, linked.name, "all", noon(today), {
    view: "Leaderboard",
  });
  expect(board.leaders.filter((l) => l.mine)).toHaveLength(1);
  expect(board.personalRank?.total).toBe(original);
  expect(
    await rows(
      db,
      sql`SELECT total FROM game_sessions WHERE user_id=${linked.id} AND superseded`,
    ),
  ).toEqual([{ total: other }]);
  expect(
    await rows(
      db,
      sql`SELECT d.day FROM answer_distributions d WHERE d.count<>(SELECT count(*) FROM official_submissions s WHERE (s.day,s.round,s.actor_id)=(d.day,d.round,d.actor_id))`,
    ),
  ).toEqual([]);
});
it("isolates archive games from official scoring, practice reveals and future editions", async () => {
  const p = await guest(),
    db = await database(),
    time = noon(today);
  const [q] = await rows<{ snapshot: Snapshot }>(
    db,
    sql`SELECT snapshot FROM challenge_questions WHERE day=${past} AND round=1`,
  );
  await expect(
    perform(p.id, { action: "start", day: today }, time, true),
  ).rejects.toThrow("past");
  await expect(
    perform(p.id, { action: "start", day: past }, time),
  ).rejects.toThrow("new daily");
  await perform(p.id, { action: "start", day: past }, time, true);
  await perform(
    p.id,
    { action: "answer", day: past, round: 1, answer: q.snapshot.cast[0].name },
    time + 1,
    true,
  );
  const progress = await loadState(p.id, p.name, undefined, time + 1, {
    practiceDay: past,
  });
  expect(progress.game?.reveal).toMatchObject({
    name: q.snapshot.cast[0].name,
    alternatives: [],
    points: q.snapshot.cast[0].points,
  });
  expect(progress.game?.reveal?.film.poster).toBe(q.snapshot.film.poster);
  for (let r = 1; r <= 7; r++) {
    if (r > 1)
      await perform(
        p.id,
        { action: "skip", day: past, round: r },
        time + r * 2,
        true,
      );
    await perform(
      p.id,
      { action: "next", day: past, round: r },
      time + r * 2 + 1,
      true,
    );
  }
  const end = await loadState(p.id, p.name, "all", time + 100, {
    practiceDay: past,
    view: "Statistics",
  });
  expect(end.game?.rounds?.[0].name).toBe(q.snapshot.cast[0].name);
  expect(end.game?.rank).toBeUndefined();
  expect(end.statistics?.practice).toEqual({
    games: 1,
    best: q.snapshot.cast[0].points,
  });
  expect(end.summary.games).toBe(0);
  expect(end.streak).toBe(0);
  expect(end.personalRank).toBeNull();
});
it("paginates tied standings deterministically, including the viewer outside the visible page", async () => {
  const db = await database(),
    players = Array.from({ length: 25 }, () => randomUUID()).sort();
  for (const user of players) {
    await db.execute(
      sql`INSERT INTO users(id,display_name,public_alias) VALUES(${user},'Private name','Public alias')`,
    );
    await db.execute(sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline,total,finished_at)
      VALUES(${randomUUID()},${user},${today},7,'results',now(),0,now())`);
  }
  const viewer = players.at(-1)!;
  const first = await loadState(viewer, "Private name", "daily", noon(today), {
    view: "Leaderboard",
    page: 1,
  });
  const next = await loadState(viewer, "Private name", "daily", noon(today), {
    view: "Leaderboard",
    page: 2,
  });
  expect(first.leaders).toHaveLength(20);
  expect(first.more.leaders).toBe(true);
  expect(first.personalRank).toMatchObject({
    name: "Public alias",
    rank: 1,
    mine: true,
  });
  expect(first.leaders.some((l) => l.mine)).toBe(false);
  expect(next.leaders.some((l) => l.mine)).toBe(true);
  const { leaderboardPage } = await import("../src/server/standings");
  const batched = await Promise.all(
    players.map((id) => leaderboardPage(db, id, today, today, 0, 20)),
  );
  expect(batched.at(-1)?.leaders).toEqual(first.leaders);
  expect(batched.at(-1)?.leaders.some((row) => row.mine)).toBe(false);
  expect(batched.some((page) => page.leaders.some((row) => row.mine))).toBe(
    true,
  );
  expect(batched.every((page) => page.personalRank?.mine)).toBe(true);
});
it("scopes deletion to a recently authenticated owner and removes their games and sessions", async () => {
  const account = await owner(),
    player = await linkPlayer(account, await guest()),
    db = await database(),
    sid = randomUUID();
  await finish(player.id, today, true);
  await db.execute(sql`INSERT INTO auth_session(id,token,"userId","createdAt","updatedAt","expiresAt")
    VALUES(${sid},${randomUUID()},${account},now()-interval '6 minutes',now(),now()+interval '1 day')`);
  await expect(deletePlayer(account, sid)).rejects.toThrow("again");
  await db.execute(
    sql`UPDATE auth_session SET "createdAt"=now() WHERE id=${sid}`,
  );
  const other = await owner();
  await expect(deletePlayer(other, sid)).rejects.toThrow();
  await deletePlayer(account, sid);
  expect(
    await rows(db, sql`SELECT id FROM auth_session WHERE id=${sid}`),
  ).toEqual([]);
  expect(
    await rows(
      db,
      sql`SELECT id FROM game_sessions WHERE user_id=${player.id}`,
    ),
  ).toEqual([]);
  expect(
    await rows(db, sql`SELECT id FROM auth_user WHERE id=${other}`),
  ).toHaveLength(1);
});
it("shares a normalized credential budget across requests", async () => {
  const req = new Request("http://localhost/api/auth/sign-in/email");
  for (let i = 0; i < 12; i++) await throttleAuth(req, "Person@example.test");
  await expect(throttleAuth(req, "person@example.test")).rejects.toMatchObject({
    status: 429,
  });
});

it("allows one account to claim a guest even when two different accounts connect concurrently", async () => {
  const a = await owner(),
    b = await owner(),
    p = await guest();
  await perform(p.id, { day: today, action: "start" }, noon(today));
  const owners = await Promise.all([linkPlayer(a, p), linkPlayer(b, p)]);
  const states = await Promise.all(
    owners.map((o) => loadState(o.id, o.name, "daily", noon(today))),
  );
  expect(states.filter((s) => s.game)).toHaveLength(1);
  expect(owners[0].id).not.toBe(owners[1].id);
  expect(await identity(p.cookie, false)).toBeNull();
});
it("aggregates by UTC day, Monday week, calendar month and lifetime with the same eligibility", async () => {
  const p = await guest(),
    db = await database(),
    day = "2026-06-10";
  const dates = ["2026-05-31", "2026-06-01", "2026-06-08", day];
  for (const [i, date] of dates.entries()) {
    await prepareDay(date);
    await db.execute(sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline,total,finished_at)
      VALUES(${randomUUID()},${p.id},${date},7,'results',now(),${(i + 1) * 100},now())`);
  }
  for (const [period, total] of [
    ["daily", 400],
    ["weekly", 700],
    ["monthly", 900],
    ["all", 1000],
  ] as const) {
    const state = await loadState(p.id, p.name, period, noon(day), {
      view: "Leaderboard",
    });
    expect(state.personalRank).toMatchObject({ total, rank: 1 });
  }
});

it("reports only enrolled canonical beta games, moves consent with the player and deduplicates sharing", async () => {
  const db = await database();
  const source = await guest(),
    outside = await guest(),
    account = await owner();
  await db.execute(
    sql`INSERT INTO beta_participants VALUES(${source.id},${today})`,
  );
  await finish(source.id, today, true);
  await finish(source.id, past, false, true);
  await finish(outside.id, today, false);
  const { POST } = await import("../src/app/api/game/route");
  const { NextRequest } = await import("next/server");
  const mark = (cookie: string) =>
    POST(
      new NextRequest("http://localhost:3000/api/game", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: "cast_session=" + cookie,
        },
        body: JSON.stringify({ action: "shared", day: today }),
      }),
    );
  for (const cookie of [outside.cookie, source.cookie, source.cookie])
    expect((await mark(cookie)).status).toBe(204);
  expect(
    await rows(db, sql`SELECT count(*)::int AS n FROM beta_shares`),
  ).toEqual([{ n: 1 }]);
  const linked = await linkPlayer(account, source);
  expect(await rows(db, sql`SELECT user_id FROM beta_games`)).toEqual([
    { user_id: linked.id },
  ]);
  await db.execute(
    sql`INSERT INTO editorial_roles VALUES(${account},'editor')`,
  );
  expect(await rows(db, sql`SELECT 1 FROM beta_games`)).toHaveLength(0);
});

it("reports a closed synthetic cohort with mature exact-day retention and round denominators", async () => {
  const { readFile } = await import("node:fs/promises");
  const db = await database(),
    player = await guest();
  const days = [-8, -7, -1].map((n) => dayOffset(today, n));
  await db.execute(
    sql`INSERT INTO beta_participants VALUES(${player.id},${days[0]})`,
  );
  for (const d of days) {
    await prepareDay(d);
    await finish(player.id, d, true);
  }
  const abandoned = dayOffset(today, -4);
  await prepareDay(abandoned);
  await perform(
    player.id,
    { action: "start", day: abandoned },
    noon(abandoned),
  );
  await db.execute(
    sql`INSERT INTO beta_shares SELECT id FROM game_sessions WHERE user_id=${player.id} AND day=${days[0]}`,
  );
  const statements = (await readFile("scripts/beta-report.sql", "utf8"))
    .replace(/^--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("SELECT") || s.startsWith("WITH"));
  const results = await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL TIME ZONE 'UTC'`);
    const groups = [];
    for (const statement of statements)
      groups.push(await rows<Record<string, unknown>>(tx, sql.raw(statement)));
    return groups;
  });
  const summary = results[0][0];
  expect(
    [
      summary.starts,
      summary.finishes,
      summary.completion_pct,
      summary.share_pct,
    ].map(Number),
  ).toEqual([4, 3, 75, 33.3]);
  expect(
    [
      results[1][0].reached,
      results[1][0].resolved,
      results[1][0].abandoned,
    ].map(Number),
  ).toEqual([4, 3, 1]);
  expect(
    results[4].map((r) =>
      [r.days_since_first_start, r.mature_players, r.returned].map(Number),
    ),
  ).toEqual([
    [1, 1, 1],
    [7, 1, 1],
  ]);
});
