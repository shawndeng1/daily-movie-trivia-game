# Gameplay latency and timer fairness

The December 3, 2026 release repeated both workload profiles against the six-tier scoring model and a same-host 3.5 reference. At 1,000 players, answer p95 measured 40 ms for distributed arrivals and 2,791 ms for synchronized arrivals. The tables below record the December 2 milestone. [Milestone 3.6 comparison at all six cohort sizes](milestone-3.6.md#performance)

On December 2, 2026, the production Next.js server and native PostgreSQL 17.12 met all five provisional endpoint targets on loopback in the distributed workload at every tested cohort size. At 1,000 virtual players the answer p95 was **42 ms**. When all 1,000 started together it was **2,891 ms**. That burst exceeds the processing-credit window. Keep hosted capacity and timer fairness under overload open as launch gates.

## Measurement

Node 24.22.0, Next.js 16.4.6, one warm application process, four native pool connections, a separate load-generator process and a disposable PostgreSQL schema ran on one workstation. A fresh app process took 676–729 ms to its first successful schema health response in the two release runs. This excludes a managed cold database, cross-region transit and time to first playable challenge.

Both profiles populated 2,000 synthetic players, 56,000 prior finishes and 392,000 submissions. Six waves used disjoint signed identities. Approximately 35% started and answered round one, 10% resolved and advanced rounds six or seven, 5% signed in by password and opened the game, 20% read all-time standings page 50, 20% opened statistics and 10% read the archive. At 10 players rounding changes the proportions. Errors include rejected HTTP responses, network failures and a nominally successful answer that failed to score as correct.

**Burst** releases all virtual players together with immediate follow-ups. **Distributed** spaces initial arrivals across 12 seconds and gives starters/finishers a reproducible 0.5–4 second think time. This models overlapping player sessions, with fewer requests simultaneously in flight than the cohort size. The distributed throughput includes those pauses. These are one-wave measurements per cell using independently generated fixture lineups. Tail estimates at low counts are particularly noisy. No full-session arrival distribution from genuine players exists yet.

## Before and after

Milestone 3 reported 1,500 requests, zero errors, 163 requests/s, 5,628 ms overall p95 and 4,500 ms answer p95 in its 1,000-player loopback burst. Its resource readings covered the generator. We reran the previous production code using the new profiles and server-side instrumentation. The revised fixture also exercises a mid-game advance in half the final-round path, so that comparison controls the workload more closely than the historical numbers.

| Profile | Players | Overall p95 before → after (ms) | Answer p95 before → after (ms) | Requests/s before → after |
| --- | ---: | ---: | ---: | ---: |
| Burst | 10 | 328 → 312 | 75 → 62 | 41 → 42 |
| Burst | 50 | 464 → 381 | 243 → 217 | 115 → 131 |
| Burst | 100 | 809 → 695 | 459 → 382 | 129 → 158 |
| Burst | 250 | 1,902 → 2,102 | 1,109 → 1,001 | 138 → 173 |
| Burst | 500 | 3,372 → 3,734 | 1,984 → 1,634 | 155 → 193 |
| Burst | 1,000 | 6,491 → 7,380 | 3,999 → 2,891 | 158 → 192 |
| Distributed | 10 | 243 → 239 | 55 → 52 | 1 → 1 |
| Distributed | 50 | 104 → 67 | 47 → 52 | 6 → 6 |
| Distributed | 100 | 95 → 63 | 46 → 45 | 10 → 10 |
| Distributed | 250 | 87 → 58 | 41 → 43 | 25 → 25 |
| Distributed | 500 | 84 → 45 | 40 → 41 | 48 → 48 |
| Distributed | 1,000 | 97 → 48 | 96 → 42 | 94 → 94 |

At 1,000 synchronized clients, answer p95 fell 28% against the same-harness rerun and 36% against reported M3. Overall p95 rose from 6,491 to 7,380 ms against that rerun. The bounded report queue shifts waiting to standings, statistics and archives. Their tail cost matters for turnover and admission planning.

## Release measurements

| Profile | Players | Requests | Errors | Requests/s | p50 ms | p95 ms | p99 ms | App CPU % | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Burst | 10 | 15 | 0 | 42 | 228 | 312 | 312 | 129 | 175 |
| Burst | 50 | 75 | 0 | 131 | 244 | 381 | 425 | 171 | 218 |
| Burst | 100 | 150 | 0 | 158 | 416 | 695 | 698 | 159 | 274 |
| Burst | 250 | 375 | 0 | 173 | 988 | 2,102 | 2,126 | 166 | 376 |
| Burst | 500 | 750 | 0 | 193 | 1,624 | 3,734 | 3,823 | 160 | 513 |
| Burst | 1,000 | 1,500 | 0 | 192 | 2,966 | 7,380 | 7,665 | 149 | 617 |
| Distributed | 10 | 15 | 0 | 1 | 43 | 239 | 239 | 8 | 180 |
| Distributed | 50 | 75 | 0 | 6 | 30 | 67 | 115 | 15 | 180 |
| Distributed | 100 | 150 | 0 | 10 | 29 | 63 | 117 | 19 | 179 |
| Distributed | 250 | 375 | 0 | 25 | 25 | 58 | 107 | 35 | 213 |
| Distributed | 500 | 750 | 0 | 48 | 19 | 45 | 104 | 48 | 269 |
| Distributed | 1,000 | 1,500 | 0 | 94 | 22 | 48 | 90 | 79 | 274 |

App CPU is user plus system time divided by wall time. 100% equals one fully occupied core. RSS is sampled in the Next.js child, including native memory and warm heaps. PostgreSQL CPU and total machine memory are outside those figures. Zero errors in all twelve release waves gives a measured 0% error rate.

| Profile | Players | Answer | Advance | Start | Leaderboard | Statistics |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Burst | 10 | 62 | 49 | 242 | 258 | 258 |
| Burst | 50 | 217 | 203 | 347 | 260 | 381 |
| Burst | 100 | 382 | 366 | 606 | 452 | 698 |
| Burst | 250 | 1,001 | 997 | 993 | 2,126 | 2,115 |
| Burst | 500 | 1,634 | 1,631 | 1,649 | 3,778 | 3,824 |
| Burst | 1000 | 2,891 | 2,888 | 3,056 | 7,565 | 7,668 |
| Distributed | 10 | 52 | 32 | 35 | 86 | 42 |
| Distributed | 50 | 52 | 35 | 32 | 67 | 32 |
| Distributed | 100 | 45 | 32 | 30 | 70 | 30 |
| Distributed | 250 | 43 | 29 | 25 | 59 | 31 |
| Distributed | 500 | 41 | 31 | 21 | 49 | 19 |
| Distributed | 1000 | 42 | 29 | 17 | 51 | 35 |

All entries above are p95 milliseconds. Acceptance is <500 for answer and advance, <1,000 for start, standings and statistics. Start means opening a game against an already prepared daily edition. Record cold first-play and missing-edition fallback separately on hosting.

| Profile | Players | Peak busy / 4 | Peak waiting | Checkout p95 ms | Transaction p95 ms | Event loop p95 ms | Peak DB lock waiters / samples |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Burst | 10 | 4 | 6 | 27 | 25 | 29.5 | 0 / 7 |
| Burst | 50 | 4 | 46 | 82 | 18 | 13.8 | 0 / 11 |
| Burst | 100 | 4 | 94 | 150 | 18 | 14.9 | 0 / 18 |
| Burst | 250 | 4 | 169 | 338 | 14 | 12.7 | 0 / 42 |
| Burst | 500 | 4 | 294 | 598 | 13 | 11.3 | 0 / 75 |
| Burst | 1000 | 4 | 544 | 871 | 14 | 11.4 | 2 / 148 |
| Distributed | 10 | 1 | 0 | 0 | 22 | 11.4 | 0 / 212 |
| Distributed | 50 | 3 | 0 | 0 | 18 | 11.4 | 0 / 256 |
| Distributed | 100 | 3 | 0 | 0 | 17 | 11.5 | 0 / 286 |
| Distributed | 250 | 3 | 0 | 0 | 17 | 11.7 | 0 / 297 |
| Distributed | 500 | 4 | 0 | 0 | 14 | 11.4 | 0 / 308 |
| Distributed | 1000 | 4 | 4 | 1 | 17 | 11.3 | 0 / 317 |

## Where time went

- Pool acquire spans include driver checkout/connection establishment. Transaction timing spans issuance of BEGIN to issuance of COMMIT/ROLLBACK on the same client. Queue/occupancy and RSS are sampled every 20 ms. Native lock waiters are sampled via a separate connection every 50 ms. Event-loop delay uses a 10 ms-resolution histogram. Short waits can escape the samplers.
- At 1,000 burst clients before the changes, the four connections had up to 996 waiting, checkout p95 1,971 ms, transaction p95 21 ms, loop p95 12.1 ms and at most one lock waiter. In the release burst checkout was 871 ms, transactions 14 ms and at most two DB waiters. Multiple pool visits per request, shared CPU and record aggregation account for much of the queue. Row locking and name matching alone do not explain a multi-second tail.
- After the distributed waves, actual read statements replayed with `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` took 30.98 ms for all-time standings (scan/hash aggregate, two ranking windows and sort over the historical field), 7.72 ms for archive counts (indexed per edition), 3.70 ms for personal history (finished-player and official-score indexes), and 0.45 ms for the statistics summary. The four detailed stats statements took 0.03–0.47 ms each. Each standing request formerly repeated the full all-time aggregation even for the same page.
- The representative guest grant/user join took 0.017 ms via primary keys. A token/expiry lookup on the small fixture auth-session table took 0.046 ms. These exclude Better Auth and password hashing. At 1,000 distributed clients, the full password sign-in p95 was 110 ms. Guest-only requests skip Better Auth. Established accounts now skip the linking transaction after a live session lookup when no guest grant needs merging.
- A 1,400-iteration microbenchmark over the seven frozen fixture casts measured exact-name match p95 0.201 ms and recalculating cold-start weights p95 0.025 ms. Official submissions read frozen points. Score generation executes during publication. This sample does not characterize every transliterated or ambiguous input.
- Requests for the same leaderboard window arriving within 5 ms share one ranking query, up to 128 viewers per batch. Each response filters its own personal row. Historical adjustments and publication remain visible to new queries. Each instance admits up to 12 report requests per configured connection before queuing additional report GETs. Timed commands bypass this queue. A trial admitting only eight reports total produced 9,014 ms overall burst p95 at 1,000. Release tuning admits 48 at the default pool size.
- A separate 12-connection trial at 1,000 burst clients reached 205 requests/s, 7,102 ms overall p95 and 3,114 ms answer p95, with nine sampled DB lock waiters and 42 ms transaction p95. Increasing connections alone gave slower timed answers than the four-connection release. The default remains four. Compare actual backend limits and replica counts on staging before tuning.
- Timed views skip unused reveal aggregations. The state carries a database clock sample advanced by observed monotonic server time through response assembly. A client estimates return transit from round-trip time minus the server processing span. This synchronization cannot account exactly for asymmetric network delay.

## Deadline policy and limits

The deadline is the original database timestamp set at start or advance. Input must arrive in full in a size-limited JSON body. A monotonic timestamp from that server process accompanies the command through authentication, rate limiting and pool/row waits. After acquiring the player and game locks the service samples elapsed time before querying the database clock. Only inputs received during that specific round can be accepted before expiry. At UTC rollover, the same bounded arrival check lets a pre-midnight answer settle for its original edition. Late input and attempts to advance the old edition are rejected. The maximum credit is 1,500 ms. Arrival exactly at the deadline is late. No client-supplied header, date, clock or timestamp contributes.

During settlement, the clock displays zero and input closes. Reads and late commands allow time for an already-arrived answer to finish. A subsequent timeout records zero once settlement ends. A duplicate cannot overwrite the submission. Clients reconcile failed responses by reading game state and resynchronize on reconnect, visibility change and reload. The same absolute deadline applies on another device. Time before the handler receives the complete body, server stalls longer than the bound and upstream proxy queuing can still cost a player a legitimate answer. These are reasons to limit admission while burst latency exceeds the bound.

Boundary regressions cover 1 ms before, exactly at and 1 ms after the cutoff with injected delays of 0, 1, 400 and 1,498 ms, pre-round input and exhaustion of the credit window. The native test holds a player lock for 650 ms across a deadline 400 ms away, confirms the credited answer, checks duplicate rejection and checks that a later command with fabricated clock fields times out. Chrome also loses a response after an accepted answer, resumes on the original timeline and completes all seven rounds. A separate production HTTP probe scheduled correct answers 75 ms before, at, and 75 ms after deadline while 10 or 1,000 burst players were active. Actual client send offsets were −74/+2/+75 ms and −75/+1/+75 ms respectively. Both early answers scored correctly. Each later answer received 409 during settlement and ultimately recorded timeout. Exact equality is exercised by the deterministic test. Client dispatch time and complete body arrival can differ. Repeat the extra probe with `MIXED_DEADLINES=1`. The reported timing matrices exclude the additional probes.

## Reproduction and hosted gate

Use Node 24, the locked dependencies, a fresh production build, and a disposable native PostgreSQL database. The benchmark starts its server on loopback port 3118 and removes its own schema. It cannot be pointed at a live beta database to measure a hosted deployment.

```sh
npm run build
TEST_DATABASE_URL="$DISPOSABLE_PG" MIXED_HTTP=1 npm run test:load
TEST_DATABASE_URL="$DISPOSABLE_PG" MIXED_HTTP=1 MIXED_TRAFFIC=distributed MIXED_PLANS=1 npm run test:load
TEST_DATABASE_URL="$DISPOSABLE_PG" MIXED_HTTP=1 DATABASE_POOL_MAX=12 npm run test:load
```

For hosted acceptance, use a second protected load-only project/database with the same region, runtime, pooler and release as private beta. Run an external HTTP client through normal ingress with automation protection headers. Prepare separate synthetic identities and realistic history, then replay the route mix and pacing above at all six sizes. Measure account and guest traffic, cold and warm starts, normal mobile networks and UTC rollover. Add repeated full seven-round sessions with realistic think times and a 15-minute steady period. Verify accepted outcomes and duplicate behavior as well as response codes. Compare client percentiles, function CPU/memory, pooler waits/limits and database locks using aligned UTC intervals. Repeat borderline cells at least three times. Stop enrollment at the last passing distributed cohort and separately rehearse the expected turnover surge. Attach results and a dated owner decision before marking the hosted gate passed.
