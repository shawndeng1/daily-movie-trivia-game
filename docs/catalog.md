# Development movie catalog

The server-side seed contains 35 films, five per difficulty tier, with 1,865 film–performer credits covering 1,829 distinct people. All film and performer identifiers are TMDB identifiers. The catalog includes 35 local posters, so every game can be played without TMDB credentials. Optional person portraits use TMDB image URLs.

Film and role names, credited performers, billing order, available profile paths, and poster artwork were taken from each film's public TMDB cast listing. The source URL for each entry is `https://www.themoviedb.org/movie/{id}/cast?language=en-US`. Entries explicitly marked uncredited were removed. Multiple credited roles for the same person are combined. Transliteration and common name variants supplement canonical actor names where available.

For films covered by the historical TMDB 5000 snapshot, the seed uses its original title, release year, genres, country, vote count and popularity. The remaining films use curated metadata and approximate popularity and vote counts. Offline actor popularity is a fixed estimate based on appearances and billing in that snapshot. Live synchronization replaces these estimates with provider values. A curated tier reflects audience familiarity, period, recognizability of the cast and breadth of release.

Credits can change as TMDB editors make corrections. The small development pool rotates more frequently than a broad production catalog. Import and review additional films before a long public run. New editions preserve their own snapshots.

- [TMDB film metadata snapshot](https://www.kaggle.com/datasets/tmdb/tmdb-movie-metadata)
- [TMDB API credits documentation](https://developer.themoviedb.org/reference/movie-credits)
- [TMDB usage and attribution](https://developer.themoviedb.org/docs/faq)

The home illustration at `public/art/camera.webp` was made with the built-in image generator. The art brief specified a 1950s film-society print, a monumental two-reel camera on the right, ochre and cream halftone engraving, diagonal terracotta light and charcoal space on the left for the title.
