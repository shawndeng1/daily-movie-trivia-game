import { initialize, prepareDay } from "../../src/server/challenges";
import { dayOffset, isoDay } from "../../src/server/rules";
await initialize();
await prepareDay(dayOffset(isoDay(), -1));
process.exit(0);
