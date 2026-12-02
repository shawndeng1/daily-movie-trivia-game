# Cast Call · Milestone 3 production readiness

**Release decision.** The application is ready for private staging acceptance. The owner should hold the public beta until the live catalog, mail, OAuth, hosting performance, operational alerts and legal content pass the [launch checklist](launch-checklist.md). This release was exercised locally on December 1, 2026.

## Implementation and architecture

The work followed the M2 sequence of editorial authorization, future-edition management, dispute review, operational hardening and release verification. Better Auth, its Drizzle adapter, PostgreSQL/PGlite and the existing modular monolith remain in place. PostgreSQL handles durable jobs, throttles, audits and rankings. The changes introduce no cache service, distributed queue or separate application service.

| Area | Delivered |
| --- | --- |
| Accounts | Mailbox verification before a new password login, resend, 15-minute single-use password reset and revocation of every account session after reset. Registration, resend and recovery give generic public responses. Existing unverified M2 accounts can verify their original address. Guest play uses its independent signed grant throughout. |
| Editorial | Verified account roles separate from player profiles. The private desk at `/admin` has a 31-date calendar, revisioned previews, cast and points, round replacement, durable movie/actor/alias/credit corrections, participation and answer/score distributions. Administrative writes and their reasons commit with the audit event. |
| Scheduling | Generate today and the next 30 UTC dates from the local catalog. Each draft has a validated scheduled lineup and an editable preview. An administrator approves a specific revision to freeze it. At turnover, unapproved edits leave the validated scheduled lineup available. The daily job catches up missed drafts. Current-day access can publish on demand. |
| Catalog | Retained incremental TMDB discovery, retry/backoff, resumed page cursors, per-film transactions, alias caching and missing-poster handling. Editorial overlays survive provider refreshes. The dashboard tracks synchronization status and can pause imports. `npm run catalog:coverage` reports eligible and provider-reviewed counts, genres, decades, countries, vote/popularity bands and the seven actual selection bands. |
| Competitive integrity | The original canonical-attempt rules, database deadlines, guest migration and frozen points govern official play. Editors inspect disputes on resolved owner-scoped rounds. Administrators can open investigations, review appeals and apply or reverse a per-game ranking adjustment. Very fast finishes appear for human review. External searches and unrelated guest profiles remain possible. |
| Operations and launch | Structured request metrics, correlation IDs, restricted error history, public database readiness, protected schedule health, database-backed job status, configurable retention, backup/restore scripts, deployment preflight, UTC cron, Docker health checks, privacy, terms, contact, social metadata, sitemap, robots and custom errors. |

