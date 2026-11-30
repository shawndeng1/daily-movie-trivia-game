import { migrate } from "../src/server/db";
import { seedCatalog } from "../src/server/catalog";
import { prepareWindow } from "../src/server/challenges";
const command = process.argv[2];
try {
  await migrate();
  if (command === "sync" || command === "seed")
    await seedCatalog(command === "sync");
  else if (command === "prepare") await prepareWindow();
  else if (command !== "migrate")
    throw new Error("Expected migrate, seed, sync or prepare.");
  console.log(command + " completed.");
  process.exit(0);
} catch (e) {
  console.error(e);
  process.exit(1);
}
