ALTER TABLE anonymous_sessions ADD COLUMN expires_at timestamptz NOT NULL DEFAULT (now() + interval '365 days');
ALTER TABLE movies ADD COLUMN eligible boolean NOT NULL DEFAULT true;
ALTER TABLE movies ADD COLUMN curated boolean NOT NULL DEFAULT true;
INSERT INTO scoring_configurations VALUES (2,80);

CREATE TABLE catalog_reviews (
  movie_id integer PRIMARY KEY,
  checked_at timestamptz NOT NULL DEFAULT now(),
  reason text
);
CREATE INDEX catalog_review_age ON catalog_reviews(checked_at, movie_id);
CREATE TABLE catalog_pages (
  stream text PRIMARY KEY, next_page integer NOT NULL, exhausted boolean NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE person_metadata (
  actor_id integer PRIMARY KEY, aliases text[] NOT NULL, checked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE player_submissions ADD CONSTRAINT consistent_outcome
  CHECK ((outcome='correct' AND actor_id IS NOT NULL AND points>=100)
      OR (outcome<>'correct' AND actor_id IS NULL AND points=0));
CREATE TABLE catalog_changes (
  singleton boolean PRIMARY KEY CHECK(singleton),
  day date NOT NULL, next_page integer NOT NULL
);
