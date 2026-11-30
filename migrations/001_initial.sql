CREATE TABLE users (
  id uuid PRIMARY KEY, display_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE anonymous_sessions (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE movies (
  id integer PRIMARY KEY, title text NOT NULL, original_title text NOT NULL, release_year integer NOT NULL,
  poster text NOT NULL, genres text[] NOT NULL, country text NOT NULL, tier smallint NOT NULL CHECK(tier BETWEEN 1 AND 7),
  popularity double precision NOT NULL, votes integer NOT NULL, franchise text, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX movies_tier ON movies(tier);
CREATE TABLE actors (id integer PRIMARY KEY, name text NOT NULL, popularity double precision NOT NULL, photo text);
CREATE TABLE actor_aliases (actor_id integer REFERENCES actors(id), alias text NOT NULL, PRIMARY KEY(actor_id, alias));
CREATE TABLE movie_cast (
  movie_id integer REFERENCES movies(id), actor_id integer REFERENCES actors(id), character_name text NOT NULL,
  billing integer NOT NULL, PRIMARY KEY(movie_id,actor_id)
);
CREATE TABLE scoring_configurations (version integer PRIMARY KEY, prior_strength integer NOT NULL CHECK(prior_strength > 0));
INSERT INTO scoring_configurations VALUES (1,40);
CREATE TABLE daily_challenges (
  day date PRIMARY KEY, scoring_version integer NOT NULL REFERENCES scoring_configurations(version),
  frozen_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE challenge_questions (
  day date REFERENCES daily_challenges(day), round smallint CHECK(round BETWEEN 1 AND 7),
  movie_id integer NOT NULL REFERENCES movies(id), snapshot jsonb NOT NULL, PRIMARY KEY(day, round), UNIQUE(day, movie_id)
);
CREATE INDEX question_repeats ON challenge_questions(movie_id,day);
CREATE TABLE game_sessions (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), day date NOT NULL REFERENCES daily_challenges(day),
  round smallint NOT NULL CHECK(round BETWEEN 1 AND 7), phase text NOT NULL CHECK(phase IN ('play','reveal','results')),
  deadline timestamptz NOT NULL, total integer NOT NULL DEFAULT 0 CHECK(total BETWEEN 0 AND 7000), finished_at timestamptz,
  UNIQUE(user_id,day), UNIQUE(id,day)
);
CREATE INDEX rankings ON game_sessions(day,total DESC) WHERE finished_at IS NOT NULL;
CREATE TABLE player_submissions (
  game_id uuid NOT NULL, day date NOT NULL, round smallint NOT NULL,
  actor_id integer REFERENCES actors(id), outcome text NOT NULL CHECK(outcome IN ('correct','incorrect','skip','timeout')),
  points integer NOT NULL CHECK(points BETWEEN 0 AND 1000), submitted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(game_id,round), FOREIGN KEY(game_id,day) REFERENCES game_sessions(id,day),
  FOREIGN KEY(day,round) REFERENCES challenge_questions(day,round)
);
CREATE TABLE answer_distributions (
  day date NOT NULL, round smallint NOT NULL, actor_id integer NOT NULL REFERENCES actors(id),
  count integer NOT NULL DEFAULT 0, PRIMARY KEY(day,round,actor_id), FOREIGN KEY(day,round) REFERENCES challenge_questions(day,round)
);
CREATE VIEW player_statistics AS SELECT user_id, count(*)::int AS games, max(total) AS best,
  round(avg(total))::int AS average FROM game_sessions WHERE finished_at IS NOT NULL GROUP BY user_id;
