import { observe } from "@/server/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { authOrigin } from "@/server/auth";
import { initialize } from "@/server/challenges";
import { database, rows } from "@/server/db";
import { GameError } from "@/server/game";
import { readJSON } from "@/server/http";
import { accountSession, deletePlayer, linkPlayer } from "@/server/players";
import { identity } from "@/server/identity";

const actions = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("settings"),
    name: z
      .string()
      .trim()
      .normalize()
      .min(2)
      .max(32)
      .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’-]*$/u),
    publish: z.boolean(),
  }),
  z.object({ action: z.literal("delete"), confirmation: z.literal("DELETE") }),
  z.object({ action: z.literal("revoke") }),
]);
const headers = { "Cache-Control": "private, no-store" };
async function handle(request: NextRequest) {
  try {
    if (
      request.method === "POST" &&
      request.headers.get("origin") !== authOrigin(request)
    )
      throw new GameError("Origin mismatch.", 403);
    await initialize();
    const session = await accountSession(request);
    if (!session) throw new GameError("Sign in to manage your account.", 401);
    const player = await linkPlayer(
      session.user.id,
      await identity(request.cookies.get("cast_session")?.value, false),
    );
    const db = await database();
    if (request.method === "GET") {
      const data = await db.transaction(async (tx) => {
        const [profile] = await rows<{ public_alias: string }>(
          tx,
          sql`SELECT public_alias FROM users WHERE id=${player.id} FOR UPDATE`,
        );
        const games = await rows(
          tx,
          sql`SELECT id,day::text,mode,superseded,round,phase,started_at,deadline,total,finished_at,scoring_version,7*round_max AS maximum
          FROM game_sessions JOIN edition_scales USING(day) WHERE user_id=${player.id} ORDER BY day,mode,started_at`,
        );
        const submissions = await rows(
          tx,
          sql`SELECT s.* FROM player_submissions s JOIN game_sessions g ON s.game_id=g.id
          WHERE g.user_id=${player.id} ORDER BY s.day,s.game_id,s.round`,
        );
        const providers = await rows(
          tx,
          sql`SELECT "providerId" AS provider,"createdAt" AS connected FROM auth_account WHERE "userId"=${session.user.id}`,
        );
        const sessions = await rows(
          tx,
          sql`SELECT "createdAt","expiresAt",id=${session.session.id} AS current FROM auth_session WHERE "userId"=${session.user.id} AND "expiresAt">now() ORDER BY "createdAt"`,
        );
        return {
          publicAlias: profile.public_alias,
          sessions,
          emailVerified: session.user.emailVerified,
          email: session.user.email,
          createdAt: session.user.createdAt,
          displayName: player.name,
          publishName: player.publish_name,
          providers,
          betaParticipation:
            (
              await rows(
                tx,
                sql`SELECT first_day::text FROM beta_participants WHERE user_id=${player.id}`,
              )
            )[0] ?? null,
          sharedEditions: await rows(
            tx,
            sql`SELECT g.day::text FROM beta_shares b JOIN game_sessions g ON b.game_id=g.id WHERE g.user_id=${player.id} ORDER BY day`,
          ),
          games,
          submissions,
        };
      });
      return NextResponse.json(data, {
        headers: {
          ...headers,
          "Content-Disposition": 'attachment; filename="cast-call-data.json"',
        },
      });
    }
    const parsed = actions.safeParse(await readJSON(request));
    if (!parsed.success)
      throw new GameError(
        "Check your display name or deletion confirmation.",
        400,
      );
    const input = parsed.data;
    if (input.action === "settings") {
      await db.execute(
        sql`UPDATE users SET display_name=${input.name},publish_name=${input.publish} WHERE id=${player.id} AND account_id=${session.user.id}`,
      );
    } else if (input.action === "revoke") {
      await db.execute(
        sql`DELETE FROM auth_session WHERE "userId"=${session.user.id} AND id<>${session.session.id}`,
      );
    } else await deletePlayer(session.user.id, session.session.id);
    const response = NextResponse.json({ ok: true }, { headers });
    if (input.action === "delete") {
      for (const name of [
        "cast_session",
        "better-auth.session_token",
        "__Secure-better-auth.session_token",
      ])
        response.cookies.delete(name);
    }
    return response;
  } catch (e) {
    return NextResponse.json(
      {
        message:
          e instanceof GameError ? e.message : "Account service unavailable.",
      },
      { status: e instanceof GameError ? e.status : 503, headers },
    );
  }
}
export const POST = observe("account", handle);
export const GET = observe("account", handle);
