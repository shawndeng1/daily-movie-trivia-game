import { test, expect } from "@playwright/test";
import { fixtures } from "../../src/server/catalog";
import { freezeScores } from "../../src/server/rules";
import { capture } from "./screenshot";

for (const [width, height] of [
  [320, 640],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 900],
]) {
  test(`reads and plays the daily edition at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const requests: string[] = [];
    page.on("request", (r) => {
      if (/\/posters\/|image\.tmdb\.org/.test(r.url())) requests.push(r.url());
    });
    await page.route("https://image.tmdb.org/**", (r) => r.abort());
    const fits = async () =>
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    await page.goto("/");
    const play = page.getByRole("button", { name: "Play today's challenge" });
    await expect(play).toBeEnabled();
    await expect(page.locator(".rarity-guide li")).toHaveCount(6);
    const contrasts = await page
      .locator(".rarity-guide strong")
      .evaluateAll((elements) => {
        const luminance = (rgb: string) => {
          const values = rgb
            .match(/[\d.]+/g)!
            .slice(0, 3)
            .map((value) => {
              const s = Number(value) / 255;
              return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
          return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
        };
        const bg = luminance(getComputedStyle(document.body).backgroundColor);
        return elements.map(
          (el) => (bg + 0.05) / (luminance(getComputedStyle(el).color) + 0.05),
        );
      });
    expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5);
    await fits();
    await capture(page, "lobby-" + width);
    await play.focus();
    await page.keyboard.press("Enter");
    const input = page.getByLabel("Name a credited cast member");
    await expect(input).toBeFocused();
    await expect(page.locator(".poster")).toHaveCount(0);
    expect(requests).toEqual([]);
    await fits();
    await capture(page, "round-" + width);
    // Select a performer from the test fixture only after observing the public prompt.
    const title = await page.locator("#movie-title").innerText();
    const cast = (await fixtures()).find((f) => f.title === title)!.cast;
    const pick = freezeScores(cast, {}).find((a) => a.points === 100)!;
    await input.fill(pick.name);
    await input.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Correct answer" }),
    ).toBeFocused();
    await expect(page.locator(".award")).toHaveText(/100 pointsDeep Cut/);
    await expect(page.locator(".award")).toHaveCSS("animation-name", "none");
    await expect(page.locator(".poster img")).toBeVisible();
    await page
      .locator(".poster img")
      .evaluate((el) => (el as HTMLImageElement).decode());
    await fits();
    await capture(page, "reveal-" + width);
  });
}
