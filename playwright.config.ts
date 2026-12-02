import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
process.env.LOCAL_MAIL_DIR ??= mkdtempSync(
  join(tmpdir(), "cast-browser-mail-"),
);
process.env.E2E_EDITOR_EMAIL ??= randomUUID() + "@example.test";
process.env.E2E_EDITOR_PASSWORD ??= randomUUID();
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  use: {
    baseURL: "http://127.0.0.1:3100",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  webServer: {
    command:
      "npm run build && node --import tsx tests/e2e/prepare.ts && npm run start -- --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100/api/game",
    reuseExistingServer: false,
    timeout: 180000,
    env: {
      LOCAL_DB_DIR: mkdtempSync(join(tmpdir(), "cast-call-browser-")),
      LOCAL_MAIL_DIR: process.env.LOCAL_MAIL_DIR,
      NEXT_DIST_DIR: ".next-e2e",
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
      SESSION_SECRET: "isolated-browser-test-session-key-0001",
    },
  },
});
