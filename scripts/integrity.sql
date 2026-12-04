SELECT 'inconsistent_totals' AS check_name, count(*) AS violations FROM game_sessions g
 WHERE total<>(SELECT coalesce(sum(s.points),0) FROM player_submissions s WHERE s.game_id=g.id)
UNION ALL SELECT 'invalid_editions',count(*) FROM daily_challenges c WHERE
 (SELECT count(*) FROM challenge_questions q WHERE q.day=c.day)<>7
UNION ALL SELECT 'duplicate_attempts',count(*) FROM (SELECT user_id,day,mode FROM game_sessions WHERE NOT superseded GROUP BY 1,2,3 HAVING count(*)>1) duplicates
UNION ALL SELECT 'invalid_rankings',count(*) FROM ranked_games JOIN edition_scales USING(day) WHERE ranked_total NOT BETWEEN 0 AND 7*round_max
UNION ALL SELECT 'mismatched_pick_counts',count(*) FROM (
 SELECT day,round,actor_id,count(*) AS n FROM official_submissions WHERE actor_id IS NOT NULL GROUP BY 1,2,3
) s FULL JOIN answer_distributions d USING(day,round,actor_id) WHERE coalesce(s.n,0)<>coalesce(d.count,0);
