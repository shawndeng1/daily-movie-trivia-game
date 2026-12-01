# Cast Call · Milestone 2

Players can finish the daily challenge as guests, then register or sign in to carry their progress to another device. The **Account** screen contains sign-in, settings, export and deletion. The daily lobby and timed rounds contain no registration prompts.

## Player experience and architecture

| Area | Implemented behavior |
| --- | --- |
| Accounts | Better Auth handles email/password registration and login, Google OAuth, signed session cookies and logout. Its Drizzle adapter uses the existing database. Local email/password accounts work offline after dependency installation. |
| Cross-device play | Every authenticated device resolves to the same player. Starting an existing game resumes its current round and absolute deadline. Game commands lock the player and game rows, check the database clock, and enforce the unique answer key for each round. |
| Statistics | Games played, average, personal best, overall accuracy, current and longest streaks, average points by round, accuracy by difficulty, highest-valued correct pick, score distribution and paginated dated results with daily rank. Each difficulty is the original round's difficulty band. |
| Standings | Daily, Monday-to-date, calendar-month-to-date and all-time totals use UTC edition dates. Each page contains up to 20 players. Your position is visible even on another page. |
| Archive | Each previous published edition has a resumable practice game. Practice reuses the seven frozen film/cast snapshots and original points. The practice reveal shows the outcome and points. Performer details and alternative answers open after completion. Practice completions and personal best appear separately in Statistics. |
| Privacy | Each player starts with a public alias. Settings can change the private display name and explicitly publish it. An account's email and Google profile are excluded from standings. |

### Linking a guest

Sign-in establishes an account session. The next game or account request validates the signed guest grant, locks the account and both player records as applicable, resolves conflicts, transfers game ownership and consumes the guest grant in one transaction. The login screen waits for a refreshed player state. An interrupted transfer rolls back and the next authenticated request retries it.

For each edition and mode, the first finished game takes precedence. Tied finish times and unfinished games use the earliest stored start time, then the game UUID. Points are never a tie-breaker. The winner retains its game ID, round, phase, submissions, points and deadline. Previously published rows that lose a conflict remain in the owner's export with `superseded=true`. They cease contributing to standings, official statistics, live pick counts and future difficulty calibration. A second callback with the consumed guest cookie cannot claim that history again.

For pre-migration games, the original schema recorded deadlines and submissions. Migration 005 uses the earliest recorded submission as a start-time proxy, or the deadline minus 25 seconds when the game has no submissions. This approximation is used only in conflict ordering. The stored deadline itself is preserved.

### Ranking and statistics definitions

One canonical official finish per player and UTC edition qualifies, including a zero score. Resolving round seven publishes the total even if the player closes the reveal before opening Results. Each period sums those published totals. A player's rank is one plus the number of players with a strictly higher total. Player UUID orders equal totals for stable pagination. Both identity types use the same eligibility rules. Historical rank reflects the currently eligible field for that edition and can change after a merge or deletion.

An unfinished daily game contributes resolved official answers to live pick counts. Personal statistics use completed games. Overall accuracy divides correct submissions by all resolved submissions in those games. Average points includes misses. The rarest pick uses the highest points actually awarded, with earliest date and round breaking a tie. Current streak may end today or yesterday. Longest streak considers the whole history. Score bands are 1,000 points wide with 7,000 included in the highest band.

### Database changes

`005_accounts_and_practice.sql` adds Better Auth's user, provider, session and verification tables, database-backed throttling, an optional unique account link on each player, and public-name preferences. Games gain a mode, start time and superseded flag. A partial unique index permits one canonical game for each player, day and mode. Official views centralize eligibility for scoring and aggregate queries. The player-statistics view keeps its original column contract. Guest identities, frozen editions and submitted scores are retained.

Next.js route handlers derive ownership from HttpOnly cookies. Client-supplied player identifiers do not select records. The account endpoints expose a limited set of Better Auth operations. Passwords use the library's password hashing. Account cookies use SameSite=Lax and Secure on the public HTTPS origin. Account sessions expire after seven days and are checked against the database. Sign-out revokes the current session, and Settings can revoke all other devices. Deletion requires a session issued in the past five minutes and a typed confirmation.

