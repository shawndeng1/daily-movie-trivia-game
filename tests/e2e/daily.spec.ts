import { expect, test } from "@playwright/test";
import { fixtures } from "../../src/server/catalog";
test("play seven films, resume a round, share spoiler-free results and browse records", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("button", { name: "Play today's challenge" }).click();
  const title = await page.locator(".round-info h1").innerText();
  const movie = (await fixtures()).find((f) => f.title === title)!;
  await page.reload();
  await page.getByRole("button", { name: "Resume challenge" }).click();
  await expect(page.locator(".round-info h1")).toHaveText(title);
  await page.getByLabel("Name a credited cast member").fill(movie.cast[0].name);
  await page.getByRole("button", { name: "Submit answer" }).click();
  await expect(page.getByText("Correct answer", { exact: true })).toBeVisible();
  for (let round = 2; round <= 7; round++) {
    await page.getByRole("button", { name: "Next movie" }).click();
    if (round === 2) {
      await page
        .getByLabel("Name a credited cast member")
        .fill("Unrelated Fictional Person");
      await page.getByRole("button", { name: "Submit answer" }).click();
      await expect(
        page.getByText("Incorrect answer", { exact: true }),
      ).toBeVisible();
    } else
      await page.getByRole("button", { name: "Skip", exact: true }).click();
  }
  await page.getByRole("button", { name: "See my results" }).click();
  await expect(
    page.getByRole("heading", { name: "That’s a wrap." }),
  ).toBeVisible();
  await expect(page.locator(".results-list details")).toHaveCount(7);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    }),
  );
  await page.getByRole("button", { name: "Share results" }).click();
  await expect(page.getByRole("status")).toHaveText("Copied to clipboard");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("1/7 correct");
  expect(text).not.toContain(title);
  await page.getByRole("button", { name: "Statistics", exact: true }).click();
  await expect(page.getByText("Personal best")).toBeVisible();
  await page.getByRole("button", { name: "Leaderboard", exact: true }).click();
  await expect(page.getByText("(you)", { exact: false })).toBeVisible();
  await page
    .getByRole("button", { name: "Daily challenge", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "View results" }),
  ).toBeVisible();
});
test("mobile lobby fits and displays working rules and archive", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Play today's challenge" }),
  ).toBeEnabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Game rules" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Challenge archive" }),
  ).toBeVisible();
});

test("rejects a mismatched browser origin", async ({ request }) => {
  const home = await request.get("/api/game");
  const { day } = await home.json();
  const denied = await request.post("/api/game", {
    headers: { origin: "https://unrelated.example" },
    data: { action: "start", day },
  });
  expect(denied.status()).toBe(403);
  expect((await (await request.get("/api/game")).json()).game).toBeNull();
});
