import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { after } from "next/server";

type Message = { to: string; subject: string; text: string; html?: string };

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

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export async function accountMail(to: string, subject: string, url: string) {
  const isReset = subject.startsWith("Reset");
  const send = async () => {
    try {
      await deliver(
        {
          to,
          subject,
          html: `<!doctype html>
<html lang="en">
<head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="font:16px/1.5 Arial,sans-serif;color:#27221e;padding:20px;max-width:520px;margin:auto">
  <p>Cast Call · Daily movie trivia</p>
  <h1 style="font-size:24px">${escapeHtml(subject)}</h1>
  <p><a style="display:inline-block;padding:12px 18px;background:#762d21;color:white" href="${escapeHtml(url)}">${isReset ? "Reset password" : "Verify email"}</a></p>
  <p>This link expires in ${isReset ? "15 minutes" : "one hour"}. If you didn’t request it, you can ignore this email.</p>
</body>
</html>`,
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
