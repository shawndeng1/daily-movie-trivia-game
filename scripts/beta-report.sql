-- Run privately after a completed UTC day. No participant identifiers in output.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';

SELECT count(*) AS starts, count(finished_at) AS finishes,
  round(100.0*count(finished_at)/nullif(count(*),0),1) AS completion_pct,
  round(avg(extract(epoch FROM finished_at-started_at))::numeric,1) AS mean_finish_seconds,
  round(avg(total*factor) FILTER (WHERE finished_at IS NOT NULL)/10,1) AS mean_finished_score_out_of_700,
  round(100.0*count(b.game_id)/nullif(count(finished_at),0),1) AS share_pct
FROM beta_games g JOIN edition_scales USING(day) LEFT JOIN beta_shares b ON b.game_id=g.id WHERE day<current_date;

-- Last active round of unfinished games includes departure during reveal.
SELECT r AS round, count(g.id) AS reached, count(s.round) AS resolved,
  count(g.id) FILTER(WHERE g.round=r AND finished_at IS NULL) AS abandoned,
  count(*) FILTER(WHERE outcome='correct') AS correct,
  count(*) FILTER(WHERE outcome='timeout') AS recorded_timeouts,
  round(100.0*count(*) FILTER(WHERE outcome='correct')/nullif(count(s.round),0),1) AS correct_pct_resolved,
  round(100.0*count(*) FILTER(WHERE outcome='timeout')/nullif(count(s.round),0),1) AS timeout_pct_resolved
FROM generate_series(1,7) r LEFT JOIN beta_games g ON g.round>=r AND g.day<current_date
LEFT JOIN player_submissions s ON s.game_id=g.id AND s.round=r GROUP BY r ORDER BY r;

SELECT least(total*factor/1000,6)*100 AS band_start_out_of_700,count(*) AS finishes
FROM beta_games JOIN edition_scales USING(day) WHERE finished_at IS NOT NULL AND day<current_date GROUP BY 1 ORDER BY 1;

SELECT q.movie_id,g.day,s.round,s.actor_id,s.points,count(*) AS picks,
  round(100.0*count(*)/sum(count(*)) OVER(PARTITION BY g.day,s.round),1) AS pct_of_correct
FROM beta_games g JOIN player_submissions s ON s.game_id=g.id JOIN challenge_questions q ON (q.day,q.round)=(g.day,s.round)
WHERE s.outcome='correct' AND g.day<current_date GROUP BY 1,2,3,4,5 ORDER BY 2,3,6 DESC;

WITH first_play AS (SELECT user_id,min(day) AS day FROM beta_games GROUP BY user_id)
SELECT n AS days_since_first_start,count(f.user_id) AS mature_players,count(g.id) AS returned,
  round(100.0*count(g.id)/nullif(count(f.user_id),0),1) AS retention_pct
FROM (VALUES (1),(7)) AS offsets(n) LEFT JOIN first_play f ON f.day+n<current_date
LEFT JOIN beta_games g ON g.user_id=f.user_id AND g.day=f.day+n GROUP BY n ORDER BY n;
COMMIT;
