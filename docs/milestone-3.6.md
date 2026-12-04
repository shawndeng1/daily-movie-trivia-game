# Milestone 3.6 · Gameplay and visual refinement

Newly published editions use six fixed awards and a 700-point daily maximum. An unanswered film exposes its title and year. The poster and cast credit appear after the server commits the outcome. This applies to daily play, reconnects and historical practice.

## Scoring and calibration

Version 3 keeps the version 2 estimate of each eligible actor’s share of correct answers. The cold prior uses billing order and capped log popularity. For actor *i*, its posterior share is **(historical picks for i + 80 × prior share for i) / (historical correct picks for the eligible cast + 80)**. Historical counts come from earlier official editions of the same film before the publication cutoff. Skips, misses and timeouts contribute zero points and never contribute actor picks.

Select the highest tier meeting both conditions below. The share cutoff is strict. Compare against the number of credited actors with a strictly higher posterior probability. Require at least the ceiling of the fraction times cast size, capped at cast size minus one. Equal probabilities earn equal awards. The cap allows a genuinely rare performer in a small ensemble to qualify, with no guaranteed top award.

| Points | Label | Posterior share below | Fraction of cast more likely |
| ---: | --- | ---: | ---: |
| 10 | Blockbuster | Default | 0% |
| 15 | Box Office Hit | 28% | 0% |
| 30 | Fan Favourite | 12% | 0% |
| 60 | Cult Classic | 5.5% | 15% |
| 85 | Hidden Gem | 2.5% | 45% |
| 100 | Deep Cut | 0.8% | 90% |

### Simulation results

Run `npm run simulate -- 14`. The deterministic fixture has 35 films, 1,865 credits and cast sizes from 10 to 123. The detailed simulator uses the production posterior. The production posterior puts **80.2%** of credits below the absolute Deep Cut cutoff. Adding a relative gate prevents a large ensemble’s long tail from automatically earning maximum points.

| Fraction required for Deep Cut | Eligible credits | Expected share of correct picks |
| ---: | ---: | ---: |
| 0% | 80.2% | 6.06% |
| 85% | 13.9% | 0.37% |
| **90%** | **9.0%** | **0.23%** |
| 95% | 4.1% | 0.11% |

The selected gate reserved the maximum for 4 of 61 credits in the four smallest casts (up to 24), 56 of 649 in the 17 middle casts (25–60), and 108 of 1,155 across the 14 largest. Equal-film modeled pick rates in those groups were 0.28%, 0.27% and 0.18%.

The following sensitivity run varies all five absolute thresholds and keeps the relative gates fixed. Entries are expected percentages of correct picks with cold priors and equal film weights. The selected thresholds put roughly half of picks in the lead tier and preserve a distinct middle for familiar supporting actors.

| Threshold multiplier | 10 | 15 | 30 | 60 | 85 | 100 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.65× | 56.95 | 16.67 | 16.94 | 6.71 | 2.52 | 0.21 |
| **1×** | **49.59** | **16.75** | **23.35** | **7.52** | **2.56** | **0.23** |
| 1.5× | 39.70 | 17.25 | 31.95 | 8.31 | 2.53 | 0.26 |

The held-out simulation draws 250 correct picks per film, separate from the 0, 5 or 500 picks used to train its frozen table. Casual pickers’ 10th/50th/90th percentiles were 10/10/30 at all three sample sizes. Enthusiasts’ were 10/30/85. Deep Cut frequency was 0.11–0.14% for casual pickers and 1.38–1.66% for enthusiasts. Median points at billing index ten and later were 85 in all six runs. The existing difficulty simulator still descended across all 84 adjacent round pairs.

## Publication and history

Migration 009 registers version 3 with an 80-pick prior and a 100-point round maximum. It leaves original submissions, totals, distribution counts and published snapshots intact. Database checks reject invalid correct awards, positive misses, invalid frozen actor awards and daily totals beyond the applicable maximum. Both authorities use the declared edition version. A 100-point answer is Common in the classic era and Deep Cut in version 3.

The publisher locks the edition, validates seven snapshots and commits the version and questions together. Legacy *unpublished* drafts convert under a row lock on first preview, edit or publication. Editable and scheduled casts are rescored separately, preserving editorial changes, the scheduled fallback and frozen film metadata. Conversion advances the revision so stale approvals must reload. Published future dates keep the version with which they were already frozen.

Daily standings, individual finishes, historical practice, history rows, account exports and social sharing keep the original points. Weekly, monthly and all-time standings sum adjusted finishes on a 700-point basis. Each edition contributes **700 × adjusted score / original daily maximum**. Career best, mean, bands, round averages, rarest-answer selection and practice best use the same maximum-based comparison on awarded scores. Raw awards remain visible with their original scale. Accuracy, streaks and completion counts retain their count-based definitions. A 3,500-point classic finish contributes 350 career points. Career best preserves tenths in the game API. The legacy integer player_statistics view rounds to whole comparison points. An equal normalized score shares a rank. Normalization aligns ceilings and does not establish equal difficulty across eras.

