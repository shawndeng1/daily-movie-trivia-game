import { sql } from "drizzle-orm";
import { database, migrate, rows } from "../src/server/db";
import { audit } from "../src/server/editorial";
const [id, role, reason] = process.argv.slice(2);
if (
  !id ||
  !["administrator", "editor", "remove"].includes(role) ||
  !reason?.trim() ||
  !process.env.OPERATOR_ID
)
  throw new Error(
    "Set OPERATOR_ID and supply account ID, role and quoted reason.",
  );
await migrate();
await (
  await database()
).transaction(async (tx) => {
  if (
    !(
      await rows(
        tx,
        sql`SELECT id FROM auth_user WHERE id=${id} AND "emailVerified" FOR UPDATE`,
      )
    ).length
  )
    throw new Error("Verified account required.");
  if (role === "remove")
    await tx.execute(sql`DELETE FROM editorial_roles WHERE account_id=${id}`);
  else
    await tx.execute(
      sql`INSERT INTO editorial_roles VALUES(${id},${role}) ON CONFLICT(account_id) DO UPDATE SET role=excluded.role`,
    );
  await audit(tx, process.env.OPERATOR_ID!, "role", id, reason, { role });
});
process.exit(0);
