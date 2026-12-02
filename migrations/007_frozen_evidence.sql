CREATE FUNCTION reject_frozen_change() RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  RAISE EXCEPTION 'Published evidence is immutable';
END
$body$;
--> statement-breakpoint
CREATE TRIGGER immutable_edition BEFORE UPDATE OR DELETE ON daily_challenges FOR EACH ROW EXECUTE FUNCTION reject_frozen_change();
--> statement-breakpoint
CREATE TRIGGER immutable_question BEFORE UPDATE OR DELETE ON challenge_questions FOR EACH ROW EXECUTE FUNCTION reject_frozen_change();
--> statement-breakpoint
CREATE TRIGGER immutable_weights BEFORE UPDATE OR DELETE ON scoring_configurations FOR EACH ROW EXECUTE FUNCTION reject_frozen_change();
--> statement-breakpoint
CREATE TRIGGER immutable_submission BEFORE UPDATE ON player_submissions FOR EACH ROW EXECUTE FUNCTION reject_frozen_change();
--> statement-breakpoint
CREATE TRIGGER immutable_finish BEFORE UPDATE ON game_sessions FOR EACH ROW
WHEN (OLD.finished_at IS NOT NULL AND (OLD.total, OLD.finished_at, OLD.day, OLD.mode, OLD.started_at) IS DISTINCT FROM
  (NEW.total, NEW.finished_at, NEW.day, NEW.mode, NEW.started_at)) EXECUTE FUNCTION reject_frozen_change();
