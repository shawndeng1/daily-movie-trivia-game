CREATE TABLE command_limits (session_id uuid PRIMARY KEY REFERENCES anonymous_sessions(id), window_start timestamptz NOT NULL, attempts integer NOT NULL);
