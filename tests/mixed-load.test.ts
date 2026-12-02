import { randomUUID, createHmac } from "node:crypto";
import { Client } from "pg";
import { startLoadServer } from "./load-server";
import { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { hashPassword } from "better-auth/crypto";
import { isolatedDatabase } from "./test-database";
import { database, rows } from "../src/server/db";
import { prepareCurrent } from "../src/server/challenges";
import { isoDay } from "../src/server/rules";
import { GET, POST } from "../src/app/api/game/route";
import { POST as login } from "../src/app/api/auth/[...path]/route";

isolatedDatabase();
it.runIf(process.env.MIXED_LOAD_TEST === "1")(
  "measures concurrent route handlers over 56,000 historical finishes",
  async ({ onTestFinished }) => {
    process.env.SESSION_SECRET = "isolated-mixed-workload-session-secret";
    const http = process.env.MIXED_HTTP === "1";
    process.env.AUTH_BASE_URL = http
      ? "http://127.0.0.1:3118"
      : "http://localhost:3000";
    process.env.PGAPPNAME = "cast-mixed-" + randomUUID();
    process.env.AUTH_TRUSTED_IP_HEADER = "x-test-source";
    const origin = process.env.AUTH_BASE_URL,
      day = isoDay();
    await prepareCurrent();
    const db = await database();
    await db.execute(
      sql`INSERT INTO users(id,display_name,public_alias) SELECT gen_random_uuid(),'Load viewer','Viewer '||i FROM generate_series(1,2000) i`,
    );
    await db.execute(
      sql`INSERT INTO anonymous_sessions(id,user_id) SELECT gen_random_uuid(),id FROM users`,
    );
    await db.execute(
      sql`INSERT INTO daily_challenges(day,scoring_version) SELECT ${day}::date-i,2 FROM generate_series(1,28) i`,
    );
    await db.execute(
      sql`INSERT INTO challenge_questions SELECT c.day,q.round,q.movie_id,q.snapshot FROM daily_challenges c CROSS JOIN challenge_questions q WHERE q.day=${day} AND c.day<${day}`,
    );
    await db.execute(
      sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline,total,finished_at) SELECT gen_random_uuid(),u.id,c.day,7,'results',now(),0,NULL FROM users u CROSS JOIN daily_challenges c WHERE c.day<${day}`,
    );
    await db.execute(sql`INSERT INTO player_submissions(game_id,day,round,outcome,actor_id,points)
    SELECT g.id,g.day,q.round,CASE WHEN hit THEN 'correct' ELSE 'skip' END,CASE WHEN hit THEN (q.snapshot->'cast'->0->>'id')::int END,
    CASE WHEN hit THEN (q.snapshot->'cast'->0->>'points')::int ELSE 0 END FROM game_sessions g JOIN challenge_questions q USING(day)
    CROSS JOIN LATERAL (SELECT mod(ascii(left(g.user_id::text,1))+q.round+extract(day FROM g.day)::int,3)=0 AS hit) h`);
    await db.execute(
      sql`UPDATE game_sessions g SET total=s.points,finished_at=now() FROM (SELECT game_id,sum(points)::int AS points FROM player_submissions GROUP BY game_id) s WHERE s.game_id=g.id`,
    );
    await db.execute(
      sql`INSERT INTO answer_distributions SELECT day,round,actor_id,count(*) FROM player_submissions WHERE actor_id IS NOT NULL GROUP BY 1,2,3`,
    );
    await db.execute(sql`ANALYZE`);
    const guests = await rows<{ id: string; user_id: string }>(
      db,
      sql`SELECT id,user_id FROM anonymous_sessions ORDER BY id LIMIT 1600`,
    );
    const password = "fixture-only load test passphrase",
      hash = await hashPassword(password);
    const [film] = await rows<{ name: string }>(
      db,
      sql`SELECT snapshot->'cast'->0->>'name' AS name FROM challenge_questions WHERE day=${day} AND round=1`,
    );
    if (http) onTestFinished(await startLoadServer(origin));
    const monitor = process.env.DATABASE_URL
      ? new Client({
          connectionString: process.env.DATABASE_URL,
          application_name: "lock-sampler",
        })
      : null;
    if (monitor) {
      await monitor.connect();
      onTestFinished(() => monitor.end());
    }
    let offset = 0;
    for (const concurrency of [100, 500, 1000]) {
      const cohort = guests.slice(offset, offset + concurrency);
      offset += concurrency;
      // Prepare accounts and seventh-round players outside the measured interval.
      for (const [i, g] of cohort.entries()) {
        if (i % 20 === 0) {
          await db.execute(
            sql`INSERT INTO auth_user(id,name,email,"emailVerified","createdAt","updatedAt") VALUES(${g.id},'Load',${g.id + "@example.test"},true,now(),now())`,
          );
          await db.execute(
            sql`INSERT INTO auth_account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES(${randomUUID()},${g.id},'credential',${g.id},${hash},now(),now())`,
          );
        }
        if (i % 10 === 1) {
          const game = randomUUID();
          await db.execute(
            sql`INSERT INTO game_sessions(id,user_id,day,round,phase,deadline) VALUES(${game},${g.user_id},${day},7,'play',clock_timestamp()+interval '25 seconds')`,
          );
          await db.execute(
            sql`INSERT INTO player_submissions(game_id,day,round,outcome,points) SELECT ${game},${day},i,'skip',0 FROM generate_series(1,6) i`,
          );
        }
      }
      const times: number[] = [],
        byRoute: Record<string, number[]> = {},
        failures: Record<string, number> = {};
      let peak = process.memoryUsage.rss(),
        requests = 0;
      let polling: Promise<void> | undefined,
        lockSamples = 0,
        peakLockWaiters = 0;
      const sample = setInterval(() => {
        if (monitor && !polling)
          polling = monitor
            .query(
              "SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",
              [process.env.PGAPPNAME],
            )
            .then((r) => {
              lockSamples++;
              peakLockWaiters = Math.max(peakLockWaiters, r.rows[0].n);
            })
            .finally(() => {
              polling = undefined;
            });
        peak = Math.max(peak, process.memoryUsage.rss());
      }, 50);
      const cpu = process.cpuUsage(),
        start = performance.now();
      await Promise.all(
        cohort.map(async (g, i) => {
          let cookie =
            "cast_session=" +
            g.id +
            "." +
            createHmac("sha256", process.env.SESSION_SECRET!)
              .update(g.id)
              .digest("base64url");
          async function call(path: string, body?: object) {
            const t = performance.now();
            const req = new NextRequest(origin + path, {
              method: body ? "POST" : "GET",
              headers: {
                cookie,
                origin,
                "content-type": "application/json",
                "x-test-source": g.id,
              },
              body: body ? JSON.stringify(body) : undefined,
            });
            const res = http
              ? await fetch(req)
              : path.startsWith("/api/auth")
                ? await login(req)
                : body
                  ? await POST(req)
                  : await GET(req);
            await res.json();
            requests++;
            const elapsed = performance.now() - t;
            times.push(elapsed);
            const label = path.startsWith("/api/auth")
              ? "login"
              : body && "action" in body
                ? String(body.action)
                : (new URL(req.url).searchParams.get("view") ?? "lobby");
            (byRoute[label] ??= []).push(elapsed);
            if (!res.ok) throw new Error(String(res.status));
            for (const c of res.headers.getSetCookie())
              cookie += "; " + c.split(";")[0];
          }
          const game = "/api/game?view=Daily%20challenge";
          try {
            if (i % 20 === 0) {
              await call("/api/auth/sign-in/email", {
                email: g.id + "@example.test",
                password,
              });
              await call(game);
            } else if (i % 10 === 1) {
              await call(game, { action: "skip", day, round: 7 });
              await call(game, { action: "next", day, round: 7 });
            } else if (i % 10 < 5) {
              await call(game, { action: "start", day });
              await call(game, {
                action: "answer",
                day,
                round: 1,
                answer: film.name,
              });
            } else if (i % 10 < 7)
              await call("/api/game?view=Leaderboard&period=all&page=50");
            else if (i % 10 < 9) await call("/api/game?view=Statistics");
            else await call("/api/game?view=Archive");
          } catch (e) {
            const key = (e as Error).message;
            failures[key] = (failures[key] ?? 0) + 1;
          }
        }),
      );
      clearInterval(sample);
      await polling;
      const ms = performance.now() - start,
        usage = process.cpuUsage(cpu);
      times.sort((a, b) => a - b);
      const percentile = (p: number) =>
        Math.round(times[Math.ceil(times.length * p) - 1]);
      console.info(
        "MIXED",
        JSON.stringify({
          transport: http ? "loopback-http" : "in-process",
          lockSamples,
          peakLockWaiters,
          concurrency,
          requests,
          failures,
          seconds: +(ms / 1000).toFixed(2),
          rps: Math.round((requests * 1000) / ms),
          p50: percentile(0.5),
          p95: percentile(0.95),
          p99: percentile(0.99),
          peakMiB: Math.round(peak / 1048576),
          cpuSeconds: +((usage.user + usage.system) / 1e6).toFixed(2),
        }),
      );
      console.info(
        "Route p95 ms",
        Object.fromEntries(
          Object.entries(byRoute).map(([label, samples]) => [
            label,
            Math.round(
              samples.sort((a, b) => a - b)[
                Math.ceil(samples.length * 0.95) - 1
              ],
            ),
          ]),
        ),
      );
      expect(failures).toEqual({});
    }
  },
  900000,
);