## Visual review

The implementation sequence was baseline capture, scoring simulation, publication and compatibility, prompt disclosure, screen redesign, then browser and database verification. The previous poster-first prompt and dark lobby are shown beside their replacements. All captures came from a local production build using Playwright.

| Screen | Before | After |
| --- | --- | --- |
| Lobby | ![Previous lobby](screenshots/3.6/before-lobby.png) | ![New lobby](screenshots/3.6/lobby-1440.jpg) |
| Timed prompt | ![Previous round](screenshots/3.6/before-round.png) | ![Title-only round](screenshots/3.6/round-1440.jpg) |

| Viewport | Lobby | Timed prompt | Deep Cut reveal |
| --- | --- | --- | --- |
| 320 × 640 | [Lobby](screenshots/3.6/lobby-320.jpg) | [Round](screenshots/3.6/round-320.jpg) | [Reveal](screenshots/3.6/reveal-320.jpg) |
| 390 × 844 | [Lobby](screenshots/3.6/lobby-390.jpg) | [Round](screenshots/3.6/round-390.jpg) | [Reveal](screenshots/3.6/reveal-390.jpg) |
| 768 × 1,024 | [Lobby](screenshots/3.6/lobby-768.jpg) | [Round](screenshots/3.6/round-768.jpg) | [Reveal](screenshots/3.6/reveal-768.jpg) |
| 1,024 × 768 | [Lobby](screenshots/3.6/lobby-1024.jpg) | [Round](screenshots/3.6/round-1024.jpg) | [Reveal](screenshots/3.6/reveal-1024.jpg) |
| 1,440 × 900 | [Lobby](screenshots/3.6/lobby-1440.jpg) | [Round](screenshots/3.6/round-1440.jpg) | [Reveal](screenshots/3.6/reveal-1440.jpg) |

Inspecting the first pass exposed a stranded footer link on the narrowest screen, a browser-default green distribution meter and unnecessary gaps around the rarest-answer text. The final pass tightened navigation and footer spacing, styled the meter, restored inline reading order and gave the standings semantic table headers. A close inspection of the band labels also led to a wider numeric column for exclusive upper bounds. Rarity ink contrast on the paper background ranges from 6.14:1 to 6.99:1. Browser checks cover input and reveal focus, Enter, Escape, reduced motion, absent poster requests before resolution and no horizontal page overflow at all five widths.

[Incorrect answer and poster fallback](screenshots/3.6/incorrect-320.jpg) · [Results](screenshots/3.6/results.jpg) · [Statistics](screenshots/3.6/statistics.jpg) · [Leaderboard](screenshots/3.6/leaderboard.jpg) · [Archive](screenshots/3.6/archive-320.jpg) · [Sign-in](screenshots/3.6/sign-in.jpg) · [Account settings](screenshots/3.6/account.jpg) · [Editorial desk](screenshots/3.6/editorial.jpg)

The primary added dependency is Recharts 3.11.3, dynamically imported for populated player statistics. Existing Tailwind, CVA, Lucide, Motion and local fonts serve the new screens. Shared source-owned Button, Input and Table primitives carry the product styling. The existing dialog and form behaviors remain native. No frontend dependency was removed. [Design system](design-system.md)

## Automated verification

| Check | Local evidence |
| --- | --- |
| Build and static analysis | Node 24.22.0, Next.js 16.4.6 production compilation, strict TypeScript and ESLint passed. |
| PGlite regression suite | 62 passed with both catalog and leaderboard scale flags enabled. The native lock-contention test runs on PostgreSQL. Mixed HTTP load is a separate run. |
| PostgreSQL 17.12 regression suite | 63 passed with both scale flags, including the native lock test. Mixed HTTP load runs separately. The suites use isolated schemas. |
| Playwright | All 18 Chrome tests passed on PGlite and all 18 passed on native PostgreSQL. Both runs used the private-staging crawler settings and a local production build. |
| Migration and reporting | Fresh install, repeat CLI migrations and upgrade fixtures passed on both engines. The original 619-point finish remained intact. All five integrity queries returned zero violations on the native browser database. The read-only beta report executed against that database. |
| Scoring and history | Coverage includes all six award labels, the two interpretations of a 100-point award, impossible scores and positive misses, seven Deep Cuts earning 700, rank ties across eras, a mixed-era average of 525, legacy practice, independent draft cuts and exact old/new share text. |
| Disclosure and interaction | Browser checks exercise prompt keys, absence of poster/portrait requests, post-commit reveals, failed posters, focus, low-time behavior, a lost response, a real timeout, cross-device recovery and progression through all seven rounds. |
| Concurrent reporting | Overlapping same-page reads share a fresh database snapshot. Tests cover per-viewer ranks, private archive totals, a request arriving during another read, failure recovery and 56,000 historical finishes. |

