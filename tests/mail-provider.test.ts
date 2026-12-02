import { afterEach, expect, it, vi } from "vitest";
import { deliver } from "../src/server/mail";
import { validateDeployment } from "../src/server/config";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("sends through the configured authenticated HTTPS transport and rejects delivery failures", async () => {
  vi.stubEnv("MAIL_PROVIDER", "resend");
  vi.stubEnv("MAIL_FROM", "Cast Call <sender@example.test>");
  vi.stubEnv("MAIL_API_KEY", "fake-provider-key");
  const message = {
    to: "player@example.test",
    subject: "Verify",
    text: "Fixture content",
  };
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", send);
  await deliver(message, "https://beta.example.test");
  expect(send).toHaveBeenCalledWith(
    "https://api.resend.com/emails",
    expect.objectContaining({
      method: "POST",
      redirect: "error",
      headers: expect.objectContaining({
        Authorization: "Bearer fake-provider-key",
      }),
      body: JSON.stringify({ from: process.env.MAIL_FROM, ...message }),
    }),
  );
  await expect(deliver(message, "https://beta.example.test")).rejects.toThrow(
    "Mail delivery failed",
  );
  vi.stubEnv("MAIL_PROVIDER", "local");
  await expect(deliver(message, "https://beta.example.test")).rejects.toThrow();
});
it("rejects incomplete deployment configuration before release", () => {
  const config = {
    AUTH_BASE_URL: "https://beta.example.test",
    DATABASE_URL: "postgresql://fixture/db",
    SESSION_SECRET: "s".repeat(32),
    CRON_SECRET: "c".repeat(32),
    MAIL_PROVIDER: "resend",
    MAIL_FROM: "sender@example.test",
    MAIL_API_KEY: "fake",
    NEXT_PUBLIC_CONTACT_EMAIL: "owner@example.test",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
  };
  for (const [key, value] of Object.entries(config)) vi.stubEnv(key, value);
  expect(() => validateDeployment()).not.toThrow();
  vi.stubEnv("DATABASE_POOL_MAX", "0");
  expect(() => validateDeployment()).toThrow("DATABASE_POOL_MAX");
  vi.stubEnv("AUTH_BASE_URL", "http://beta.example.test");
  expect(() => validateDeployment()).toThrow("HTTPS");
});
