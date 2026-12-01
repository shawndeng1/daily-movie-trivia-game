# Cast Call · Milestone 1.5 review

The review covered the application, API, database schema and migrations, movie fixtures and artwork, dependency lockfile, tests, CI, and deployment configuration. The existing Next.js application, PostgreSQL/PGlite schema and frozen-edition format remain the foundation. This milestone implements the quality changes and leaves account features for Milestone 2.

## Findings and fixes

| Severity | Finding | Resolution |
| --- | --- | --- |
| Critical | No critical issue was confirmed in the reviewed implementation. | The production and full dependency audits also returned zero known advisories. |
| High | A game command with an invalid cookie could allocate a different player and obtain a fresh command budget. The server also accepted a valid signed session indefinitely. | Commands require a known, unexpired session. Database expiry renews for returning players. The lobby issues identities and coordinates first visits across tabs where Web Locks are available. |
| High | The command endpoint loaded an entire request into memory before enforcing its size limit. | Both declared and streamed bytes are bounded at 1,200. Invalid media types and malformed commands are rejected before gameplay. |
| High | Production catalog sync could refresh only the 35 fixture IDs. An interrupted run lacked durable discovery progress. | The importer discovers and validates films until it has at least 5,000 eligible, reviewed IDs. Film reviews and page checkpoints survive process restarts. |
| High | In a fresh or otherwise known catalog, the public date and deterministic selector made the lineup predictable. | Production publication uses private random selection within difficulty bands. Each date still has one immutable lineup. The browser receives only its current film during play. |
| Medium | Under concurrent catalog writes, candidate selection and cast freezing could read different revisions. A failed future preparation could prevent access to an already playable day. | Publication and imports take compatible database locks. Player requests prepare only the current edition. The scheduled job owns the look-ahead window. |
| Medium | Server workers used their own wall clocks. Browser clock adjustments could disable input or trigger an early timeout. | Commands validate deadlines with the database clock after acquiring the game lock. The client uses elapsed monotonic time, resynchronizes on return and retries failed timeout reconciliation. |
| Medium | Static editorial tiers could not learn from player success. In the scoring model, failed attempts inflated the rarity of all correct answers for a hard movie. | Difficulty and actor rarity now use separate estimates and denominators. New editions publish scoring version 2. |
| Medium | Multi-role credits lost roles, stale live aliases accumulated, and a partial-name alias could pass full-name validation. | Imports combine credited roles by person, refresh provider aliases and preserve native names. Matching rejects isolated first or last names supplied as aliases while accepting genuine mononyms. |
| Medium | Timed input lacked film context for assistive technology. Reveal and result transitions lost keyboard focus. Narrow navigation overflowed at 320 pixels. | Inputs identify the movie and round, the five-second warning is announced once, headings receive focus after submission, and the compact layout passed a complete mobile game. |
| Lower | A results request made per-round snapshot and distribution queries. Active play loaded a full answer key to display a title. | Results use one set-based submission query. The active-film query projects public fields in SQL. Standings and history reads run outside the game-row lock. |
| Lower | The local signing key could be read before its first write completed. An unconfigured production process could silently open an embedded database. | Local key publication is atomic and validates key length. Production requires an explicit database configuration. |

The original row locking and unique submission keys already serialized duplicate moves. Regression tests exercise concurrent starts, simultaneous answers, and simultaneous expiry on resume. Stored submissions and version 1 answer keys retain their original point values after migration and republication attempts.

## Catalog operations

The production importer rotates decade, vote-count, rating, independent/cult keyword, language and genre searches. It checks release status and date, artwork, classification, audience data and distinct credited people. The daily job follows the movie changes feed, reviews recent releases and ages out old metadata. It caches person aliases across runs and honors bounded provider retries. A removed or ineligible movie leaves future selection while its published rounds remain playable.

