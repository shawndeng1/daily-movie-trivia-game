import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { database, rows } from "./db";

async function secret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32)
    return process.env.SESSION_SECRET;
  if (
    process.env.VERCEL ||
    process.env.DATABASE_URL ||
    process.env.NODE_ENV === "production"
  )
    throw new Error("SESSION_SECRET requires 32 or more characters.");
  await mkdir(".data", { recursive: true });
  try {
    await writeFile(".data/session-secret", randomBytes(48).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  return readFile(".data/session-secret", "utf8");
}
export async function identity(cookie?: string) {
  const key = await secret();
  const sign = (id: string) =>
    createHmac("sha256", key).update(id).digest("base64url");
  const db = await database();
  if (cookie && /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/.test(cookie)) {
    const [id, signature] = cookie.split(".");
    if (timingSafeEqual(Buffer.from(signature), Buffer.from(sign(id)))) {
      const [known] = await rows<{ id: string; name: string }>(
        db,
        sql`SELECT u.id,u.display_name AS name FROM anonymous_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=${id}`,
      );
      if (known) return { ...known, sessionId: id, cookie };
    }
  }
  const id = randomUUID(),
    sessionId = randomUUID();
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
  const name =
    words[parseInt(id[0], 16) % 8] +
    " " +
    roles[parseInt(id[1], 16) % 8] +
    " " +
    id.slice(-3).toUpperCase();
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`INSERT INTO users(id,display_name) VALUES(${id},${name})`,
    );
    await tx.execute(
      sql`INSERT INTO anonymous_sessions(id,user_id) VALUES(${sessionId},${id})`,
    );
  });
  return { id, name, sessionId, cookie: sessionId + "." + sign(sessionId) };
}