The app disables email-based automatic provider linking. A password registration does not establish ownership of a Google identity with the same email. A player with a provider collision must use their original sign-in method. The public Google flow uses the library's state and PKCE-backed authorization code exchange. The credential endpoints accept bounded JSON. Mutating account settings require the configured origin.

### Storage, retention and export

- Guest state uses a random identity, signed cookie and renewable database grant with a 365-day expiry. Losing the grant loses browser access. Unclaimed game history remains pseudonymous in the database.
- Account data includes the login email, provider identity or password hash, session records, alias and display preferences. Google tokens and profile images are discarded. Session metadata omits raw IP addresses and user agents.
- Authentication attempts use keyed hashes for email and source budgets. The email budget is 12 per minute. The source budget is 30 per minute with a trusted client address, or a shared 120 per minute without one. Old budget rows are pruned during subsequent authentication traffic. Logout remains available during throttling.
- JSON export includes profile and provider metadata, session dates, official games, practice games, overlapping games and the player's submissions. Authentication secrets, password hashes and answer keys are excluded. Scoring stores the matched actor ID for correct answers. Incorrect free-text guesses are discarded.
- Deletion removes the account, provider credentials, all sessions, owned games and submissions in one transaction. It withdraws official picks from the live aggregates. Previously frozen editions retain their published point schedules. Backup expiry is controlled by the deployment operator.

## Local and hosted setup