Reproduce the database checks with `CATALOG_SCALE_TEST=1 LEADERBOARD_SCALE_TEST=1 npm test`, optionally setting `TEST_DATABASE_URL` to a disposable native database. Run `PRIVATE_STAGING=1 PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` for the browser checks. Set `E2E_DATABASE_URL` to a separate disposable database or schema for the native browser pass. Set `MILESTONE_SCREENSHOTS=docs/screenshots/3.6` to reproduce the image set.

## Performance

The server computes rarity during draft preparation. Timed submissions still match against the frozen cast and write the published award. The open prompt reads only the title and year. A reveal reuses the committed submission’s snapshot. Read-side time sampling follows the player lock, while command processing retains the exclusive 25-second deadline, monotonic arrival credit and 1.5-second settlement bound.

An early 1,000-player distributed trial recorded 833 ms p95 for answers and up to 101 pending pool checkouts. Profiling identified repeated full-field rankings competing with commands. The release groups concurrent requests for the same standings or archive page into fresh reads, limits each batch to 128 viewers and returns only the requesting player’s private fields. It sums canonical awarded scores and the separately recorded ranking adjustments on the appropriate scale. Requests arriving during a read receive the next snapshot.

The final comparison uses the existing production HTTP harness, 2,000 synthetic players, 56,000 classic finishes, 392,000 historical submissions and a four-connection pool. Newly played editions use version 3. The early 833 ms trial used a different scoring-era mix and is excluded from the table. The previous release was built in a separate temporary checkout and rerun on the same PostgreSQL cluster. Both the synchronized burst and the 12-second distributed arrival profile exercise six cohort sizes. Each cell shows the 3.5 rerun followed by 3.6. All twelve release waves finished with zero request failures.

| Arrival profile | Players | Answer p95 (ms) | Overall p95 (ms) | Requests/s |
| --- | ---: | ---: | ---: | ---: |
| Distributed | 10 | 48 → 48 | 232 → 240 | 1 → 1 |
| Distributed | 50 | 53 → 49 | 60 → 56 | 6 → 6 |
| Distributed | 100 | 42 → 43 | 60 → 54 | 10 → 10 |
| Distributed | 250 | 43 → 42 | 55 → 52 | 25 → 25 |
| Distributed | 500 | 39 → 38 | 53 → 42 | 48 → 48 |
| Distributed | 1,000 | 39 → 40 | 44 → 52 | 94 → 94 |
| Burst | 10 | 69 → 73 | 309 → 313 | 44 → 44 |
| Burst | 50 | 204 → 256 | 370 → 377 | 143 → 143 |
| Burst | 100 | 394 → 368 | 661 → 631 | 161 → 172 |
| Burst | 250 | 1,404 → 879 | 2,528 → 1,930 | 142 → 187 |
| Burst | 500 | 1,551 → 1,556 | 3,682 → 3,437 | 194 → 210 |
| Burst | 1,000 | 2,814 → 2,791 | 7,041 → 6,425 | 202 → 221 |

All five 3.5 endpoint targets passed in every distributed cohort. At 1,000 distributed players, p95 was 15 ms for start, 40 ms for answer, 29 ms for advance, 53 ms for standings and 31 ms for statistics. The previously published 3.5 answer p95 was 42 ms. The same-host comparison above also shows slower individual cells, including 52 ms versus 44 ms overall at 1,000 distributed arrivals and 256 ms versus 204 ms for answers at 50 simultaneous arrivals. One wave per cell cannot distinguish small timing changes from run-to-run variation.

In the 1,000-player burst, 3.6 served 221 requests/s and cut overall p95 by 616 ms against the 3.5 rerun. Answer and advance still reached 2,791 ms and 2,786 ms, respectively. Peak pool depth was 544, checkout p95 was 1,031 ms and transaction p95 was 13 ms. The 500 ms gameplay target first failed at 250 synchronized players. Use a protected hosted workload and measured arrival limits before increasing admission. [Harness and endpoint targets](performance-report.md#measurement)

## Limitations and staging readiness

The local build is ready for a controlled private staging rehearsal. Milestone 3.6 ends with local verification. Hosted DNS, access protection, database pooling, provider callbacks, email delivery, backups and restore still require checks on the chosen infrastructure. Public launch remains on hold, including the synchronized-turnover capacity gate. [Launch checklist](launch-checklist.md) · [Private staging runbook](staging-setup.md)

The tier calibration uses a development catalog and modeled picks. The 0.23% expected Deep Cut pick rate needs comparison with real players, particularly for small casts and well-known cameos. Maximum-based normalization preserves historical awards and gives cross-era comparisons a consistent unit. Changes in difficulty and answer behavior can still affect those comparisons. [Beta measurement plan](beta-testing.md#measurement-and-calibration)

The visual and accessibility checks cover desktop Chrome at emulated viewport sizes, local fixture artwork and graceful poster failure. Real mobile browsers, screen readers, native sharing and production artwork still need participant verification. The load study covers one warm application instance on loopback. Hosted network delays, cold starts and sustained turnover remain unmeasured.
