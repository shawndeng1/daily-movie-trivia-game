import { publicationCandidates } from "../src/server/challenges";
import { catalogCount } from "../src/server/catalog-sync";
import { isoDay } from "../src/server/rules";
import { sql } from "drizzle-orm";
import { database, migrate, rows } from "../src/server/db";
import { seedCatalog } from "../src/server/catalog";
import { runJob } from "../src/server/operations";

const command = process.argv[2];
try {
  await migrate();
  if (command === "sync" && process.env.TMDB_READ_TOKEN) {
    await seedCatalog();
    console.log("Catalog job", await runJob("catalog"));
  } else if (command === "coverage") {
    const movies = (
      await publicationCandidates(await database(), isoDay())
    ).sort((a, b) => b.success - a.success || a.id - b.id);
    const distribution = (labels: (string | number)[]) =>
      Object.fromEntries(
        Object.entries(Object.groupBy(labels, String)).map(([label, films]) => [
          label,
          films!.length,
        ]),
      );
    const forecast = process.argv.includes("--forecast")
      ? await rows<{
          day: string;
          round: number;
          movie_id: number;
          title: string;
        }>(
          await database(),
          sql`WITH lineup AS (
        SELECT day,round,movie_id,snapshot->'film'->>'title' AS title FROM challenge_questions
        UNION ALL SELECT d.day,i::int,(r->'film'->>'id')::int,r->'film'->>'title' FROM edition_drafts d
          CROSS JOIN LATERAL jsonb_array_elements(d.scheduled) WITH ORDINALITY AS rounds(r,i)
      ) SELECT day::text,round,movie_id,title FROM lineup WHERE day BETWEEN ${isoDay()}::date AND ${isoDay()}::date+30 ORDER BY day,round`,
        )
      : undefined;
    const candidates = new Map(movies.map((f) => [f.id, f]));
    console.log(
      JSON.stringify(
        {
          forecast: forecast?.map((slot) => {
            const movie = candidates.get(slot.movie_id);
            return {
              ...slot,
              predicted: movie?.success ?? null,
              year: movie?.year,
              country: movie?.country,
              genres: movie?.genres,
            };
          }),
          eligible: movies.length,
          providerReviewed: await catalogCount(),
          genres: distribution(movies.flatMap((f) => f.genres)),
          countries: distribution(movies.map((f) => f.country)),
          decades: distribution(
            movies.map((f) => Math.floor(f.year / 10) * 10),
          ),
          votes: distribution(
            movies.map((f) =>
              f.votes < 500
                ? "under 500"
                : f.votes < 5000
                  ? "500–4999"
                  : "5000+",
            ),
          ),
          popularity: distribution(
            movies.map((f) =>
              f.popularity < 10
                ? "under 10"
                : f.popularity < 50
                  ? "10–49"
                  : "50+",
            ),
          ),
          difficulty: Array.from({ length: 7 }, (_, i) => {
            const band = movies.slice(
              Math.floor((i * movies.length) / 7),
              Math.floor(((i + 1) * movies.length) / 7),
            );
            return {
              round: i + 1,
              n: band.length,
              highest: band[0]?.success,
              lowest: band.at(-1)?.success,
            };
          }),
        },
        null,
        2,
      ),
    );
  } else if (command === "sync" || command === "seed") {
    await seedCatalog(command === "sync");
    console.log("Local development catalog ready.");
  } else if (command === "prepare") {
    await seedCatalog();
    console.log(await runJob("daily"));
  } else if (command === "retention") await runJob("retention");
  else if (command !== "migrate")
    throw new Error("Expected migrate, seed, sync or prepare.");
  console.log(command + " completed.");
  process.exit(0);
} catch (e) {
  console.error(
    "Database operation failed",
    e instanceof Error ? e.name : "Error",
  );
  process.exit(1);
}
