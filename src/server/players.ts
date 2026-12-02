import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { database, rows, type Executor } from "./db";
import { identity, playerAlias } from "./identity";
import { authentication, throttleAuth } from "./auth";
import { GameError } from "./game";
import type { NextRequest } from "next/server";

type Guest = NonNullable<Awaited<ReturnType<typeof identity>>>;
type Player = { id: string; name: string; publish_name: boolean };
export async function accountSession(request: Request) {
  // Guest-only requests can play even when the optional provider is unconfigured.
  if (
    !/(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(
      request.headers.get("cookie") ?? "",
    )
  )
    return null;
  const auth = await authentication(request);
  return auth.api.getSession({ headers: request.headers });
}
// Only official picks contribute to the shared distribution. Undo these counts
// in the same transaction that changes eligibility or deletes the source games.
async function withdrawPicks(tx: Executor, predicate: SQL) {
  await tx.execute(sql`WITH removed AS (
    SELECT s.day,s.round,s.actor_id,count(*) AS n FROM official_games g JOIN player_submissions s ON s.game_id=g.id
    WHERE s.actor_id IS NOT NULL AND ${predicate} GROUP BY s.day,s.round,s.actor_id
  ) UPDATE answer_distributions d SET count=greatest(0,d.count-r.n)
    FROM removed r WHERE (d.day,d.round,d.actor_id)=(r.day,r.round,r.actor_id)`);
}
export async function linkPlayer(accountId: string, guest: Guest | null) {
  const db = await database();
  return db.transaction(async (tx) => {
    const owner = await rows(
      tx,
      sql`SELECT id FROM auth_user WHERE id=${accountId} FOR UPDATE`,
    );
    if (!owner.length) throw new GameError("Please sign in again.", 401);
    let [player] = await rows<Player>(
      tx,
      sql`SELECT id,display_name AS name,publish_name FROM users WHERE account_id=${accountId} FOR UPDATE`,
    );
    // Recheck the signed guest's live grant under the same lock used by game commands.
    const [source] = guest
      ? await rows<Player>(
          tx,
          sql`SELECT u.id,u.display_name AS name,u.publish_name FROM users u
      JOIN anonymous_sessions s ON s.user_id=u.id WHERE s.id=${guest.sessionId} AND u.account_id IS NULL
      AND s.expires_at>clock_timestamp() FOR UPDATE OF u`,
        )
      : [];
    if (!player) {
      const id = randomUUID(),
        name = source?.name ?? playerAlias(id);
      [player] = await rows<Player>(
        tx,
        sql`INSERT INTO users(id,account_id,display_name,public_alias)
        VALUES(${id},${accountId},${name},${name}) RETURNING id,display_name AS name,publish_name`,
      );
    }
    if (!source) return player;
    // A published score wins. Finish time, then original start time and game
    // UUID determine the canonical row independently of score or sign-in order.
    const losers = await rows<{ id: string }>(
      tx,
      sql`SELECT id FROM (
      SELECT id,row_number() OVER(PARTITION BY day,mode ORDER BY finished_at ASC NULLS LAST,started_at,id) AS n
      FROM game_sessions WHERE user_id IN (${source.id},${player.id}) AND NOT superseded
    ) ranked WHERE n>1`,
    );
    if (losers.length) {
      const ids = sql.join(
        losers.map((g) => sql`${g.id}::uuid`),
        sql`,`,
      );
      await withdrawPicks(tx, sql`g.id IN (${ids})`);
      await tx.execute(
        sql`UPDATE game_sessions SET superseded=true WHERE id IN (${ids})`,
      );
    }
    await tx.execute(
      sql`UPDATE game_sessions SET user_id=${player.id} WHERE user_id=${source.id}`,
    );
    await tx.execute(
      sql`DELETE FROM command_limits WHERE session_id IN (SELECT id FROM anonymous_sessions WHERE user_id=${source.id})`,
    );
    await tx.execute(
      sql`DELETE FROM anonymous_sessions WHERE user_id=${source.id}`,
    );
    await tx.execute(sql`INSERT INTO beta_participants(user_id,first_day)
      SELECT ${player.id},first_day FROM beta_participants WHERE user_id=${source.id}
      ON CONFLICT(user_id) DO UPDATE SET first_day=least(beta_participants.first_day,excluded.first_day)`);
    await tx.execute(sql`DELETE FROM users WHERE id=${source.id}`);
    return player;
  });
}
export async function requestPlayer(request: NextRequest, create: boolean) {
  const session = await accountSession(request);
  const cookie = request.cookies.get("cast_session")?.value;
  let guest = cookie ? await identity(cookie, false) : null;
  if (!session && !guest && create) {
    await throttleAuth(request, undefined, true);
    guest = await identity();
  }
  if (session) {
    const [existing] = guest
      ? []
      : await rows<Player>(
          await database(),
          sql`SELECT id,display_name AS name,publish_name FROM users WHERE account_id=${session.user.id}`,
        );
    const player = existing ?? (await linkPlayer(session.user.id, guest));
    return { ...player, account: session, guest: null };
  }
  if (!guest)
    throw new GameError("Reload the lobby to restore your session.", 401);
  return {
    id: guest.id,
    name: guest.name,
    publish_name: false,
    account: null,
    guest,
  };
}
export async function deletePlayer(accountId: string, sessionId: string) {
  const db = await database();
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT id FROM auth_user WHERE id=${accountId} FOR UPDATE`,
    );
    const fresh = await rows(
      tx,
      sql`SELECT id FROM auth_session WHERE id=${sessionId} AND "userId"=${accountId}
      AND "expiresAt">clock_timestamp() AND "createdAt">now()-interval '5 minutes' FOR UPDATE`,
    );
    if (!fresh.length)
      throw new GameError(
        "Sign out and sign in again to confirm deletion.",
        403,
      );
    const [player] = await rows<{ id: string }>(
      tx,
      sql`SELECT id FROM users WHERE account_id=${accountId} FOR UPDATE`,
    );
    if (player) {
      await withdrawPicks(tx, sql`g.user_id=${player.id}`);
      await tx.execute(
        sql`DELETE FROM player_submissions WHERE game_id IN (SELECT id FROM game_sessions WHERE user_id=${player.id})`,
      );
      await tx.execute(
        sql`DELETE FROM game_sessions WHERE user_id=${player.id}`,
      );
      await tx.execute(sql`DELETE FROM users WHERE id=${player.id}`);
    }
    await tx.execute(sql`DELETE FROM auth_user WHERE id=${accountId}`);
  });
}
