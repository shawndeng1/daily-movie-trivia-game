# Cast Call architecture and implementation plan

## Delivery sequence

1. Initialize a strict TypeScript Next.js application, migration runner, normalized catalog and deterministic development seed.
2. Import movie and person credits through interchangeable local and TMDB providers. Freeze seven increasingly difficult rounds and their scoring data into a daily edition.
3. Implement the server-owned play, reveal, advance and results states with transactional writes, anonymous identity, immutable scores and an absolute deadline.
4. Build the responsive cinema-themed lobby, gameplay, historical results, score sharing and views backed by completed games.
5. Exercise database migrations, unit and integration tests, browser playthroughs, lint, type checking and a production build.

Milestone 1 delivers the playable game. Milestone 2 expands identity and long-term engagement. Milestone 3 adds editorial administration and production operations.

## Runtime boundaries

React renders the current screen. Next.js route handlers validate commands and derive identity from an HttpOnly signed cookie. The game service owns timing, transitions, scoring and disclosure. Only the active film is returned until the player finishes. SQL transactions serialize commands for a game and unique keys constrain each player to one official session per UTC day.

PostgreSQL is the deployment store. Local single-process development uses a persistent PGlite database when DATABASE_URL is absent. Both run the same SQL migrations and server queries through Drizzle. The local mode requires no network, Docker daemon or API credentials after dependency installation.

## Publication and scoring

Daily editions are keyed by UTC date. A scheduled job prepares future dates. On a fresh installation the bootstrap path also prepares the current edition. A deterministic selection ranks eligible films within editorial tiers and penalizes recent use and repeated genres, decades, countries and franchises. Edition rows preserve the film, credited names, aliases, characters and points as an immutable snapshot, independent of later catalog updates.

A normalized billing/popularity prior is combined with historical valid-answer counts using 40 prior observations. Version 1 maps the smoothed probability to 100–1,000 points. The observed fraction uses the actor’s correct guesses divided by all resolved attempts for that film. Today's observations contribute to later editions only. Live percentages use all resolved attempts and are withheld below 10 attempts.

## Privacy and scope

The official identity is a random browser cookie. Clearing cookies creates a new identity. No email, raw IP address or external analytics is needed for the MVP. Optional accounts, cross-device merging and the protected editorial dashboard belong to later milestones.
