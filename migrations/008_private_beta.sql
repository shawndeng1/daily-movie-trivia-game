CREATE TABLE beta_participants (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  first_day date NOT NULL
);
CREATE TABLE beta_shares (
  game_id uuid PRIMARY KEY REFERENCES game_sessions(id) ON DELETE CASCADE
);
CREATE VIEW beta_games AS
  SELECT g.* FROM official_games g JOIN beta_participants b ON b.user_id=g.user_id
  JOIN users u ON u.id=g.user_id
  WHERE g.day>=b.first_day AND NOT EXISTS (
    SELECT 1 FROM editorial_roles e WHERE e.account_id=u.account_id
  );
