import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { beforeAll, afterAll } from "vitest";

// Every suite gets a fresh schema, including repeat runs against a shared test server.
export function isolatedDatabase() {
  const schema = "test_" + randomUUID().replaceAll("-", "");
  let admin: Client | undefined;
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    process.env.LOCAL_DB_DIR = "memory://";
    process.env.DATABASE_URL = "";
    if (!url) return;
    admin = new Client({ connectionString: url });
    await admin.connect();
    await admin.query("CREATE SCHEMA " + schema);
    const isolated = new URL(url);
    isolated.searchParams.set("options", "-c search_path=" + schema);
    process.env.DATABASE_URL = isolated.toString();
  });
  afterAll(async () => {
    if (admin) {
      await admin.query("DROP SCHEMA " + schema + " CASCADE");
      await admin.end();
    }
  });
}
