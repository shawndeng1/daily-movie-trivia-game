import type { Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

export async function capture(page: Page, name: string) {
  const directory = process.env.MILESTONE_SCREENSHOTS;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(directory, name + ".jpg"),
    type: "jpeg",
    quality: 85,
    fullPage: true,
    animations: "disabled",
  });
}
