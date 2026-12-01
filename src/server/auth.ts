import { randomUUID, createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { sql } from "drizzle-orm";
import * as schema from "./auth-schema";
import { database, rows } from "./db";
import { sessionSecret } from "./identity";
import { GameError } from "./game";

export const googleEnabled = () =>
  Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export function authOrigin(request: Request) {
  if (process.env.AUTH_BASE_URL) {
    const url = new URL(process.env.AUTH_BASE_URL);
    if (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    )
      return url.origin;
    throw new GameError("Accounts require HTTPS on a public host.", 503);
  }
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return "http://" + host;
  throw new GameError(
    "Set AUTH_BASE_URL to enable accounts on this host.",
    503,
  );
}
async function buildAuth(baseURL: string) {
  return betterAuth({
    onAPIError: { errorURL: baseURL + "/?account=1&signin=failed" },
    logger: { level: "warn" },
    appName: "Cast Call",
    baseURL,
    secret: await sessionSecret(),
    database: drizzleAdapter(await database(), {
      provider: "pg",
      schema,
      transaction: true,
    }),
    advanced: {
      database: { generateId: () => randomUUID() },
      useSecureCookies: baseURL.startsWith("https:"),
      ipAddress: { disableIpTracking: true },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 7 * 86400,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    account: {
      accountLinking: { enabled: false, disableImplicitLinking: true },
      updateAccountOnSignIn: false,
    },
    databaseHooks: {
      session: {
        create: {
          before: async (s) => ({
            data: { ...s, userAgent: "", ipAddress: "" },
          }),
        },
      },
      user: {
        create: {
          before: async (u) => ({
            data: { ...u, name: "Cast Call player", image: null },
          }),
        },
      },
      account: {
        create: {
          before: async (a) => ({
            data: {
              ...a,
              accessToken: null,
              refreshToken: null,
              idToken: null,
            },
          }),
        },
      },
    },
    socialProviders: googleEnabled()
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
            disableDefaultScope: true,
            scope: ["openid", "email"],
          },
        }
      : {},
    // The route applies atomic, shared budgets before credential processing.
    rateLimit: { enabled: false },
  });
}
let cached:
  { origin: string; instance: ReturnType<typeof buildAuth> } | undefined;
export function authentication(request: Request) {
  const origin = authOrigin(request);
  if (cached?.origin !== origin)
    cached = { origin, instance: buildAuth(origin) };
  return cached.instance;
}
export async function throttleAuth(request: Request, email?: string) {
  const db = await database();
  const key = await sessionSecret();
  const proxyHeader = process.env.AUTH_TRUSTED_IP_HEADER;
  const source = proxyHeader && request.headers.get(proxyHeader)?.trim();
  const budgets: [string, number][] = [
    ["source/" + (source || "shared"), source ? 30 : 120],
  ];
  if (email) budgets.push(["email/" + email.trim().toLowerCase(), 12]);
  for (const [subject, max] of budgets) {
    const digest = createHmac("sha256", key).update(subject).digest("hex");
    const [entry] = await rows<{ attempts: number }>(
      db,
      sql`INSERT INTO auth_throttle VALUES(${digest},clock_timestamp(),1)
      ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN auth_throttle.window_start<now()-interval '1 minute' THEN 1 ELSE auth_throttle.attempts+1 END,
      window_start=CASE WHEN auth_throttle.window_start<now()-interval '1 minute' THEN now() ELSE auth_throttle.window_start END RETURNING attempts`,
    );
    if (entry.attempts > max)
      throw new GameError("Too many attempts. Try again in a minute.", 429);
  }
  await db.execute(
    sql`DELETE FROM auth_throttle WHERE window_start<now()-interval '10 minutes'`,
  );
}
