import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

export async function mailToken(email: string, mode: "verify" | "reset") {
  const dir = process.env.LOCAL_MAIL_DIR!;
  const files = await Promise.all(
    (await readdir(dir)).map(async (file) => ({
      file,
      time: (await stat(join(dir, file))).mtimeMs,
    })),
  );
  for (const { file } of files.sort((a, b) => b.time - a.time)) {
    const message = JSON.parse(await readFile(join(dir, file), "utf8"));
    if (message.to !== email) continue;
    const url = new URL(message.text.split("\n\n")[1]);
    const token = new URLSearchParams(url.hash.slice(1)).get(mode);
    if (token) return token;
  }
  throw new Error("Expected local mail was not found.");
}