The credential-free development catalog still contains 35 real movies and local posters. The scale test sends synthetic, paginated provider responses through the actual importer, database transactions and challenge publisher. It verifies a catalog above the 5,000-film threshold and seven distinct published questions. The live catalog size and its actual distribution require a credentialed staging import. Operational commands and coverage queries are in [the catalog notes](catalog.md).

## Difficulty and rarity

Fourteen reproducible fixture editions produced mean modeled success rates of **83.6%, 78.7%, 68.7%, 59.1%, 49.8%, 41.0% and 30.4%** for rounds one through seven. All 84 adjacent steps descended. The smallest step was 1.26 percentage points. A separate 30-edition regression reached all 35 fixture films. These are model predictions. Individual familiarity with a film, language or genre will vary.

The rarity simulation uses all 35 casts, two synthetic player populations, and separate draws for building and evaluating the score table. Each scenario evaluates 250 additional correct picks per movie. At cold start, the median lead received **386 points** and the median performer at billing index 10 or later received **976**.

| Population | Historical correct picks per film | Earned points, 10th / 50th / 90th percentile |
| --- | ---: | --- |
| Casual | 0 | 335 / 417 / 810 |
| Casual | 5 | 333 / 411 / 821 |
| Casual | 500 | 285 / 334 / 855 |
| Enthusiast | 0 | 367 / 765 / 966 |
| Enthusiast | 5 | 371 / 771 / 966 |
| Enthusiast | 500 | 507 / 756 / 934 |

Small samples leave the prior substantially intact. With 500 enthusiast picks per film, deeper actors were chosen more frequently and their median award fell to 946. Edition preparation freezes all official values before play. Live percentages and standings may move during the day.

## Player experience

The lobby retains its original cinema artwork, typefaces and local posters. Mobile rounds place a compact poster beside the movie title, keeping the timer and input within reach. A poster fallback preserves the layout when artwork is unavailable. Submitting and advancing show distinct pending feedback. Reveals use the same named rarity scale as the lobby and share text. Results add a seven-round color strip alongside the numerical breakdown. Native sharing, clipboard copying and selectable spoiler-free text remain available.

Browser review covered desktop playback, mobile layouts at 390 and 320 pixels, focus, reduced motion, missing posters, manual sharing and returning to an expired game. Real assistive-technology and physical-device usability testing remain open.

## Verification

| Check | Result |
| --- | --- |
| Original unit and integration suite | 21 passed before implementation |
| Expanded unit and integration suite, with the scale test enabled | 31 passed on PGlite and 31 passed on native PostgreSQL 17 |
| Database migrations | Fresh install, repeat application, seed, daily preparation and upgrade from migrations 001–003 verified. The upgrade fixture retained its published version, snapshot, 619-point answer and total. |
| Catalog and game integration | Verified interruption and resume, cross-run alias caching, changed-title retirement, seven-question publication, historical scoring and independent official results. |
| Production build, TypeScript and ESLint | Passed on Node 24 |
| Playwright | All six scenarios passed against both PGlite and PostgreSQL. Coverage includes full desktop and narrow mobile games, sharing and records, session and request validation, and real server expiry. Chrome was used because the matching bundled Chromium revision was unavailable. |
| Dependency advisories | npm reported zero known advisories for production dependencies and for the full lockfile. |
| Docker and hosted services | The Docker executable was unavailable and its existing socket had no responding daemon. The production app ran against an isolated native PostgreSQL server. A hosted deployment and live TMDB import were outside the verified environments. |

## Remaining limitations and Milestone 2

Anonymous identity belongs to the browser. Clearing cookies or using a separate profile permits another game. Aggregate leaderboard and history queries still warrant load testing with a realistic player population. Audience ratings, keywords and cast prominence approximate recognition and acclaim. Player calibration and international coverage need a live catalog and representative traffic.

Milestone 2 should begin with optional account linking, followed by transactional cross-device continuation, long-term statistics, and privacy controls with a staged rollout. Define same-day merge behavior before migrating accounts. Carry active deadlines forward and preserve published submissions. The [implementation plan](architecture.md#milestone-2-implementation-plan) gives the acceptance checks for each increment.
