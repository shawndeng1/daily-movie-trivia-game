import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { after } from "next/server";

type Message = { to: string; subject: string; text: string };

export async function deliver(message: Message, origin: string) {
  const provider = process.env.MAIL_PROVIDER ?? "local";
  if (
    provider === "local" &&
    ["localhost", "127.0.0.1"].includes(new URL(origin).hostname) &&
    !process.env.VERCEL
  ) {
    const dir = process.env.LOCAL_MAIL_DIR || ".data/mail";
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(
      path.join(dir, randomUUID() + ".json"),
      JSON.stringify(message),
      { mode: 0o600, flag: "wx" },
    );
    return;
  }
  if (
    provider !== "resend" ||
    !process.env.MAIL_API_KEY ||
    !process.env.MAIL_FROM
  )
    throw new Error("Mail configuration missing");
  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: "Bearer " + process.env.MAIL_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: process.env.MAIL_FROM, ...message }),
  });
  if (!result.ok) throw new Error("Mail delivery failed");
}

export async function accountMail(to: string, subject: string, url: string) {
  const send = async () => {
    try {
      await deliver(
        {
          to,
          subject,
          text:
            subject +
            "\n\n" +
            url +
            "\n\nIf you did not request this, ignore this message.",
        },
        new URL(url).origin,
      );
    } catch {
      console.error(JSON.stringify({ event: "mail_delivery_failed" }));
    }
  };
  // Serverless runtimes keep the task alive after the public generic response.
  if (process.env.MAIL_PROVIDER === "resend") after(send);
  else await send();
}
