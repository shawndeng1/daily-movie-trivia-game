# Movie catalog

## Offline development

The server-side seed contains 35 films, five per difficulty tier, with 1,865 film–performer credits covering 1,829 distinct people. All film and performer identifiers are TMDB identifiers. The catalog includes 35 local posters, so every game can be played without TMDB credentials. Optional person portraits use TMDB image URLs.

Film and role names, credited performers, billing order, available profile paths, and poster artwork were taken from each film's public TMDB cast listing. The source URL for each entry is `https://www.themoviedb.org/movie/{id}/cast?language=en-US`. Entries explicitly marked uncredited were removed. Multiple credited roles for the same person are combined. Transliteration and common name variants supplement canonical actor names where available.

For films covered by the historical TMDB 5000 snapshot, the seed uses its original title, release year, genres, country, vote count and popularity. The remaining films use curated metadata and approximate popularity and vote counts. Offline actor popularity is a fixed estimate based on appearances and billing in that snapshot. Live synchronization replaces these estimates with provider values. A curated tier reflects audience familiarity, period, recognizability of the cast and breadth of release.

Credits can change as TMDB editors make corrections. The small development pool rotates more frequently than a broad production catalog. Import and review additional films before a long public run. New editions preserve their own snapshots.

- [TMDB film metadata snapshot](https://www.kaggle.com/datasets/tmdb/tmdb-movie-metadata)
- [TMDB API credits documentation](https://developer.themoviedb.org/reference/movie-credits)
- [TMDB usage and attribution](https://developer.themoviedb.org/docs/faq)

The home illustration at `public/art/camera.webp` was made with the built-in image generator. The art brief specified a 1950s film-society print, a monumental two-reel camera on the right, ochre and cream halftone engraving, diagonal terracotta light and charcoal space on the left for the title.

## Production synchronization

The `catalog:sync` command uses the TMDB read token from the environment. Initial synchronization finishes when at least 5,000 distinct, eligible movies have passed a live provider review. Each run first checks up to 250 overdue or previously unreviewed records, processes completed UTC days in the movie changes feed, and discovers recent releases. If the eligible count is below the target it continues the discovery backfill. Remote requests run outside database transactions.

Discovery rotates across decades, audience vote counts, highly rated titles, lower-vote films, independent and cult keywords, original languages and genres. Audience ratings serve as a proxy for acclaim. Keyword coverage depends on TMDB editors. Local editorial selections include independent films, cult favorites and international classics. [TMDB Discover](https://developer.themoviedb.org/reference/discover-movie)

A movie needs released status, a valid past or present release date, at least 25 votes, a poster, a title, genre and country, and four distinct named, credited performers. Adult titles, videos and explicitly uncredited roles are excluded. A performer with multiple roles gets one entry. Imported names include native names and person aliases. The database caches person metadata for 90 days.

An accepted movie, its credits, and its review commit together. A rejected or removed movie is excluded from future selection. Old snapshots still supply their published films, names and points. Authentication failures and unexpected response shapes stop the run at its current page. Network errors, server errors and HTTP 429 receive bounded retries. Long provider-requested waits stop the run so it can resume later. [TMDB rate limits](https://developer.themoviedb.org/docs/rate-limiting)

Discovery checkpoints respect the 500-page ceiling. Each change-feed checkpoint advances after the page succeeds. Replaying a partial page skips already reviewed IDs. The refresh queue revisits records older than 30 days and covers gaps beyond the change feed's retention window. Initial hydration can span several scheduled runs, particularly for large casts that have few cached aliases. [TMDB changes](https://developer.themoviedb.org/reference/changes-movie-list) · [TMDB page limits](https://developer.themoviedb.org/docs/errors)

To inspect an installation's actual catalog, run these queries in its PostgreSQL database.

```sql
SELECT count(*) AS live_eligible
FROM movies m JOIN catalog_reviews r ON r.movie_id=m.id
WHERE m.eligible AND r.reason IS NULL;

SELECT (release_year/10)*10 AS decade, country, count(*) AS movies
FROM movies m JOIN catalog_reviews r ON r.movie_id=m.id
WHERE m.eligible AND r.reason IS NULL
GROUP BY decade,country ORDER BY decade,country;
```
