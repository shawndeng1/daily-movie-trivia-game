import { readFile, readdir, mkdir } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as embedded } from "drizzle-orm/pglite";
import { drizzle as network } from "drizzle-orm/node-postgres";
import { sql, type SQL } from "drizzle-orm";
import { Pool } from "pg";

type Store = ReturnType<typeof embedded> | ReturnType<typeof network>;
export interface Executor {
  execute(query: SQL): Promise<{ rows: unknown[] }>;
}
const runtime = globalThis as typeof globalThis & {
  castCallDb?: Promise<Store>;
};

async function connect(): Promise<Store> {
  if (process.env.DATABASE_URL)
    return network(
      new Pool({ connectionString: process.env.DATABASE_URL, max: 4 }),
    );
  if (
    process.env.VERCEL ||
    (process.env.NODE_ENV === "production" && !process.env.LOCAL_DB_DIR)
  )
    throw new Error("Configure DATABASE_URL for a hosted deployment.");
  const dir = process.env.LOCAL_DB_DIR || path.resolve(".data/postgres");
  if (dir !== "memory://") await mkdir(dir, { recursive: true });
  return embedded(new PGlite(dir));
}
export function database() {
  return (runtime.castCallDb ??= connect().catch((error) => {
    delete runtime.castCallDb;
    throw error;
  }));
}
export async function rows<T>(db: Executor, statement: SQL): Promise<T[]> {
  return (await db.execute(statement)).rows as T[];
}
export async function migrate() {
  const db = await database();
  const dir = path.resolve("migrations");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(410835)`);
    await tx.execute(
      sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`,
    );
    for (const file of files) {
      if (
        (
          await rows(
            tx,
            sql`SELECT name FROM schema_migrations WHERE name=${file}`,
          )
        ).length
      )
        continue;
      const statements = (await readFile(path.join(dir, file), "utf8"))
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const statement of statements) await tx.execute(sql.raw(statement));
      await tx.execute(
        sql`INSERT INTO schema_migrations(name) VALUES (${file})`,
      );
    }
  });
}
