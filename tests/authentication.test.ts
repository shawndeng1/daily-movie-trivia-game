import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mailToken } from "./mailbox";
import { generateKeyPairSync, sign } from "node:crypto";
import { beforeAll, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { authentication } from "../src/server/auth";
import { GET, POST } from "../src/app/api/auth/[...path]/route";
import { accountSession } from "../src/server/players";
import { database, migrate, rows } from "../src/server/db";
import { isolatedDatabase } from "./test-database";

isolatedDatabase();
const origin = "http://localhost:3000";
function request(path: string, data?: object, cookie = "") {
  return new Request(origin + "/api/auth/" + path, {
    method: data ? "POST" : "GET",
    headers: { origin, "content-type": "application/json", cookie },
    body: data ? JSON.stringify(data) : undefined,
  });
}
const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
beforeAll(async () => {
  process.env.SESSION_SECRET = "authentication-test-only-strong-session-secret";
  process.env.LOCAL_MAIL_DIR = mkdtempSync(join(tmpdir(), "cast-auth-mail-"));
  process.env.GOOGLE_CLIENT_ID = "test-client";
  process.env.GOOGLE_CLIENT_SECRET = "test-provider-secret";
  process.env.AUTH_BASE_URL = origin;
  await migrate();
});
it("registers with a password hash, signs in, expires sessions and revokes logout", async () => {
  const auth = await authentication(request("sign-up/email"));
  const data = {
    email: "private@example.test",
    password: "a long unique passphrase",
    name: "Private",
  };
  const registered = await auth.handler(request("sign-up/email", data));
  expect(registered.status).toBe(200);
  expect(registered.headers.get("set-cookie")).toBeNull();
  expect((await POST(request("sign-in/email", data))).ok).toBe(false);
  expect(
    (
      await POST(
        request("verify-email", {
          token: await mailToken(data.email, "verify"),
        }),
      )
    ).ok,
  ).toBe(true);
  const initialLogin = await POST(request("sign-in/email", data));
  expect(initialLogin.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  const db = await database();
  const [credential] = await rows<{ password: string }>(
    db,
    sql`SELECT password FROM auth_account WHERE "providerId"='credential'`,
  );
  expect(credential.password).toBeTruthy();
  expect(credential.password).not.toBe(data.password);
  const cookie = cookies(initialLogin);
  const signed = await accountSession(
    request("get-session", undefined, cookie),
  );
  expect(signed?.user.email).toBe(data.email);
  await db.execute(
    sql`UPDATE auth_session SET "expiresAt"=now()-interval '1 second' WHERE id=${signed!.session.id}`,
  );
  expect(
    await accountSession(request("get-session", undefined, cookie)),
  ).toBeNull();
  const login = await auth.handler(request("sign-in/email", data));
  expect(login.status).toBe(200);
  const current = cookies(login);
  expect((await auth.handler(request("sign-out", {}, current))).ok).toBe(true);
  expect(
    await accountSession(request("get-session", undefined, current)),
  ).toBeNull();
});
it("completes Google code exchange with a mocked provider and keeps an existing password identity separate", async () => {
  const collisionEmail = "collision@example.test";
  const existing = await POST(
    request("sign-up/email", {
      email: collisionEmail,
      password: "a separate test passphrase",
    }),
  );
  expect(existing.ok).toBe(true);
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let email = "google-player@example.test",
    subject = "google-user-1";
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://oauth2.googleapis.com/token");
      expect(String(init?.body)).toContain("code_verifier=");
      const header = Buffer.from(
        JSON.stringify({ alg: "RS256", typ: "JWT" }),
      ).toString("base64url");
      const payload = Buffer.from(
        JSON.stringify({
          iss: "https://accounts.google.com",
          aud: "test-client",
          sub: subject,
          email,
          email_verified: true,
          iat: Math.floor(Date.now() / 1000),
          exp: Math.floor(Date.now() / 1000) + 300,
        }),
      ).toString("base64url");
      const token = header + "." + payload;
      return Response.json({
        token_type: "Bearer",
        access_token: "mock-access",
        expires_in: 300,
        id_token:
          token +
          "." +
          sign("RSA-SHA256", Buffer.from(token), privateKey).toString(
            "base64url",
          ),
      });
    },
  );
  async function callback() {
    const start = await POST(request("sign-in/social", {}));
    expect(start.status).toBe(200);
    const url = new URL((await start.json()).url);
    expect(url.hostname).toBe("accounts.google.com");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    return GET(
      request(
        "callback/google?" +
          new URLSearchParams({
            code: "mock-code",
            state: url.searchParams.get("state")!,
          }),
        undefined,
        cookies(start),
      ),
    );
  }
  try {
    const result = await callback();
    expect(result.headers.get("location")).toBe(origin + "/?account=1");
    expect(
      (await accountSession(request("get-session", undefined, cookies(result))))
        ?.user.email,
    ).toBe(email);
    const db = await database();
    expect(
      await rows(
        db,
        sql`SELECT "accessToken","idToken","refreshToken" FROM auth_account WHERE "providerId"='google'`,
      ),
    ).toEqual([{ accessToken: null, idToken: null, refreshToken: null }]);
    email = collisionEmail;
    subject = "second-google-user";
    const collision = await callback();
    expect(collision.headers.get("location")).toContain("signin=failed");
    expect(
      await accountSession(
        request("get-session", undefined, cookies(collision)),
      ),
    ).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("uses generic recovery responses, hashed expiring tokens and a single transactional reset across devices", async () => {
  const email = "recovery@example.test",
    password = "unique recovery passphrase";
  const call = (path: string, body: object) => POST(request(path, body));
  const signup = await call("sign-up/email", { email, password });
  const duplicate = await call("sign-up/email", { email, password });
  expect([
    duplicate.status,
    await duplicate.json(),
    duplicate.headers.get("set-cookie"),
  ]).toEqual([signup.status, await signup.json(), null]);
  for (const path of ["send-verification-email", "request-password-reset"]) {
    const known = await call(path, { email }),
      missing = await call(path, { email: "absent@example.test" });
    expect([known.status, await known.json()]).toEqual([
      missing.status,
      await missing.json(),
    ]);
  }
  expect(
    (await call("verify-email", { token: await mailToken(email, "verify") }))
      .ok,
  ).toBe(true);
  const first = cookies(await call("sign-in/email", { email, password })),
    second = cookies(await call("sign-in/email", { email, password }));
  expect(
    await accountSession(request("get-session", undefined, second)),
  ).toBeTruthy();
  const token = await mailToken(email, "reset"),
    db = await database();
  const stored = await rows<{ identifier: string; ttl: number }>(
    db,
    sql`SELECT identifier,extract(epoch FROM ("expiresAt"-"createdAt"))::int AS ttl FROM auth_verification WHERE value=(SELECT id FROM auth_user WHERE email=${email})`,
  );
  expect(stored).toHaveLength(1);
  expect(stored[0].identifier).not.toContain(token);
  expect(stored[0].ttl).toBeLessThanOrEqual(901);
  const data = { token, newPassword: "replacement test passphrase" };
  const results = await Promise.all([
    call("reset-password", data),
    call("reset-password", data),
  ]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  for (const cookie of [first, second])
    expect(
      await accountSession(request("get-session", undefined, cookie)),
    ).toBeNull();
  expect((await call("sign-in/email", { email, password })).ok).toBe(false);
  expect(
    (await call("sign-in/email", { email, password: data.newPassword })).ok,
  ).toBe(true);
  await call("request-password-reset", { email });
  expect(await mailToken(email, "reset")).not.toBe(token);
  await db.execute(
    sql`UPDATE auth_verification SET "expiresAt"=now()-interval '1 second'`,
  );
  expect(
    (
      await call("reset-password", {
        ...data,
        token: await mailToken(email, "reset"),
      })
    ).ok,
  ).toBe(false);
});
it("throttles resend and recovery across both endpoints including unknown addresses", async () => {
  const email = "limited@example.test";
  for (let i = 0; i < 12; i++)
    expect(
      (
        await POST(
          request(
            i % 2 ? "request-password-reset" : "send-verification-email",
            { email },
          ),
        )
      ).ok,
    ).toBe(true);
  expect(
    (await POST(request("request-password-reset", { email }))).status,
  ).toBe(429);
});
