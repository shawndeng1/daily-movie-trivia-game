# Cast Call deployment runbook

Deploy a single Next.js service and PostgreSQL 17 in the same region. Use Node 24 and the committed lockfile. PGlite remains the single-process development store. Keep a separate database, sender and OAuth client for staging. The first public release needs the owner's approval and the checks in [the launch checklist](launch-checklist.md).

## Configuration

Copy the variable names from `.env.example` into your hosting secret manager. Set the public origin and contact address before building so social previews and the contact page refer to your domain.

| Setting | Production value or behavior |
| --- | --- |
| `DATABASE_URL` | PostgreSQL application DSN. Use the provider's verified TLS settings outside a private host. A transaction pooler is suitable for ordinary requests. |
| `DATABASE_POOL_MAX` | Defaults to four connections per application instance, maximum 50. Budget for the number of instances, job connections and maintenance access. |
| `JOB_DATABASE_URL` | Direct or session-pooled DSN to the **same database and schema**. Required when the application DSN uses transaction pooling. The dedicated connection owns a job lock across commits. |
| `AUTH_BASE_URL` | Exact public HTTPS origin, without path or trailing slash. Configure the domain, DNS, certificate, HTTPS redirect and proxy Host handling first. |
| `SESSION_SECRET`, `CRON_SECRET` | Two independent random secrets, each at least 32 characters. Generate each with `openssl rand -hex 32`. Share across replicas. Rotating the session secret invalidates outstanding signed guest grants and account cookies. |
| `AUTH_TRUSTED_IP_HEADER` | Optional single-address header. Set it only if the trusted proxy overwrites the incoming value and the origin cannot be reached directly. Omit for shared source budgets. |
| `MAIL_PROVIDER`, `MAIL_FROM`, `MAIL_API_KEY` | Set provider to `resend`, verify the sending domain and configure a sending-only key and From address. Inspect the provider's delivery/bounce dashboard during rehearsal. [Resend sending API](https://resend.com/docs/api-reference/emails/send-email) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional pair for a Google Web client. Register exactly `https://YOUR-HOST/api/auth/callback/google` and configure the consent audience. [Google web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server) |
| `TMDB_READ_TOKEN` | Server-side read token for the import worker. Keep it outside client bundles. Confirm the license covers the intended use. |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Monitored public contact address for feedback, privacy requests and appeals. It is embedded in the client at build time. |
| `POSTGRES_PASSWORD` | Compose only. Use a random URL-safe value. Retain the named `castdata` volume across releases. |
| `LOCAL_DB_DIR`, `LOCAL_MAIL_DIR` | Development and disposable tests. The default mailbox under `.data/mail` holds permission-restricted JSON messages. Open these locally to exercise links. Keep mailbox data outside web roots and backup exports. |

Use `npm run ops:preflight` with the actual production environment before releasing. It checks configuration shape. Connectivity, sender delivery, TLS and callbacks each require a separate staging check.

## Prepare the database and catalog

1. Take a snapshot or logical dump and test access to its encryption keys. For an upgrade, record migration names, per-day counts and per-day totals from `official_games`, and run `scripts/integrity.sql`. Save the output privately.
2. Drain traffic and scheduled writers for the migration window. From the release checkout run `npm ci`, `npm run db:migrate` and `npm run db:migrate` again. The runner takes a transaction-scoped advisory lock. It installs changes and records checksums atomically. Existing M2 migrations receive their baseline checksum on first upgrade. Review them against the previous release before that step. Use a new forward migration for corrections.
3. Run `npm run db:seed`, then `npm run catalog:sync` with the live read token on a trusted worker. The initial import is a long-running CLI job. Re-run after interruption to resume from committed films and page cursors. Run `npm run catalog:coverage`. Review the actual eligible count, coverage by decade, country, genre, vote/popularity range and tier, a sample of credits and poster fallback. [Catalog operations](catalog.md)
4. After catalog acceptance run `npm run daily:prepare` and `npm run ops:retention`. Ordering matters. An edition already published using fixture films retains its original lineup. Verify today's seven movies privately and review the next 30 calendar entries at `/admin`.
5. For an upgrade compare the saved score and eligibility counts, resume an existing session against its original deadline, and verify an account export and anonymous play before accepting traffic.

## Vercel

