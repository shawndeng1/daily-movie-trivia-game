CREATE TABLE editorial_roles (
  account_id text PRIMARY KEY REFERENCES auth_user(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('editor','administrator'))
);
CREATE TABLE edition_drafts (
  day date PRIMARY KEY,
  rounds jsonb NOT NULL CHECK (jsonb_array_length(rounds)=7),
  scheduled jsonb NOT NULL CHECK (jsonb_array_length(scheduled)=7),
  revision integer NOT NULL DEFAULT 1,
  edited boolean NOT NULL DEFAULT false
);
CREATE TABLE movie_edits (movie_id int PRIMARY KEY REFERENCES movies(id), title text NOT NULL, tier int NOT NULL CHECK(tier BETWEEN 1 AND 7));
CREATE TABLE actor_edits (actor_id int PRIMARY KEY REFERENCES actors(id), name text NOT NULL, aliases text[] NOT NULL);
CREATE TABLE credit_edits (movie_id int REFERENCES movies(id), actor_id int REFERENCES actors(id), character_name text, PRIMARY KEY(movie_id,actor_id));
CREATE TABLE review_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  round smallint NOT NULL CHECK(round BETWEEN 1 AND 7),
  note text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','upheld','dismissed','appealed')),
  resolution text, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(game_id, round)
);
CREATE TABLE ranking_adjustments (
  game_id uuid PRIMARY KEY REFERENCES game_sessions(id) ON DELETE CASCADE,
  delta integer NOT NULL CHECK(delta BETWEEN -7000 AND 7000)
);
CREATE VIEW ranked_games AS SELECT g.*, g.total+coalesce(a.delta,0) AS ranked_total
  FROM official_games g LEFT JOIN ranking_adjustments a ON a.game_id=g.id WHERE g.finished_at IS NOT NULL;
CREATE TABLE editorial_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
  operator text NOT NULL, action text NOT NULL, target text NOT NULL, reason text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_by_target ON editorial_audit(target, at);
CREATE INDEX grant_expiry ON anonymous_sessions(expires_at);
CREATE INDEX throttle_age ON auth_throttle(window_start);
CREATE INDEX verification_expiry ON auth_verification("expiresAt");
ALTER TABLE command_limits DROP CONSTRAINT command_limits_session_id_fkey;
ALTER TABLE command_limits ADD FOREIGN KEY(session_id) REFERENCES anonymous_sessions(id) ON DELETE CASCADE;
CREATE TABLE job_status (
  name text PRIMARY KEY, run_id uuid, started_at timestamptz, completed_at timestamptz,
  state text NOT NULL DEFAULT 'idle', enabled boolean NOT NULL DEFAULT true
);
INSERT INTO job_status(name) VALUES ('daily'),('catalog'),('retention');
CREATE INDEX finished_player_days ON game_sessions(user_id,day DESC) WHERE mode='official' AND NOT superseded AND finished_at IS NOT NULL;
CREATE VIEW editorial_cast AS
 SELECT c.movie_id,c.actor_id,coalesce(e.character_name,c.character_name) AS character_name,c.billing
 FROM movie_cast c LEFT JOIN credit_edits e USING(movie_id,actor_id)
 WHERE e.actor_id IS NULL OR e.character_name IS NOT NULL
 UNION ALL SELECT e.movie_id,e.actor_id,e.character_name,999 FROM credit_edits e
 WHERE e.character_name IS NOT NULL AND NOT EXISTS(SELECT 1 FROM movie_cast c WHERE (c.movie_id,c.actor_id)=(e.movie_id,e.actor_id));
CREATE TABLE operational_errors (area text PRIMARY KEY, last_seen timestamptz NOT NULL, request_id uuid NOT NULL, occurrences bigint NOT NULL);
ALTER TABLE users ADD COLUMN unclaimed_since timestamptz;
ALTER TABLE review_cases ADD COLUMN appealed boolean NOT NULL DEFAULT false;
ALTER TABLE review_cases ADD COLUMN appeal_note text;
ALTER TABLE review_cases ADD COLUMN resolved_at timestamptz;
