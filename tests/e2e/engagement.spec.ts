import { capture } from "./screenshot";
import { test, expect } from "@playwright/test";
import { mailToken } from "../mailbox";
import { randomUUID } from "node:crypto";

test("register during a game, resume on another device, manage privacy and revoke access", async ({
  page,
  browser,
}) => {
  const email = randomUUID() + "@example.test",
    password = "A long test passphrase";
  await page.goto("/");
  await page.getByRole("button", { name: "Play today's challenge" }).click();
  const first = await (await page.request.get("/api/game")).json();
  await page.goto("/?account=1");
  await capture(page, "sign-in");
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByText("Check your email to verify your address, then sign in."),
  ).toBeVisible();
  await page.goto("/recover#verify=" + (await mailToken(email, "verify")));
  await page.getByRole("button", { name: "Confirm email address" }).click();
  await expect(
    page.getByText("Email verified. You can sign in now."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Return to account" }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue with email" }).click();
  await expect(
    page.getByRole("heading", { name: "Account settings" }),
  ).toBeVisible();
  await capture(page, "account");
  await page
    .getByLabel("Display name", { exact: true })
    .fill("New Screen Name");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  const second = await browser.newContext({ baseURL: "http://127.0.0.1:3100" });
  try {
    expect((await second.request.get("/api/account")).status()).toBe(401);
    expect(
      (
        await second.request.post("/api/auth/sign-in/email", {
          headers: { origin: "http://127.0.0.1:3100" },
          data: { email, password: "wrong-password" },
        })
      ).ok(),
    ).toBe(false);
    expect(
      (
        await second.request.post("/api/auth/sign-in/email", {
          headers: { origin: "http://127.0.0.1:3100" },
          data: { email, password },
        })
      ).ok(),
    ).toBe(true);
    const resumed = await (await second.request.get("/api/game")).json();
    expect(resumed.game.deadline).toBe(first.game.deadline);
    expect(resumed.game.film).toEqual(first.game.film);
    const exported = await (await second.request.get("/api/account")).json();
    expect(exported.email).toBe(email);
    expect(exported.displayName).toBe("New Screen Name");
    expect(exported.publishName).toBe(false);
    expect(exported.games).toHaveLength(1);
    expect(JSON.stringify(exported)).not.toContain(password);
    await page.getByRole("button", { name: "Sign out other devices" }).click();
    await expect(page.getByText("Other devices signed out.")).toBeVisible();
    expect((await second.request.get("/api/account")).status()).toBe(401);
    await page.getByText("Delete account", { exact: true }).click();
    await page.getByLabel("Type DELETE to confirm").fill("DELETE");
    await page
      .getByRole("button", { name: "Permanently delete account" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Your account" }),
    ).toBeVisible();
    expect((await page.request.get("/api/account")).status()).toBe(401);
    expect(
      (
        await second.request.post("/api/auth/sign-in/email", {
          headers: { origin: "http://127.0.0.1:3100" },
          data: { email, password },
        })
      ).ok(),
    ).toBe(false);
  } finally {
    await second.close();
  }
});

test("plays an archive edition on mobile and keeps official records empty", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/?view=Archive");
  await expect(
    page.getByRole("link", { name: "Play practice" }).first(),
  ).toBeVisible();
  await capture(page, "archive-320");
  await page.getByRole("link", { name: "Play practice" }).first().click();
  await page.getByRole("button", { name: "Start practice" }).click();
  await expect(page.getByLabel("Name a credited cast member")).toBeFocused();
  for (let round = 1; round <= 7; round++) {
    await expect(page.locator(".poster")).toHaveCount(0);
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await expect(page.getByText("One credited answer")).toBeVisible();
    await page
      .getByRole("button", {
        name: round === 7 ? "See my results" : "Next movie",
      })
      .click();
  }
  await expect(
    page.getByText("Practice result", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Statistics", exact: true }).click();
  await expect(
    page.getByText("Archive practice · 1 completed", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("Your record starts here.")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("keeps exports and settings scoped to the signed-in player", async ({
  browser,
}) => {
  const contexts = await Promise.all(
    [1, 2].map(() => browser.newContext({ baseURL: "http://127.0.0.1:3100" })),
  );
  try {
    const emails = contexts.map(() => randomUUID() + "@example.test");
    for (const [i, ctx] of contexts.entries()) {
      const result = await ctx.request.post("/api/auth/sign-up/email", {
        data: { email: emails[i], password: "another long passphrase" },
      });
      expect(result.ok()).toBe(true);
      expect(await result.json()).toEqual({ ok: true });
      expect(
        (
          await ctx.request.post("/api/auth/verify-email", {
            data: { token: await mailToken(emails[i], "verify") },
          })
        ).ok(),
      ).toBe(true);
      expect(
        (
          await ctx.request.post("/api/auth/sign-in/email", {
            data: { email: emails[i], password: "another long passphrase" },
          })
        ).ok(),
      ).toBe(true);
    }
    const [first, second] = contexts;
    const owner = await (await first.request.get("/api/account")).json();
    const origin = "http://127.0.0.1:3100";
    await second.request.post("/api/account", {
      headers: { origin },
      data: {
        action: "settings",
        name: "Second Viewer",
        publish: true,
        email: emails[0],
      },
    });
    const own = await (
      await second.request.get("/api/account?email=" + emails[0])
    ).json();
    expect(own).toMatchObject({
      email: emails[1],
      displayName: "Second Viewer",
      publishName: true,
    });
    expect(
      (await (await first.request.get("/api/account")).json()).displayName,
    ).toBe(owner.displayName);
    const bad = await second.request.post("/api/account", {
      headers: { origin },
      data: { action: "settings", name: "<invalid>", publish: true },
    });
    expect(bad.status()).toBe(400);
    const denied = await second.request.post("/api/account", {
      headers: { origin: "https://unrelated.example" },
      data: { action: "delete", confirmation: "DELETE" },
    });
    expect(denied.status()).toBe(403);
    expect(
      (
        await second.request.post("/api/auth/sign-out", {
          headers: { origin },
          data: {},
        })
      ).ok(),
    ).toBe(true);
    expect((await second.request.get("/api/account")).status()).toBe(401);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});

test("recovers a verified account through the private mail link and revokes an existing device", async ({
  page,
}) => {
  const email = randomUUID() + "@example.test",
    password = "an initial device passphrase",
    newPassword = "a changed device passphrase";
  const call = (path: string, data: object) =>
    page.request.post("/api/auth/" + path, {
      data,
      headers: { origin: "http://127.0.0.1:3100" },
    });
  expect((await call("sign-up/email", { email, password })).ok()).toBe(true);
  expect(
    (
      await call("verify-email", { token: await mailToken(email, "verify") })
    ).ok(),
  ).toBe(true);
  expect((await call("sign-in/email", { email, password })).ok()).toBe(true);
  expect((await page.request.get("/api/account")).ok()).toBe(true);
  expect((await call("request-password-reset", { email })).ok()).toBe(true);
  const token = await mailToken(email, "reset");
  await page.goto("/recover#reset=" + token);
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Password changed. Sign in again on each device.",
  );
  expect(page.url()).not.toContain(token);
  expect((await page.request.get("/api/account")).status()).toBe(401);
  expect((await call("reset-password", { token, newPassword })).status()).toBe(
    400,
  );
  expect(
    (await call("sign-in/email", { email, password: newPassword })).ok(),
  ).toBe(true);
});
