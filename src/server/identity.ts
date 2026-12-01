import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, writeFile, link, unlink } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { database, rows } from "./db";

async function readKey(file: string) {
  const key = await readFile(file, "utf8");
  if (key.length < 32)
    throw new Error(
      "The local session signing key is incomplete. Configure SESSION_SECRET to restore play.",
    );
  return key;
}
export async function sessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32)
    return process.env.SESSION_SECRET;
  if (
    process.env.VERCEL ||
    process.env.DATABASE_URL ||
    process.env.NODE_ENV === "production"
  )
    throw new Error("SESSION_SECRET requires 32 or more characters.");
  await mkdir(".data", { recursive: true });
  const file = ".data/session-secret";
  try {
    return await readKey(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  // Publish only a fully written secret, including when two workers start together.
  const temp = file + "." + randomUUID();
  await writeFile(temp, randomBytes(48).toString("hex"), {
    mode: 0o600,
    flag: "wx",
  });
  try {
    await link(temp, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  } finally {
    await unlink(temp);
  }
  return readKey(file);
}
let signingKey: Promise<string> | undefined;
export async function identity(cookie?: string, create = true) {
  const key = await (signingKey ??= sessionSecret().catch((error) => {
    signingKey = undefined;
    throw error;
  }));
  const sign = (id: string) =>
    createHmac("sha256", key).update(id).digest("base64url");
  const db = await database();
  if (cookie && /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/.test(cookie)) {
    const [id, signature] = cookie.split(".");
    if (timingSafeEqual(Buffer.from(signature), Buffer.from(sign(id)))) {
      const [known] = await rows<{ id: string; name: string; renew: boolean }>(
        db,
        sql`SELECT u.id,u.display_name AS name,s.expires_at<now()+interval '335 days' AS renew FROM anonymous_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=${id} AND s.expires_at>clock_timestamp()`,
      );
      if (known) {
        if (known.renew)
          await db.execute(sql`UPDATE anonymous_sessions SET expires_at=now()+interval '365 days'
          WHERE id=${id} AND expires_at<now()+interval '335 days'`);
        return {
          id: known.id,
          name: known.name,
          sessionId: id,
          cookie,
          setCookie: known.renew,
        };
      }
    }
  }
  if (!create) return null;
  const id = randomUUID(),
    sessionId = randomUUID();
  const name = playerAlias(id);
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`INSERT INTO users(id,display_name,public_alias) VALUES(${id},${name},${name})`,
    );
    await tx.execute(
      sql`INSERT INTO anonymous_sessions(id,user_id) VALUES(${sessionId},${id})`,
    );
  });
  return {
    id,
    name,
    sessionId,
    setCookie: true,
    cookie: sessionId + "." + sign(sessionId),
  };
}

export function playerAlias(id: string) {
  const words = [
    "Velvet",
    "Silver",
    "Golden",
    "Midnight",
    "Silent",
    "Neon",
    "Amber",
    "Indigo",
  ];
  const roles = [
    "Director",
    "Cinephile",
    "Projectionist",
    "Extra",
    "Editor",
    "Critic",
    "Grip",
    "Gaffer",
  ];
  return (
    words[parseInt(id[0], 16) % 8] +
    " " +
    roles[parseInt(id[1], 16) % 8] +
    " " +
    id.slice(-3).toUpperCase()
  );
}
