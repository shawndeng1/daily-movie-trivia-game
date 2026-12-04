ALTER TABLE scoring_configurations ADD COLUMN round_max integer NOT NULL DEFAULT 1000 CHECK(round_max IN (100,1000));
--> statement-breakpoint
INSERT INTO scoring_configurations(version,prior_strength,round_max) VALUES (3,80,100);
--> statement-breakpoint
ALTER TABLE edition_drafts ADD COLUMN scoring_version integer NOT NULL DEFAULT 2 REFERENCES scoring_configurations(version);
--> statement-breakpoint
ALTER TABLE edition_drafts ALTER COLUMN scoring_version SET DEFAULT 3;
--> statement-breakpoint
CREATE VIEW edition_scales AS SELECT day,scoring_version,round_max,1000/round_max AS factor
  FROM daily_challenges JOIN scoring_configurations ON version=scoring_version;
--> statement-breakpoint
ALTER TABLE player_submissions DROP CONSTRAINT consistent_outcome;
--> statement-breakpoint
ALTER TABLE player_submissions ADD CONSTRAINT consistent_outcome CHECK (
  (outcome='correct' AND actor_id IS NOT NULL AND points>0) OR
  (outcome<>'correct' AND actor_id IS NULL AND points=0));
--> statement-breakpoint
CREATE FUNCTION valid_cast_award(version integer, points integer) RETURNS boolean
LANGUAGE SQL IMMUTABLE STRICT AS $$
  SELECT CASE WHEN version=3 THEN points IN (10,15,30,60,85,100) ELSE points BETWEEN 100 AND 1000 END
$$;
--> statement-breakpoint
CREATE FUNCTION check_cast_award() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT valid_cast_award((SELECT scoring_version FROM daily_challenges WHERE day=NEW.day), NEW.points) THEN
    RAISE EXCEPTION 'Invalid award for scoring version' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER check_award BEFORE INSERT ON player_submissions FOR EACH ROW WHEN (NEW.outcome='correct') EXECUTE FUNCTION check_cast_award();
--> statement-breakpoint
CREATE FUNCTION check_frozen_awards() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v integer := (SELECT scoring_version FROM daily_challenges WHERE day=NEW.day);
BEGIN
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.snapshot->'cast') a
      WHERE valid_cast_award(v,(a->>'points')::integer) IS NOT TRUE) THEN
    RAISE EXCEPTION 'Invalid frozen award' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER check_frozen_awards BEFORE INSERT ON challenge_questions FOR EACH ROW EXECUTE FUNCTION check_frozen_awards();
--> statement-breakpoint
CREATE FUNCTION check_daily_maximum() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.total > (SELECT 7*round_max FROM edition_scales WHERE day=NEW.day) THEN
    RAISE EXCEPTION 'Score exceeds edition maximum' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER check_daily_maximum BEFORE INSERT OR UPDATE OF total,day ON game_sessions FOR EACH ROW WHEN (NEW.total>700) EXECUTE FUNCTION check_daily_maximum();
--> statement-breakpoint
CREATE OR REPLACE VIEW player_statistics AS SELECT user_id,count(*)::int AS games,
  round(max(total*factor)/10.0,1)::int AS best,round(avg(total*factor)/10)::int AS average
  FROM official_games JOIN edition_scales USING(day) WHERE finished_at IS NOT NULL GROUP BY user_id;
