import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { isolatedDatabase } from "./test-database";
import {
  initialize,
  prepareDay,
  prepareWindow,
  type Snapshot,
} from "../src/server/challenges";
import { database, rows } from "../src/server/db";
import { isoDay, dayOffset } from "../src/server/rules";
import { identity } from "../src/server/identity";
import { prune, runJob } from "../src/server/operations";
import { POST as auth } from "../src/app/api/auth/[...path]/route";
import { GET, POST } from "../src/app/api/admin/route";
import { POST as review, GET as ownReviews } from "../src/app/api/review/route";
import { deletePlayer, linkPlayer } from "../src/server/players";
import { loadState, perform } from "../src/server/game";
import { mailToken } from "./mailbox";

isolatedDatabase();
const origin = "http://localhost:3000",
  today = isoDay(),
  tomorrow = dayOffset(today, 1);
let cookie = "",
  account = "";
function req(path: string, body?: object, session = cookie, from = origin) {
  return new NextRequest(origin + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      origin: from,
      cookie: session,
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const change = (command: object) =>
  POST(req("admin", { reason: "Reviewed fixture evidence", command }));
beforeAll(async () => {
  process.env.SESSION_SECRET = "production-regression-session-secret-key";
  process.env.AUTH_BASE_URL = origin;
  process.env.LOCAL_MAIL_DIR = mkdtempSync(
    join(tmpdir(), "cast-editorial-mail-"),
  );
  await initialize();
  const email = "operator@example.test",
    data = { email, password: "a strong fixture passphrase" };
  await auth(req("auth/sign-up/email", data, ""));
  await auth(
    req("auth/verify-email", { token: await mailToken(email, "verify") }, ""),
  );
  const signed = await auth(req("auth/sign-in/email", data, ""));
  cookie = signed.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  const [user] = await rows<{ id: string }>(
    await database(),
    sql`SELECT id FROM auth_user WHERE email=${email}`,
  );
  account = user.id;
});

it("enforces live roles, reviews draft revisions and freezes one publication under concurrency", async () => {
  const db = await database();
  expect((await GET(req("admin", undefined, ""))).status).toBe(401);
  expect((await GET(req("admin"))).status).toBe(403);
  await db.execute(
    sql`INSERT INTO editorial_roles VALUES(${account},'editor')`,
  );
  expect(
    (
      await POST(
        req(
          "admin",
          { command: { action: "create", day: tomorrow }, reason: "test" },
          cookie,
          "https://elsewhere.example",
        ),
      )
    ).status,
  ).toBe(403);
  expect((await change({ action: "create", day: tomorrow })).ok).toBe(true);
  const data = await (await GET(req("admin?day=" + tomorrow))).json();
  const original = data.preview.rounds as Snapshot[];
  expect(data.history).toBeUndefined();
  const movie = data.movies.find(
    (f: { id: number }) => !original.some((r) => r.film.id === f.id),
  );
  expect(
    (
      await change({
        action: "replace",
        day: tomorrow,
        revision: 1,
        round: 1,
        movie: movie.id,
      })
    ).ok,
  ).toBe(true);
  expect(
    (await change({ action: "publish", day: tomorrow, revision: 2 })).status,
  ).toBe(403);
  await db.execute(
    sql`UPDATE editorial_roles SET role='administrator' WHERE account_id=${account}`,
  );
  expect(
    (await change({ action: "publish", day: tomorrow, revision: 1 })).status,
  ).toBe(409);
  const attempts = await Promise.all(
    [1, 2].map(() => change({ action: "publish", day: tomorrow, revision: 2 })),
  );
  expect(attempts.map((r) => r.status).sort()).toEqual([200, 409]);
  await change({
    action: "movie",
    movie: movie.id,
    title: "An edited title",
    tier: 7,
  });
  const frozen = await rows<{ snapshot: Snapshot }>(
    db,
    sql`SELECT snapshot FROM challenge_questions WHERE day=${tomorrow} ORDER BY round`,
  );
  expect(frozen).toHaveLength(7);
  expect(frozen[0].snapshot.film.title).toBe(movie.title);
  expect((await change({ action: "create", day: tomorrow })).status).toBe(409);
  await expect(
    db.execute(
      sql`UPDATE challenge_questions SET snapshot='{}' WHERE day=${tomorrow}`,
    ),
  ).rejects.toThrow();
  expect(
    await rows(
      db,
      sql`SELECT action FROM editorial_audit WHERE action='publish'`,
    ),
  ).toEqual([{ action: "publish" }]);
});

it("prepares 30 dates, retries safely, recovers missed days and falls back to the approved lineup", async () => {
  const db = await database();
  await prepareWindow(today);
  await prepareWindow(today);
  expect(
    await rows(
      db,
      sql`SELECT count(*)::int AS n FROM edition_drafts WHERE day BETWEEN ${tomorrow} AND ${dayOffset(today, 30)}`,
    ),
  ).toEqual([{ n: 29 }]);
  const day = dayOffset(today, 2),
    yesterday = dayOffset(today, -1);
  const [draft] = await rows<{ scheduled: Snapshot[] }>(
    db,
    sql`SELECT scheduled FROM edition_drafts WHERE day=${day}`,
  );
  await db.execute(
    sql`UPDATE edition_drafts SET day=${yesterday},edited=true,rounds=scheduled #- '{0,film,title}' WHERE day=${day}`,
  );
  await prepareWindow(today);
  const [published] = await rows<{ snapshot: Snapshot }>(
    db,
    sql`SELECT snapshot FROM challenge_questions WHERE day=${yesterday} AND round=1`,
  );
  expect(published.snapshot).toEqual(draft.scheduled[0]);
  await expect(
    runJob("daily", async () => {
      throw new Error("fixture interruption");
    }),
  ).rejects.toThrow("fixture interruption");
  await runJob("daily", async () => {
    expect(await runJob("daily")).toBe("busy");
  });
  expect(
    await rows(db, sql`SELECT state FROM job_status WHERE name='daily'`),
  ).toEqual([{ state: "ok" }]);
});

it("limits evidence to the owner and reverses a reviewed ranking change without rewriting points or ties", async () => {
  const guest = (await identity())!,
    other = (await identity())!,
    db = await database();
  for (const u of [other, guest]) {
    await perform(u.id, { action: "start", day: today });
    for (let round = 1; round <= 7; round++) {
      await perform(u.id, { action: "skip", day: today, round });
      await perform(u.id, { action: "next", day: today, round });
    }
  }
  const grant = "cast_session=" + guest.cookie,
    form = { day: today, round: 2, note: "Check the credited performer" };
  expect((await review(req("review", form, grant))).ok).toBe(true);
  const [c] = await rows<{ id: string; game_id: string }>(
    db,
    sql`SELECT id,game_id FROM review_cases`,
  );
  expect(
    await (
      await ownReviews(req("review", undefined, "cast_session=" + other.cookie))
    ).json(),
  ).toEqual([]);
  await change({ action: "resolve", caseId: c.id, status: "upheld" });
  const adjust = (delta: number, previous: number) =>
    change({ action: "adjust", caseId: c.id, delta, previous });
  expect((await adjust(701, 0)).status).toBe(409);
  expect((await adjust(150, 0)).ok).toBe(true);
  await expect(
    db.execute(sql`UPDATE game_sessions SET total=150 WHERE id=${c.game_id}`),
  ).rejects.toThrow();
  expect((await loadState(other.id, other.name)).game?.rank).toBe(2);
  expect((await loadState(guest.id, guest.name)).game?.total).toBe(0);
  expect((await adjust(20, 0)).status).toBe(409);
  expect((await adjust(0, 150)).ok).toBe(true);
  expect((await loadState(other.id, other.name)).game?.rank).toBe(1);
  expect(
    await rows(
      db,
      sql`SELECT sum(points)::int AS points FROM player_submissions WHERE game_id=${c.game_id}`,
    ),
  ).toEqual([{ points: 0 }]);
  expect(
    await rows(
      db,
      sql`SELECT detail->>'to' AS delta FROM editorial_audit WHERE action='adjust' ORDER BY id`,
    ),
  ).toEqual([{ delta: "150" }, { delta: "0" }]);
  expect(
    (await review(req("review", { ...form, appeal: true }, grant))).ok,
  ).toBe(true);
  const owner = randomUUID(),
    fresh = randomUUID();
  await db.execute(
    sql`INSERT INTO auth_user(id,name,email,"emailVerified","createdAt","updatedAt") VALUES(${owner},'Reviewer','merged@example.test',true,now(),now())`,
  );
  await db.execute(
    sql`INSERT INTO auth_session(id,token,"userId","expiresAt","createdAt","updatedAt") VALUES(${fresh},${randomUUID()},${owner},now()+interval '1 day',now(),now())`,
  );
  const merged = await linkPlayer(owner, other);
  await linkPlayer(owner, guest);
  expect(
    await rows(
      db,
      sql`SELECT superseded FROM game_sessions WHERE id=${c.game_id}`,
    ),
  ).toEqual([{ superseded: true }]);
  expect((await adjust(100, 0)).ok).toBe(false);
  expect((await loadState(merged.id, merged.name)).game?.rank).toBe(1);
  await deletePlayer(owner, fresh);
  expect(
    await rows(
      db,
      sql`SELECT delta FROM ranking_adjustments WHERE game_id=${c.game_id}`,
    ),
  ).toEqual([]);
  expect(
    await rows(
      db,
      sql`SELECT count(*)::int AS n FROM editorial_audit WHERE action='adjust' AND target=${c.game_id}`,
    ),
  ).toEqual([{ n: 2 }]);
});

it("prunes expired grants and unclaimed practice records while retaining earned official points and audit history", async () => {
  const guest = (await identity())!,
    db = await database();
  await prepareDay(today);
  await perform(guest.id, { day: today, action: "start" });
  await perform(guest.id, { day: today, round: 1, action: "skip" });
  await perform(
    guest.id,
    { day: dayOffset(today, -1), action: "start" },
    undefined,
    true,
  );
  await db.execute(
    sql`UPDATE anonymous_sessions SET expires_at=now()-interval '400 days' WHERE id=${guest.sessionId}`,
  );
  await db.execute(
    sql`INSERT INTO auth_throttle VALUES(${randomUUID()},now()-interval '1 day',1)`,
  );
  await db.execute(
    sql`UPDATE editorial_audit SET at=now()-interval '1000 days'`,
  );
  await prune();
  await prune();
  expect(await identity(guest.cookie, false)).toBeNull();
  expect(
    await rows(
      db,
      sql`SELECT mode,total FROM game_sessions WHERE user_id=${guest.id}`,
    ),
  ).toEqual([{ mode: "official", total: 0 }]);
  expect(
    await rows(db, sql`SELECT public_alias FROM users WHERE id=${guest.id}`),
  ).toEqual([{ public_alias: "Archived viewer" }]);
  expect(
    await rows(db, sql`SELECT DISTINCT action FROM editorial_audit`),
  ).toEqual([{ action: "adjust" }]);
  expect(
    await rows(
      db,
      sql`SELECT key FROM auth_throttle WHERE window_start<now()-interval '1 day'`,
    ),
  ).toEqual([]);
});

it("reports authenticated schedule health and alerts on invalid upcoming snapshots without exposing films", async () => {
  const { GET: health } = await import("../src/app/api/health/route");
  const secret = "private-test-schedule-key";
  process.env.CRON_SECRET = secret;
  const db = await database();
  await runJob("retention");
  await db.execute(
    sql`UPDATE job_status SET enabled=false WHERE name='catalog'`,
  );
  const check = () =>
    health(
      new Request(origin + "/api/health?scope=jobs", {
        headers: { authorization: "Bearer " + secret },
      }),
    );
  expect(
    (await health(new Request(origin + "/api/health?scope=jobs"))).status,
  ).toBe(401);
  const healthy = await check();
  expect(healthy.status).toBe(200);
  expect(await healthy.json()).toMatchObject({
    healthy: true,
    missingOrInvalid: 0,
  });
  await db.execute(
    sql`UPDATE edition_drafts SET scheduled=scheduled #- '{0,film,title}' WHERE day=${dayOffset(today, 3)}`,
  );
  const failure = await check();
  expect(failure.status).toBe(503);
  const result = await failure.text();
  expect(result).toContain('"missingOrInvalid":1');
  expect(result).not.toContain('"cast"');
});

it("keeps editorial names, aliases and role corrections through a provider refresh", async () => {
  const { fixtures, writeFilm, lockFilm } =
    await import("../src/server/catalog");
  const { freezeMovie } = await import("../src/server/challenges");
  const film = (await fixtures())[0],
    actor = film.cast[0],
    db = await database();
  const set = async (command: object) =>
    expect((await change(command)).status).toBe(200);
  await set({
    action: "actor",
    actor: actor.id,
    name: "Editorial Performer",
    aliases: ["Editorial Alternate"],
  });
  await set({
    action: "credit",
    actor: actor.id,
    movie: film.id,
    character: "Corrected role",
  });
  await set({
    action: "movie",
    movie: film.id,
    title: "Editorial film",
    tier: 6,
  });
  await db.transaction(async (tx) => {
    await lockFilm(tx, film.id);
    await writeFilm(tx, film, false);
  });
  const snap = await freezeMovie(db, film.id, today);
  expect(snap.film.title).toBe("Editorial film");
  expect(snap.cast.find((a) => a.id === actor.id)).toMatchObject({
    name: "Editorial Performer",
    aliases: ["Editorial Alternate"],
    character: "Corrected role",
  });
  await set({
    action: "credit",
    actor: actor.id,
    movie: film.id,
    character: null,
  });
  expect(
    (await freezeMovie(db, film.id, today)).cast.some((a) => a.id === actor.id),
  ).toBe(false);
  await set({ action: "schedule", enabled: false });
  expect(
    await runJob("catalog", async () => {
      throw new Error("Paused job executed");
    }),
  ).toBe("paused");
  await set({ action: "schedule", enabled: true });
});