1. Use Node 24, run `npm ci`, then `npm run db:migrate`, `npm run db:seed` and `npm run dev`. Localhost uses PGlite and an automatically generated signing key. Register under **Account** to exercise cross-device behavior using separate browser profiles.
2. For hosting, set `DATABASE_URL`, a shared `SESSION_SECRET` of at least 32 characters and the public HTTPS origin in `AUTH_BASE_URL`. Set `CRON_SECRET` for the daily job. `TMDB_READ_TOKEN` enables the external catalog import. Existing Compose installations also use `POSTGRES_PASSWORD`. Restart the app after changing authentication configuration.
3. To enable Google, create a **Web application** OAuth client, configure its audience and register the exact callback URI `https://YOUR-HOST/api/auth/callback/google`. For localhost, register `http://localhost:3000/api/auth/callback/google`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the server. Both are required for the button to appear. [Google web-server OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server#creatingcred)
4. Optionally set `AUTH_TRUSTED_IP_HEADER` to a single client-address header that your trusted reverse proxy overwrites on every request. Leaving it blank uses the shared source budget. See the repository's [.env.example](../.env.example) for the complete configuration.

## Upgrade and rollout

Take a restorable database snapshot and drain existing app instances before applying migration 005. Deploy the matching application before reopening traffic. The old application's start command uses the original unique constraint. The new application uses the canonical-attempt partial index. The migration runner records a version only after the transaction commits.

On staging, record the number and totals of completed games by edition, apply migrations, compare the same results through the official view, and resume an existing game against its original deadline. Link a test guest, verify one eligible row for each overlapping date, and compare its export and daily standings. Before accepting new writes, a release rollback can restore the pre-upgrade snapshot together with the prior application. Once new accounts or games exist, preserve those writes and roll forward with a corrective migration.

## Verification

The automated suites run against disposable databases. They exercise the application and its real SQL migrations. The Google integration substitutes a local test response at the provider token endpoint and exercises Better Auth's authorization redirect, callback, session creation and email-collision handling.

| Check | Evidence |
| --- | --- |
| Build and static checks | The default Next.js 16.4.6 production build passed on Node 24.22.0. Strict TypeScript and ESLint passed. The production route manifest includes the game, account, auth callback and daily job routes. |
| Unit and integration tests | 42 passed on PGlite and 42 passed on native PostgreSQL 17.12 with both scale fixtures enabled. |
| Browser tests | Nine Playwright scenarios passed with installed Chrome against each database. They include a desktop daily game, 320-pixel and 390-pixel layouts, focus and sharing, real server expiry, registration mid-game, two-device continuation, data export and revocation, account isolation, and a complete archive practice game. |
| Fresh migrations | A fresh PGlite directory passed the migration CLI twice, local catalog seeding and three-day edition preparation. Native integration schemas were created from scratch. |
| Database upgrades | The migration fixture creates a published 619-point answer, upgrades through 004, records its clock and score, rehearses rolling back 005 inside a transaction, applies 005 and reapplies the migration runner. The edition, submission, session state and deadline survive. |
| Concurrency | Tests cover repeated and simultaneous links, two accounts racing to claim one guest, competing active deadlines, simultaneous answers and expiry, and first-finish conflict resolution. |
| Statistics and eligibility | Tests compare original and transferred totals, accuracy, streaks, rank and distribution. They cover UTC period boundaries, tied pages, the viewer outside the current page, practice separation, and removing duplicate contributions to live pick counts. |
| Authentication and authorization | Tests exercise password registration and hashing, wrong credentials, mocked Google login, provider collisions, cookie expiry, logout, revocation, rate limiting, settings validation, owner-scoped export and recent-session deletion. |
| Catalog regression coverage | The existing 5,000-film synthetic importer test, catalog publication, scoring, normalization, difficulty and provider tests run in the same suites. |

### Standings measurement

The test fixture created 2,000 synthetic players with one finished game on each of 28 dates, for 56,000 results. A request loaded page 50 with 20 rows and the viewer's personal position. The measured operation includes the personal summary and standings reads. It excludes seed time, HTTP, and browser rendering.

| Database | Daily | Weekly | Monthly | All time |
| --- | ---: | ---: | ---: | ---: |
| PGlite | 34 ms | 21 ms | 33 ms | 33 ms |
| PostgreSQL 17.12 on loopback | 10 ms | 11 ms | 24 ms | 32 ms |

These measurements are single local samples. Production latency percentiles and mixed read/write capacity require representative deployment traffic. To repeat the fixture, run `LEADERBOARD_SCALE_TEST=1 npm test -- tests/standings-scale.test.ts --reporter=verbose --silent=false`.

### Reproducing the checks

Use Node 24. Run `npm run typecheck`, `npm run lint`, `CATALOG_SCALE_TEST=1 LEADERBOARD_SCALE_TEST=1 npm test`, and `npm run build`. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to repeat the integration suite on the native driver. Each suite creates a fresh schema.

Run `npm run test:e2e` with the matching Playwright browser installed, or set `PLAYWRIGHT_CHANNEL=chrome` for installed Chrome. The runner seeds a past edition and starts a production server on port 3100. Set `E2E_DATABASE_URL` to a separate disposable database to exercise native PostgreSQL in browser tests.

## Known limitations

- The Google flow was tested with a mock. Live Google consent, a hosted callback, staging secrets, hosted deployment and a live TMDB import still require operator verification.
- The migration rehearsal used synthetic historical records. No anonymized production database or managed backup was available for a production-size restore rehearsal.
- Anonymous identity belongs to a browser grant. Someone using an unrelated guest profile can play independently. An authenticated player has one eligible official game per date across devices.
- Password accounts use email as the login identifier. Mailbox verification, password-reset email delivery and changing sign-in providers are outside this release. Settings and data export require access to the original sign-in method.
- Historical ranks reflect the current eligible field. The app retains awarded points and frozen scoring weights. It does not store snapshots of every previous leaderboard ordering.

## Milestone 3 implementation plan

1. **Editorial access.** Add server-enforced editor and administrator roles separate from player accounts. Record privileged actions with the operator, reason, time and affected edition. Verify that ordinary accounts cannot access editorial routes.
2. **Future-edition management.** Build a preview of upcoming selections, metadata and scoring versions, with a review step before publication. Exercise concurrent publishing and demonstrate that editing a draft leaves published lineups, deadlines and scores intact.
3. **Disputes and suspicious play.** Add an operator queue scoped to the necessary game evidence. Define review and appeal outcomes, retention and auditable ranking adjustments. Exercise contested ties and merged or deleted accounts before enabling changes to eligibility.
4. **Production operations.** Validate the Google flow and TMDB import with staging credentials. Rehearse backup restoration on an anonymized staging copy. Measure import duration, query percentiles and lock contention under concurrent submissions, account links and archive browsing. Add job health checks, release alerts and a rollback runbook based on the results.
5. **Release acceptance.** Run the existing PGlite, PostgreSQL and browser suites alongside editorial authorization, publication and audit tests. Compare official score and uniqueness invariants before enabling the operator workflow.