Select the Next.js preset and Node 24, set the secrets per environment, then build with `npm run build`. Run database preparation from a trusted worker with access to the production database before routing traffic. Avoid pointing preview deployments at production. The build includes local fonts, fixtures, posters and SQL migrations. Configure the custom domain and set the canonical public origin before the release build.

The repository registers `/api/jobs/daily` for `0 0 * * *` UTC. Vercel sends the cron bearer secret. Check that the selected plan's scheduling precision and function duration fit the measured job. A prepared edition becomes playable on the first request after UTC rollover even if the invocation is delayed. For precise invocation, use a clock-synchronized host scheduler. [Vercel cron scheduling limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)

Use the existing scheduled GitHub workflow for long catalog imports. Configure its `DATABASE_URL` secret as a direct/session connection plus `TMDB_READ_TOKEN`. It runs daily at 04:30 UTC and supports manual dispatch. Use protected environments and restrict repository/secret access. The dashboard can pause or resume this import. A paused job leaves current gameplay available.

## Docker

In the protected environment file configure the Compose variables above. From a private host run `docker compose build`, then `docker compose up -d`. The database has a persistent volume and health check. The non-root app waits for the database and migrates at startup. Execute maintenance inside the same image using `docker compose exec -T app npm run ops:preflight`, then run seed, import and preparation as described above. For a new installation keep player traffic closed until catalog acceptance. Check `docker compose ps` and `curl --fail http://127.0.0.1:3000/api/health`.

Terminate TLS at the reverse proxy, forward only to the loopback app port and keep PostgreSQL private. Set an HTTP body limit and connection/request timeouts at the proxy. Configure the host scheduler in UTC. A deployment using Docker can use the following crontab, with the working directory replaced by the release path. Choose one catalog scheduler.

```cron
CRON_TZ=UTC
0 0 * * * cd /srv/castcall && docker compose exec -T app npm run daily:prepare
20 0 * * * cd /srv/castcall && docker compose exec -T app npm run ops:retention
30 4 * * * cd /srv/castcall && docker compose exec -T app npm run catalog:sync
10 2 * * * /srv/castcall-ops/daily-backup
```

Use the same pinned image and secrets for a restart. Preserve the PostgreSQL volume when changing application images.

## Administration and incidents

Register an account, follow its verification email and sign in. From a trusted database console locate its `auth_user.id`. Set `OPERATOR_ID` to the responsible operator identity, then use the maintenance CLI.

```sh
npm run ops:role -- ACCOUNT_ID editor "Assigned to catalog review"
npm run ops:role -- ACCOUNT_ID administrator "Approved release operator"
npm run ops:role -- ACCOUNT_ID remove "Editorial assignment ended"
```

The dashboard at `/admin` reads roles and live sessions from the database for each request. Players cannot self-assign roles. Use the calendar and catalog search, select the UTC edition, preview the cast and awards, and provide a meaningful reason for each change. Replacing a round with its current movie refreshes that snapshot after a correction. Editors can create drafts, correct movies/actors/aliases/credits and resolve initial disputes. Administrators approve a specific revision for publication, review appeals, open gameplay investigations, change ranking adjustments, manage synchronization and see operational errors and the audit trail. Publication is irreversible. At rollover the scheduler uses the previously validated selection if manual changes are awaiting approval.

Players file a dispute or appeal at `/contact` from the account/browser that owns the resolved round. Review the private case and frozen evidence. Use a catalog edit for future editions. Uphold or dismiss the case with a reason suitable for the player to read. On an upheld case, an administrator may set a bounded per-game ranking adjustment. Read the current adjustment, enter it as the expected value, then enter the replacement. To reverse an action, apply the prior value from its audit event. Zero restores the awarded total to the board. Daily standings use adjusted raw totals. Longer periods convert each adjusted canonical finish to a 700-point scale before summing. The adjustment must keep the total inside that edition’s original maximum. Player submissions, statistics, share scores and the published scoring schedule retain awarded points. A superseded result ceases to affect standings, and deletion removes its adjustment with the game. Unusual scores and fast finishes receive human review.

## Monitoring and recovery

