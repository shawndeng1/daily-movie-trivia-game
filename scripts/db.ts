import { migrate } from "../src/server/db";
import { seedCatalog } from "../src/server/catalog";
import { prepareWindow } from "../src/server/challenges";
import { syncCatalog } from "../src/server/catalog-sync";
const command = process.argv[2];
try {
  await migrate();
  if (command === "sync" && process.env.TMDB_READ_TOKEN) {
    await seedCatalog();
    const count = await syncCatalog(process.env.TMDB_READ_TOKEN);
    console.log(count + " live-reviewed eligible movies.");
  } else if (command === "sync" || command === "seed") {
    await seedCatalog(command === "sync");
    console.log("Local development catalog ready.");
  } else if (command === "prepare") await prepareWindow();
  else if (command !== "migrate")
    throw new Error("Expected migrate, seed, sync or prepare.");
  console.log(command + " completed.");
  process.exit(0);
} catch (e) {
  console.error(e);
  process.exit(1);
}
