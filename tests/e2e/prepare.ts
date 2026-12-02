import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { database } from "../../src/server/db";
import { initialize, prepareDay } from "../../src/server/challenges";
import { dayOffset, isoDay } from "../../src/server/rules";
await initialize();
await prepareDay(dayOffset(isoDay(), -1));
if (process.env.E2E_EDITOR_EMAIL && process.env.E2E_EDITOR_PASSWORD) {
  const id = randomUUID(),
    hash = await hashPassword(process.env.E2E_EDITOR_PASSWORD);
  await (
    await database()
  ).transaction(async (tx) => {
    await tx.execute(
      sql`INSERT INTO auth_user(id,name,email,"emailVerified","createdAt","updatedAt") VALUES(${id},'Browser editor',${process.env.E2E_EDITOR_EMAIL},true,now(),now())`,
    );
    await tx.execute(
      sql`INSERT INTO auth_account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES(${randomUUID()},${id},'credential',${id},${hash},now(),now())`,
    );
    await tx.execute(
      sql`INSERT INTO editorial_roles VALUES(${id},'administrator')`,
    );
  });
}
process.exit(0);