- Monitor `GET /api/health` for schema readiness and database connectivity. Monitor `GET /api/health?scope=jobs` with the cron bearer secret. The protected check validates 31 lineups, reports stale or failed enabled jobs, and returns 503 if action is needed. Schedule the daily-job check after the daily run to allow the new far-end date to be prepared.
- Aggregate structured `event=request` logs by area, HTTP status and duration. The response header `X-Request-ID` matches the log ID. Alert on sustained 5xx, repeated auth failures or 429s, rising gameplay p95, `mail_delivery_failed`, missing backups and failed/stale job checks. Start with provider logs and one inexpensive uptime monitor. Keep proxy, database and provider logs free of credentials, cookies, request bodies and callback query strings.
- For a missing edition, check connectivity and the eligible catalog, run `npm run daily:prepare`, and repeat the protected health check. Generation commits one day at a time. Replaying it fills the missing dates and preserves frozen editions. For TMDB failures, check provider status/credentials and retry the importer. Its progress lives in PostgreSQL. Players continue from stored snapshots.
- For authentication delivery failures, check sender verification, API key, delivery history and quotas, then request another email. For suspected privileged compromise remove the role, revoke sessions and review the audit trail before restoring access.
- On performance regressions compare comparable loads and pool settings, inspect `pg_stat_activity` and query plans, and measure browser timings and hosted p95/p99. Record peak database connections, latency and error rates alongside the deployment version.

## Backups, retention and rollback

Use provider-managed encrypted backups when available, or schedule the supplied logical backup script from a host with PostgreSQL client tools matching the server's major version. Keep the destination encrypted, access-controlled and off the database host. Configure an independent storage lifecycle for remote copies. A daily dump offers a recovery point up to one backup interval old. Set a tighter recovery point with managed point-in-time recovery if launch requirements demand it.

Create the protected scheduler wrapper `/srv/castcall-ops/daily-backup` with the following body. Store `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, the CA/TLS settings, a private `PGPASSFILE`, `BACKUP_DIR` and `BACKUP_RETENTION_DAYS` in the protected environment. Do not put credentials in scheduler arguments.

```sh
#!/bin/sh
set -eu
set -a
. /srv/castcall-ops/backup.env
set +a
exec /srv/castcall/scripts/backup.sh
```

The script writes a private temporary custom-format archive, checks its table of contents, renames it atomically, then prunes only matching backup files past the configured age. Check job exit status and the age of the last successful archive. Periodically restore to a **new empty database** in an isolated network. Supply the recovery database in `PGDATABASE`, then run `scripts/restore.sh /secure/path/castcall-TIMESTAMP.dump`. It rejects an occupied target and restores in one transaction. Inspect all five integrity counts. Each must be zero. Compare the source and recovered per-day counts/totals, frozen questions, active deadlines, users and submissions. Exercise a restored game while outbound email, OAuth and scheduled imports are isolated. Record restore duration and recovery point.

| Data | Default policy |
| --- | --- |
| Guest grants and command counters | Grants stop authorizing at expiry. The daily retention job removes expired grants after `EXPIRED_GRANT_DAYS` (7). Dependent counters cascade. |
| Unclaimed history | After `UNCLAIMED_HISTORY_DAYS` (365 days from grant expiry), remove practice history and unused identities. Strip the public alias on retained official histories. The stable pseudonymous key preserves competitive totals and aggregate counts. |
| Auth throttles, sessions, recovery data | Prune throttle rows older than `THROTTLE_RETENTION_MINUTES` (10) and expired verification/session rows daily. The one-minute throttling window and actual token expiry remain independent. |
| Administrative audits and cases | Prune ordinary audit events and resolved cases after `AUDIT_RETENTION_DAYS` (730). Keep open cases, active ranking evidence and ranking-adjustment events for historical accountability. |
| Database backups | `BACKUP_RETENTION_DAYS` defaults to 30 for script-managed dumps. Mirror the selected expiry in managed backup and object-store settings, including versions/replicas. Existing backups can contain subsequently deleted data until expiry. |

For a failed migration the transaction rolls back. For a release failure **before new writes** restore the pre-upgrade snapshot with its matching application and secrets. **After new writes**, close traffic, preserve the current database and roll forward with a corrective migration. Rehearse reconciliation on a separate copy before changing production. Review deletions and previously revoked sessions before exposing an older restored database. Recheck health, deadlines, frozen scores, backup schedule and authentication before reopening.
