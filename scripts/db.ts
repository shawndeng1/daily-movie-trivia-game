import { publicationCandidates } from "../src/server/challenges";
import { catalogCount } from "../src/server/catalog-sync";
import { isoDay } from "../src/server/rules";
import { database, migrate } from "../src/server/db";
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
    console.log(
      JSON.stringify(
        {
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