The fixture catalog contains 35 eligible films, 13 genres, nine countries and five represented decades. It supplies five movies in each selection band. The simulated importer passed the 5,000-film threshold through the actual provider parser, synchronization logic and SQL. Live coverage and live import duration require credentials. TMDB attribution appears in Credits. The owner must confirm the intended use and obtain a commercial license if applicable. [TMDB usage and licensing](https://developer.themoviedb.org/docs/faq)

## Editorial operations and database changes

Use `ops:role` from a trusted maintenance environment to grant or remove a role on a verified account. Editors can change future drafts and catalog records. Administrators alone can freeze a reviewed revision, change rankings, inspect operational errors or change the import schedule. A submitted reason is mandatory. A stale revision or prior adjustment rejects the operation. The [deployment runbook](deployment.md) covers role bootstrap, review, appeal and reversal.

Migration **006** adds editorial roles, separate draft/scheduled snapshots, catalog corrections, disputes and appeals, per-game ranking adjustments, the adjusted standings view, audit events, job/error state, retention metadata and supporting indexes. It retains the original gameplay, authentication and scoring tables. The new statements use the same SQL on both database engines.

Migration **007** adds database triggers protecting published editions, questions, scoring configurations, submission values and completed game totals. Ownership and canonical-status transitions still support guest linking and account deletion. Ranking changes affect public ordering and rank only. A player's earned total, submitted points and frozen weights remain intact. Reversal appends another audit event. Deletion removes case evidence and per-game adjustments with the game, while the pseudonymous adjustment audit remains.

The migration runner takes an advisory lock, records a content checksum and commits all changes transactionally. Existing migration names are baselined on upgrade. Compare those files with the prior release before trusting their initial checksum. A true M2-state regression captures account/session rows, guest grants, active game state, deadlines, snapshots and historical submissions before applying the new migrations.

## Security review

| Surface reviewed | Finding and disposition |
| --- | --- |
| Access and escalation | The editorial API checks a live session, verified email and database role for every read/write. Privileged mutations lock the role during authorization and execution. Role management is outside public registration/settings. Public routes return bounded player views, and privileged responses are private and uncached. |
| Credential recovery | Better Auth hashes passwords with salted scrypt, stores hashed reset identifiers and consumes the token in the password-update transaction with session revocation. Verification links expire in one hour. Recovery is restricted to password identities. Mail links target the configured origin, put tokens in the URL fragment and remove it on opening. Visiting a link alone does not perform the action. |
| Enumeration, brute force and allocation | Generic duplicate registration and mail-request responses, after-response hosted email delivery, keyed database budgets for source and normalized email, bounded JSON streams and separate guest-issuance budgets. Missing or untrusted address information falls back to a shared budget. A busy shared proxy can throttle unrelated people. |
| Session and migration abuse | HttpOnly, SameSite cookies, Secure on the HTTPS deployment, seven-day account sessions, database-backed validation and recent sign-in for deletion. Verified identity remains separate from a browser grant. Concurrent claims and overlapping attempts use the existing transactional winner rule. |
| OAuth, redirects, CSRF and injection | Fixed Google callbacks, state and PKCE, disabled implicit account linking, allowlisted routes and validated fields. Settings, disputes and editorial writes require the configured origin. Credential JSON requests retain Better Auth's origin protections. Queries bind parameters. React escapes submitted text. Headers restrict framing, referrers, external scripts/images and browser permissions. |
| Competitive writes and evidence | The database clock and game row lock govern each answer. Immutable evidence, unique rounds, expected revisions and append-only ranking decisions prevent an editorial correction from changing awarded points. Operators remain trusted and role grants/revocations are audited. |
| Logs, secrets and availability | Request logs contain a generated ID, route category, status and duration. There are no request bodies, cookies, mail links, raw addresses, emails or OAuth codes in those events. Database or delivery failures surface as generic errors and operational signals. Database failure prevents gameplay. A TMDB or email outage leaves stored anonymous games available. |
| Remaining risks | Production CSP allows inline scripts/styles for framework rendering. A future unescaped HTML sink would need a new review. Upstream proxy logs, sender retention, account takeover of an operator, database administrator access, hosted rate-limit timing and backup access require operational controls. A privileged database owner can bypass application safeguards. |

Recovery controls were reviewed against the OWASP forgot-password guidance. Hosted response timing, mail deliverability and proxy behavior still need measurement on the actual deployment. The lockfile advisory check returned zero known advisories at verification time. [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)

## Performance evidence

The original leaderboard fixture still generates 2,000 players × 28 editions and reads page 50 with the viewer's rank. These are single service-level samples in milliseconds, including the personal summary. The M3 figures below were taken with the leaderboard fixture running alone. During simultaneous catalog, database and browser checks the same PGlite all-time read took 165 ms. Local host contention affects individual samples.

| Database and release | Daily | Weekly | Monthly | All time |
| --- | ---: | ---: | ---: | ---: |
| M2 PGlite baseline | 34 | 21 | 33 | 33 |
| M3 PGlite | 18 | 20 | 37 | 32 |
| M2 PostgreSQL 17 baseline | 10 | 11 | 24 | 32 |
| M3 PostgreSQL 17.12 on the same host | 10 | 13 | 25 | 26 |

The new mixed harness builds 56,000 completed games and 392,000 resolved submissions. Each load wave uses distinct signed guest identities with history. Five percent sign in with a real password and claim their history, ten percent finish the seventh round and load results, 35 percent start and answer a movie, 20 percent load all-time standings, 20 percent load statistics and ten percent browse archives. The waves are synchronized bursts with immediate follow-up requests. Login providers and external mail are outside the timed path.

| Path | Concurrent players | Requests | Errors | Requests/s | p50 ms | p95 ms | p99 ms | Peak RSS MiB | CPU s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native DB, in-process handlers | 100 | 150 | 0 | 151 | 512 | 654 | 663 | 365 | 1.16 |
| Native DB, in-process handlers | 500 | 750 | 0 | 183 | 1,973 | 2,482 | 2,542 | 371 | 4.67 |
| Native DB, in-process handlers | 1,000 | 1,500 | 0 | 200 | 3,699 | 4,278 | 4,849 | 393 | 8.01 |
| Production Next.js, loopback HTTP | 100 | 150 | 0 | 105 | 786 | 1,001 | 1,007 | 244 | 0.40 |
| Production Next.js, loopback HTTP | 500 | 750 | 0 | 128 | 2,825 | 3,294 | 3,340 | 256 | 1.50 |
| Production Next.js, loopback HTTP | 1,000 | 1,500 | 0 | 163 | 4,271 | 5,628 | 5,638 | 273 | 2.46 |

RSS and CPU are measured in the test process. In the first three rows that process also runs the application handlers. In the HTTP rows they describe the load generator only. PostgreSQL, the separate HTTP server, browser rendering, wide-area network and hosted cold-start costs are outside those resource figures. The cold local HTTP server took 745 ms to answer its first ready health check. The native driver used a four-connection application pool. At 1,000 HTTP clients the sampler observed at most one database lock waiter in 175 samples. Sampling can miss short waits and does not count clients queued for a pool connection.

An earlier in-process 1,000-player wave reached 7,165 ms p95. The historical-rank query now counts ordinary results with the existing daily score index and separately corrects crossings for the sparse set of administratively adjusted games. The final in-process sample reached 4,278 ms p95. Other host activity and warm caches also differ between samples. In the HTTP wave, timed answers took 4,500 ms p95 and statistics took 5,636 ms p95. These delays matter in a 25-second round. Gate cohort size on staging latency measurements. The local data does not establish hosted capacity.

The route-specific main player chunk is approximately 29 KiB uncompressed, plus shared React/Next.js and motion chunks. The editorial page has a separate route chunk. Assets use local fonts, fixed-size poster frames, poster fallbacks and a roughly 187 KiB WebP lobby illustration. A fresh 390-pixel Chrome visit to the production server loaded 197 KiB of encoded JavaScript, painted its first content at 280 ms on loopback and had no horizontal overflow. Feedback text and controls use the existing dark theme. Public static assets can use CDN caching. Session data and editorial evidence require private responses.

## Verification and recovery

| Check | Evidence |
| --- | --- |
| Static checks and production compilation | Node 24, strict TypeScript, ESLint and the Next.js production build passed. |
| Unit and integration | 52 distinct tests passed on each engine. The full 51-test run on PGlite and native PostgreSQL 17.12 included both existing scale fixtures. A final focused suite also exercised durable actor/alias/credit corrections across provider refresh and synchronization pause/resume. The opt-in mixed benchmark runs separately. |
| Authentication | Credential and OAuth regressions retained. Verified a local email link, duplicate signup, resend, generic recovery, source/email throttling, hash-at-rest, expired and concurrent reset tokens, session revocation, subsequent login and mocked Resend success/failure. The Google code exchange used a test provider response. |
| Editorial and jobs | Verified denied ordinary users and editor-only boundaries, cross-origin writes, revision conflicts, simultaneous publication, immutable fields, automatic fallback, 30-day preparation, catch-up, retries and failed/stale coverage alerts. Reviewed a tie, applied and reversed an adjustment, then exercised real guest merging and account deletion with its audit preserved. |
| Catalog and compatibility | The synthetic 5,000-film importer plus publication test took 47.3 seconds on PGlite and 26.2 seconds on PostgreSQL during the full suite. The interruption/resume and provider retry regressions also passed. Fresh PGlite migration CLI ran twice, followed by seed, preparation, coverage and retention. Native suites used fresh schemas. |
| Browser | All 12 Playwright scenarios passed on each database using Chrome. They exercised anonymous gameplay, real expiry, reduced motion, keyboard focus, sharing, 320/390-pixel layouts, archive practice, account isolation, verified registration, recovery, editorial approval, public launch pages, health headers and private-route access. |
| Database recovery | Built matching-major PostgreSQL client tools and exercised the repository's backup and restore scripts against a disposable 17.12 server. A 1.2 MiB logical dump restored three accounts, nine guest grants, five games, 22 submissions, two published editions and 30 drafts. Across the five games the stored totals summed to 455. All 34 table fingerprints matched. All five integrity checks returned zero. The second restore and integrity check took 1.04 seconds. |
| External infrastructure | No live TMDB, Google or mail credentials, hosted target or anonymized production database were available. The Docker executable was a broken symlink and its socket had no responding daemon. Local production builds and native PostgreSQL runs exercised the application. Container startup, managed backup restoration and provider behavior still require staging acceptance. |

## Reproduce

Use Node 24 and separate disposable databases for application/browser testing. `TEST_DATABASE_URL` creates temporary schemas. `E2E_DATABASE_URL` must point at an empty, disposable database. Browser tests seed a verified operator with credentials generated for the run.

```sh
npm ci
npm run typecheck
npm run lint
CATALOG_SCALE_TEST=1 LEADERBOARD_SCALE_TEST=1 npm test
TEST_DATABASE_URL="$DISPOSABLE_PG" CATALOG_SCALE_TEST=1 LEADERBOARD_SCALE_TEST=1 npm test
npm run build
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
E2E_DATABASE_URL="$DISPOSABLE_BROWSER_PG" PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
TEST_DATABASE_URL="$DISPOSABLE_PG" npm run test:load
TEST_DATABASE_URL="$DISPOSABLE_PG" MIXED_HTTP=1 npm run test:load
```

The HTTP benchmark starts a separate production Next.js server on 127.0.0.1:3118 and shares a disposable PostgreSQL schema with its driver. The preparation and import benchmarks use synthetic data. The [deployment runbook](deployment.md) covers production settings, operator roles, UTC schedules, retention, backups and rollback. The [public beta checklist](launch-checklist.md) identifies the remaining owner decisions and external checks.
