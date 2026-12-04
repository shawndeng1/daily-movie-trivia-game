# Cast Call

A daily movie trivia game. Each player gets the same seven films, from blockbusters to deeper cuts. Name one credited cast member in 25 seconds. Rarer picks earn more points, up to 700 per new edition. The poster and cast appear after each resolved round. Earlier editions retain their original scores.

## Play locally

Use Node 24 LTS and npm. From the project root, run the following commands.

```sh
nvm use
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

Open [localhost:3000](http://localhost:3000). The development server creates a signed anonymous identity and prepares the current UTC edition on demand. The preparation job also builds validated drafts for the next 30 UTC dates. Returning to the lobby, reloading or closing the tab preserves the game and its active deadline.

The default development database lives under `.data/postgres`. Local artwork, fonts, posters and the development movie provider work offline after installation. PGlite supports one owning process per data directory. Stop the development server before running maintenance commands against its directory. Use network PostgreSQL for multiple application instances. Use a fresh browser profile to exercise a separate anonymous player.

## Environment and deployment

Copy `.env.example` to `.env`. Local development can use the blank defaults. The CLI and Next.js both load `.env`. Keep environment-specific credentials out of version control.

| Variable | Purpose |
| --- | --- |
| DATABASE_URL | PostgreSQL connection string for hosting and multi-process development |
| SESSION_SECRET | Shared random signing secret of at least 32 characters, required for production and network PostgreSQL. Generate with `openssl rand -hex 32` |
| AUTH_BASE_URL | Public HTTPS origin for account routes. Localhost HTTP works without configuration |
| GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET | Optional Google Web application client credentials |
| AUTH_TRUSTED_IP_HEADER | Optional client IP header overwritten by your trusted proxy for per-source authentication limits |
| TMDB_READ_TOKEN | Server-side TMDB API read token used by the catalog synchronization command |
| CRON_SECRET | Authorizes the scheduled daily preparation route |
| POSTGRES_PASSWORD | URL-safe PostgreSQL password for the local Compose stack |
| LOCAL_DB_DIR | Optional single-process PGlite directory, defaults to `.data/postgres` |

**Docker.** Configure the production origin, contact, mail, session, cron and database settings in the [deployment runbook](docs/deployment.md), then run `docker compose up --build`. The app waits for PostgreSQL, applies migrations and imports missing seed films. Compose persists the database in the castdata volume.

**Vercel.** Import this repository as a Next.js project with Node 24. Configure a pooled, TLS-enabled PostgreSQL URL, SESSION_SECRET and CRON_SECRET. Apply migrations and seed the database from a trusted environment before release. The application also checks migration and seed state on cold start. The included cron prepares editions ahead of the daily 00:00 UTC turnover. Manual preparation uses `npm run daily:prepare`. A new installation also fills any missing current edition on demand.

**Movie synchronization.** Run `npm run catalog:sync` with DATABASE_URL and TMDB_READ_TOKEN to backfill at least 5,000 eligible, provider-reviewed movies. Run it again after an interruption. Each film commits independently and the importer saves its position in every discovery stream. The daily GitHub Actions job processes recent changes and new releases when both secrets exist. The credential-free path refreshes local fixtures and preserves any film already reviewed by TMDB. See [catalog operations](docs/catalog.md).

## Verification

```sh
npm run typecheck
npm run lint
npm test
CATALOG_SCALE_TEST=1 LEADERBOARD_SCALE_TEST=1 npm test
npm run simulate -- 14
npm run build
npx playwright install chromium
npm run test:e2e
```

On a machine with Google Chrome installed, use `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`. The browser suite starts an isolated server on port 3100 with a temporary PGlite directory and a seeded archive edition. Unit tests cover rarity priors, smoothing, name normalization and ambiguous matches. Integration tests cover freezing, deadlines, concurrent duplicate moves, ordering, one official result and seven-round completion. CI runs the database suite against PostgreSQL, including a paginated synthetic 5,000-film import and a Milestone 1 migration fixture. Set TEST_DATABASE_URL to a disposable PostgreSQL database to repeat it locally. Each integration suite creates and removes its own schema. Set E2E_DATABASE_URL to a separate disposable database to exercise the production server with PostgreSQL.

## Milestone 1

Implemented the timed daily game, cast validation, frozen scoring, resumable anonymous sessions, seven-round breakdowns and spoiler-free sharing. The lobby includes real statistics, ranked scores and a historical edition index. No seeded people or scores appear in the leaderboard.

The [Milestone 1.5 review](docs/milestone-1.5.md) records the audit findings, verification results and release limitations. See the [architecture and milestone plan](docs/architecture.md) and [development catalog notes](docs/catalog.md).

## Milestone 2

Guests can play immediately. Open **Account** to register, sign in, transfer progress, manage your public name, revoke other devices, export data or delete your account. **Statistics**, **Leaderboard** and **Archive** include official records and separate historical practice. The implementation report covers account setup, merge rules, data retention, verification and the Milestone 3 plan. [Milestone 2 report](docs/milestone-2.md)

TMDB requires attribution for its non-commercial API and a separate agreement for commercial use. The in-game credits include its approved logo and attribution. Consult the [TMDB API FAQ](https://developer.themoviedb.org/docs/faq) before a public commercial release.

## Milestone 3

Use the [production runbook](docs/deployment.md) for verified accounts, local mail, editorial roles, deployment, backup and recovery. The [production readiness report](docs/milestone-3.md) records verification and measured limits. Track owner and staging acceptance in the [launch checklist](docs/launch-checklist.md).

## Milestone 3.6

The [gameplay and visual refinement report](docs/milestone-3.6.md) covers the six-tier model, compatibility, simulations, responsive screenshots and verification. The [design system](docs/design-system.md) documents shared components and accessibility.
