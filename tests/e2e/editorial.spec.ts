import { capture } from "./screenshot";
import { test, expect } from "@playwright/test";
test("a verified operator previews and approves a future edition through the editorial desk", async ({
  page,
}) => {
  const sign = await page.request.post("/api/auth/sign-in/email", {
    data: {
      email: process.env.E2E_EDITOR_EMAIL,
      password: process.env.E2E_EDITOR_PASSWORD,
    },
  });
  expect(sign.ok()).toBe(true);
  await page.goto("/admin");
  const day = new Date(Date.now() + 75 * 86400000).toISOString().slice(0, 10);
  await page.getByLabel("Edition date").fill(day);
  await page.getByRole("button", { name: "Load edition and catalog" }).click();
  await expect(
    page.getByRole("heading", { name: day + " preview" }),
  ).toBeVisible();
  await page
    .getByLabel("Reason for audit log")
    .fill("Browser publication rehearsal");
  await page
    .getByRole("button", { name: "Create edition", exact: true })
    .click();
  await expect(page.getByText("Revision 1 · Scoring version 3")).toBeVisible();
  await capture(page, "editorial");
  await page
    .getByRole("combobox", { name: "Action", exact: true })
    .selectOption("publish");
  await page
    .getByLabel("Reason for audit log")
    .fill("Approved the displayed revision");
  await page
    .getByRole("button", { name: "Approve and publish preview" })
    .click();
  await expect(
    page.getByText("No editable draft for this date."),
  ).toBeVisible();
  const publicState = await (
    await page.request.get("/api/game?practice=" + day)
  ).json();
  expect(publicState).toMatchObject({ error: "Choose a past challenge." });
});

test("public launch pages, health and privacy boundaries work on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  const home = await page.goto("/");
  expect(home?.headers()["x-content-type-options"]).toBe("nosniff");
  expect(home?.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    /camera\.webp$/,
  );
  for (const [path, heading] of [
    ["/privacy", "Privacy"],
    ["/terms", "Beta terms of use"],
    ["/contact", "Contact and answer reviews"],
  ]) {
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  const health = await page.request.get("/api/health");
  expect(await health.json()).toEqual({ ready: true });
  expect(health.headers()["x-request-id"]).toBeTruthy();
  expect((await page.request.get("/api/health?scope=jobs")).status()).toBe(401);
  expect((await page.request.get("/api/jobs/daily")).status()).toBe(401);
  expect((await page.request.get("/api/admin")).status()).toBe(401);
  expect((await page.goto("/missing-page"))?.status()).toBe(404);
});

test("private staging emits crawler exclusions", async ({ request }) => {
  test.skip(
    process.env.PRIVATE_STAGING !== "1",
    "Staging build and runtime only",
  );
  for (const path of ["/", "/api/health", "/art/camera.webp"]) {
    expect((await request.get(path)).headers()["x-robots-tag"]).toContain(
      "noindex",
    );
  }
  expect(await (await request.get("/robots.txt")).text()).toContain(
    "Disallow: /",
  );
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain(
    "<loc>",
  );
});
