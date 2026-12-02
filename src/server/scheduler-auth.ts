import { createHash, timingSafeEqual } from "node:crypto";
export function schedulerAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(
    digest(request.headers.get("authorization") ?? ""),
    digest("Bearer " + secret),
  );
}
