import { capture } from "./screenshot";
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
  // Lose the response after the server commits. Reconciliation must reveal
  // that exact answer and the next round must still be playable.
  await page.route(
    "**/api/game?**",
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Submit answer" }).click();
  await expect(page.getByText("Correct answer", { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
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
  await capture(page, "results");
  await page.evaluate(() =>
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    }),
  );
  await page.getByRole("button", { name: "Share results" }).click();
  await expect(page.getByRole("status")).toHaveText("Copied to clipboard");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("/700 · 1/7");
  expect(text).not.toContain(title);
  await page.getByRole("button", { name: "Statistics", exact: true }).click();
  await expect(page.getByText("Personal best")).toBeVisible();
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await capture(page, "statistics");
  await page.getByRole("button", { name: "Leaderboard", exact: true }).click();
  await expect(page.getByText("(you)", { exact: false })).toBeVisible();
  await capture(page, "leaderboard");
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
  await expect(page.getByRole("dialog", { name: "Game rules" })).toBeVisible();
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

test("plays at 320px with poster fallback, keyboard focus and manual sharing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/posters/*", (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Play today's challenge" }).click();
  const input = page.getByRole("textbox", {
    name: "Name a credited cast member",
  });
  await expect(input).toBeFocused();
  const title = await page.locator("#movie-title").innerText();
  await expect(input).toHaveAccessibleDescription(
    new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
  await expect(page.locator(".poster")).toHaveCount(0);
  // The browser's wall clock can change while the server-owned timer is running.
  await page.evaluate(() => {
    const original = Date.now.bind(Date);
    Date.now = () => original() + 3600000;
  });
  await input.fill("Not A Performer");
  await input.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Incorrect answer" }),
  ).toBeFocused();
  await expect(page.locator(".poster-fallback")).toBeVisible();
  await capture(page, "incorrect-320");
  for (let round = 2; round <= 7; round++) {
    await page.getByRole("button", { name: "Next movie" }).click();
    await expect(input).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByRole("button", { name: "Skip", exact: true }).click();
  }
  await page.getByRole("button", { name: "See my results" }).click();
  await expect(
    page.getByRole("heading", { name: "That’s a wrap." }),
  ).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
  });
  await page.getByRole("button", { name: "Share results" }).click();
  const shared = page.getByRole("textbox", { name: "Spoiler-free results" });
  await expect(shared).toBeVisible();
  expect(await shared.inputValue()).toContain("0/700 · 0/7");
  expect(await shared.inputValue()).not.toContain(title);
});
test("requires a valid cookie and bounded JSON commands, and discloses only the active film", async ({
  request,
}) => {
  const initial = await request.get("/api/game");
  const { day } = await initial.json();
  const start = { action: "start", day };
  const invalid = await request.post("/api/game", {
    headers: { cookie: "cast_session=invalid" },
    data: start,
  });
  expect(invalid.status()).toBe(401);
  expect(invalid.headers()["set-cookie"]).toBeUndefined();
  expect((await request.post("/api/game", { data: "text" })).status()).toBe(
    415,
  );
  expect(
    (
      await request.post("/api/game", {
        data: { action: "answer", answer: "x".repeat(1300) },
      })
    ).status(),
  ).toBe(413);
  const response = await request.post("/api/game", { data: start });
  expect(response.headers()["cache-control"]).toContain("no-store");
  const current = await response.json();
  expect(Object.keys(current.game).sort()).toEqual(
    [
      "day",
      "round",
      "phase",
      "deadline",
      "total",
      "film",
      "scoringVersion",
    ].sort(),
  );
  expect(Object.keys(current.game.film).sort()).toEqual(
    ["title", "year"].sort(),
  );
  expect((await request.get("/api/jobs/daily")).status()).toBe(401);
});

test("an expired round resolves while the player is away and can be advanced", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play today's challenge" }).click();
  await expect(page.getByLabel("Name a credited cast member")).toBeVisible();
  await page.goto("about:blank");
  // Exercise the real server deadline with no mounted client timer.
  await new Promise((r) => setTimeout(r, 25500));
  await page.goto("/");
  await page.getByRole("button", { name: "Resume challenge" }).click();
  await expect(page.getByRole("heading", { name: "Time’s up" })).toBeVisible();
  await page.getByRole("button", { name: "Next movie" }).click();
  await expect(page.getByLabel("Name a credited cast member")).toBeFocused();
});
