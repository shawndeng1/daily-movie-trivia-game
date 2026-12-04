# Cast Call architecture and implementation plan

## Delivery sequence

1. Initialize a strict TypeScript Next.js application, migration runner, normalized catalog and deterministic development seed.
2. Import movie and person credits through interchangeable local and TMDB providers. Freeze seven increasingly difficult rounds and their scoring data into a daily edition.
3. Implement the server-owned play, reveal, advance and results states with transactional writes, anonymous identity, immutable scores and an absolute deadline.
4. Build the responsive cinema-themed lobby, gameplay, historical results, score sharing and views backed by completed games.
5. Exercise database migrations, unit and integration tests, browser playthroughs, lint, type checking and a production build.

Milestone 1 delivers the playable game. Milestone 2 expands identity and long-term engagement. Milestone 3 adds editorial administration and production operations.

## Runtime boundaries

React renders the current screen. Next.js route handlers validate commands and derive identity from an HttpOnly signed cookie. The game service owns timing, transitions, scoring and disclosure. The open prompt includes only the current film title and year. Resolution unlocks that film’s poster and performer information. Completion unlocks the seven-film breakdown. SQL transactions serialize commands for a game and unique keys constrain each player to one official session per UTC day.

PostgreSQL is the deployment store. Local single-process development uses a persistent PGlite database when DATABASE_URL is absent. Both run the same SQL migrations and server queries through Drizzle. The local mode requires no network, Docker daemon or API credentials after dependency installation.

## Publication and scoring

A UTC date owns one frozen edition. A player request prepares today's edition if needed. The job publishes today and prepares validated drafts for the next 30 UTC dates. Administrators can freeze a reviewed future revision before turnover. Publication and catalog writes coordinate through database advisory locks. A transaction publishes all seven rounds together.

For new editions the model estimates the probability of naming any credited performer in 25 seconds. It uses vote breadth, recognition of the principal cast, sustained audience interest in older films, franchise and editorial recognition, and capped current popularity. Prior completed UTC days contribute film-level correct and resolved attempts with 80 prior observations. Candidates are sorted by estimated success and divided into seven descending bands. The picker penalizes recent repeats and repeated genres, franchises, countries and decades. Production uses private randomness when generating a lineup. Simulations use reproducible seeds.

Scoring version 3 maps the 80-pick smoothed actor distribution to six discrete awards. An absolute probability threshold and a within-cast rank threshold protect higher awards across cast sizes. The daily maximum is 700. Version 1 and 2 editions retain their frozen classic awards, 7,000-point ceiling and share format. All-time comparisons normalize each finish to its fraction of the available maximum. Official results and practice read the stored award. Live reveal percentages require ten resolved attempts. [Boundaries and validation](milestone-3.6.md#scoring-and-calibration)

Run `npm run simulate -- 14` to preview fourteen fixture editions and compare score percentiles for casual and enthusiast populations. Add `--films` after the day count for per-film distributions. The development CLI uses local catalog data and never reads or publishes official editions.

## Privacy and scope

Guest games belong to a signed browser session. Optional Better Auth accounts can claim that history and supply a common player identity on multiple devices. The game service reads the authenticated account or valid guest grant from the request. Competitive queries use canonical official games. Archival practice uses the original frozen questions and a separate attempt per player and edition. The Milestone 2 report documents the full ownership and retention rules. [Account and game architecture](milestone-2.md)

## Milestone 2 implementation plan

1. **Optional accounts.** Link an authenticated account to the existing player ID. Keep guest play available. Test interrupted sign-in, session renewal, logout and revocation before introducing cross-device play.
2. **Cross-device continuation.** Resolve identity links transactionally. For a day with an existing official result, retain the published submission and its points. For competing in-progress games, choose one canonical game under lock and carry its original deadline forward. Specify the player-visible collision behavior before the migration. Test simultaneous linking and repeated callbacks.
3. **Long-term statistics.** Derive account history, streaks, accuracy and rarity trends from immutable submissions. Paginate history and measure leaderboard queries with representative volumes. Compare account aggregates with the pre-link guest records.
4. **Privacy and rollout.** Implement account export, deletion and session revocation. Specify the treatment of anonymous aggregate counts and published rankings. Rehearse migration and rollback on an anonymized database, then stage rollout with checks for duplicate official results and score drift.

Before public catalog activation, populate a staging database with TMDB credentials, review its country, decade and genre distributions, and measure first-import duration. Calibrate modeled difficulty against observed round completion once real play data is available. Those checks can use the existing game and simulator.

## Milestone 3 implementation plan

The sequence and acceptance checks are in the [Milestone 3 plan](milestone-2.md#milestone-3-implementation-plan). The implemented editorial, security and operations boundaries and their measured results are in the [production readiness report](milestone-3.md).
