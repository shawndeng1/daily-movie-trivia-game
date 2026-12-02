import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";

// Only a disposable native schema can be shared with a separate Next.js process.
export async function startLoadServer(origin: string) {
  if (!process.env.TEST_DATABASE_URL || !process.env.DATABASE_URL)
    throw new Error(
      "Loopback HTTP measurement needs TEST_DATABASE_URL and a production build.",
    );
  const child = spawn(
    process.execPath,
    [
      "--import",
      "./tests/load-profile.mjs",
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      new URL(origin).port,
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  );
  const stopped = once(child, "exit");
  let ready = false;
  child.stdout!.on("data", (chunk: Buffer) => {
    if (chunk.toString().includes("Ready")) ready = true;
  });
  child.stderr!.resume();
  const start = performance.now();
  try {
    for (let i = 0; i < 150; i++) {
      if (child.exitCode !== null)
        throw new Error("Benchmark server failed to start.");
      if (ready && (await fetch(origin + "/api/health")).ok) {
        console.info(
          "Cold process to healthy HTTP ms",
          Math.round(performance.now() - start),
        );
        const profile = async (command: "start" | "stop") => {
          const reply = once(child, "message", {
            signal: AbortSignal.timeout(10000),
          });
          child.send("profile-" + command);
          return (await reply)[0];
        };
        return {
          profile,
          close: async () => {
            child.kill("SIGTERM");
            await stopped;
          },
        };
      }
      await setTimeout(100);
    }
    throw new Error("Benchmark server readiness timeout.");
  } catch (e) {
    child.kill("SIGTERM");
    await stopped;
    throw e;
  }
}
