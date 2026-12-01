CREATE TABLE auth_user (
  id text PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL, "emailVerified" boolean NOT NULL,
  image text, "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL
);
CREATE TABLE auth_account (
  id text PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE, password text,
  "accessToken" text, "refreshToken" text, "idToken" text, scope text,
  "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz,
  "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL, UNIQUE ("providerId","accountId")
);
CREATE INDEX auth_account_owner ON auth_account("userId");
CREATE TABLE auth_session (
  id text PRIMARY KEY, token text UNIQUE NOT NULL, "userId" text NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE,
  "expiresAt" timestamptz NOT NULL, "ipAddress" text, "userAgent" text, "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL
);
CREATE INDEX auth_session_owner ON auth_session("userId");
CREATE TABLE auth_verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL, "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL, "updatedAt" timestamptz NOT NULL
);
CREATE INDEX auth_verification_lookup ON auth_verification(identifier);
CREATE TABLE auth_throttle (key text PRIMARY KEY, window_start timestamptz NOT NULL, attempts integer NOT NULL);
ALTER TABLE users ADD COLUMN account_id text UNIQUE REFERENCES auth_user(id);
ALTER TABLE users ADD COLUMN public_alias text;
UPDATE users SET public_alias=display_name;
ALTER TABLE users ADD COLUMN publish_name boolean NOT NULL DEFAULT false;
ALTER TABLE game_sessions ADD COLUMN mode text NOT NULL DEFAULT 'official' CHECK(mode IN ('official','practice'));
ALTER TABLE game_sessions ADD COLUMN superseded boolean NOT NULL DEFAULT false;
ALTER TABLE game_sessions ADD COLUMN started_at timestamptz;
UPDATE game_sessions g SET started_at=coalesce((SELECT min(s.submitted_at) FROM player_submissions s WHERE s.game_id=g.id),deadline-interval '25 seconds');
ALTER TABLE game_sessions ALTER COLUMN started_at SET DEFAULT clock_timestamp();
ALTER TABLE game_sessions ALTER COLUMN started_at SET NOT NULL;
ALTER TABLE game_sessions DROP CONSTRAINT game_sessions_user_id_day_key;
CREATE UNIQUE INDEX one_current_attempt ON game_sessions(user_id,day,mode) WHERE NOT superseded;
CREATE INDEX official_day_scores ON game_sessions(day,total DESC) WHERE mode='official' AND NOT superseded AND finished_at IS NOT NULL;
CREATE VIEW official_games AS SELECT * FROM game_sessions WHERE mode='official' AND NOT superseded;
CREATE VIEW official_submissions AS SELECT s.* FROM player_submissions s JOIN official_games g ON s.game_id=g.id;
CREATE OR REPLACE VIEW player_statistics AS SELECT user_id,count(*)::int AS games,max(total) AS best,
  round(avg(total))::int AS average FROM official_games WHERE finished_at IS NOT NULL GROUP BY user_id;
CREATE TABLE account_command_limits (user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, window_start timestamptz NOT NULL, attempts integer NOT NULL);
