export function integerSetting(key: string, fallback: number, max = 3650) {
  const n = Number(process.env[key] || fallback);
  if (!Number.isSafeInteger(n) || n < 1 || n > max)
    throw new Error("Invalid configuration for " + key);
  return n;
}
export function validateDeployment() {
  const url = new URL(process.env.AUTH_BASE_URL || "http://invalid");
  if (url.protocol !== "https:" || url.origin !== process.env.AUTH_BASE_URL)
    throw new Error(
      "AUTH_BASE_URL must be a public HTTPS origin without a trailing slash",
    );
  const db = new URL(process.env.DATABASE_URL || "http://invalid");
  if (!["postgres:", "postgresql:"].includes(db.protocol))
    throw new Error("Set DATABASE_URL");
  for (const key of ["SESSION_SECRET", "CRON_SECRET"])
    if ((process.env[key]?.length ?? 0) < 32)
      throw new Error("Set at least 32 characters for " + key);
  if (process.env.SESSION_SECRET === process.env.CRON_SECRET)
    throw new Error("Use distinct session and cron secrets");
  if (
    process.env.MAIL_PROVIDER !== "resend" ||
    !process.env.MAIL_API_KEY ||
    !process.env.MAIL_FROM
  )
    throw new Error("Configure transactional email");
  if (
    Boolean(process.env.GOOGLE_CLIENT_ID) !==
    Boolean(process.env.GOOGLE_CLIENT_SECRET)
  )
    throw new Error("Set both Google OAuth credentials");
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
      process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "",
    )
  )
    throw new Error("Set a monitored contact email");
  integerSetting("DATABASE_POOL_MAX", 4, 50);
  for (const key of [
    "EXPIRED_GRANT_DAYS",
    "UNCLAIMED_HISTORY_DAYS",
    "THROTTLE_RETENTION_MINUTES",
    "AUDIT_RETENTION_DAYS",
    "BACKUP_RETENTION_DAYS",
  ])
    integerSetting(key, 30);
}
