import { observe } from "@/server/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { prepareCurrent } from "@/server/challenges";
import { requestPlayer } from "@/server/players";
import { googleEnabled } from "@/server/auth";
import { readJSON } from "@/server/http";
import { z } from "zod";
import { Command, GameError, loadState, perform } from "@/server/game";
import { database, rows } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
async function handle(request: NextRequest, mutation: boolean) {
  try {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host") ?? request.nextUrl.host;
    const secure =
      request.nextUrl.protocol === "https:" ||
      request.headers.get("x-forwarded-proto") === "https";
    // nextUrl may use "localhost" internally even when the browser opened 127.0.0.1.
    const publicOrigin = new URL((secure ? "https://" : "http://") + host)
      .origin;
    if (
      mutation &&
      origin &&
      origin !== (process.env.AUTH_BASE_URL || publicOrigin)
    )
      throw new GameError("Origin mismatch.", 403);
    const params = request.nextUrl.searchParams;
    const practiceDay = params.get("practice") ?? undefined;
    if (
      practiceDay !== undefined &&
      !z.iso.date().safeParse(practiceDay).success
    )
      throw new GameError("Invalid archive date.", 400);
    const page = Number(params.get("page") ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
      throw new GameError("Invalid page.", 400);
    await prepareCurrent();
    const user = await requestPlayer(request, !mutation);
    if (mutation) {
      const db = await database();
      const table = user.guest
        ? sql`command_limits`
        : sql`account_command_limits`;
      const column = user.guest ? sql`session_id` : sql`user_id`;
      const [limit] = await rows<{ attempts: number }>(
        db,
        sql`INSERT INTO ${table} VALUES(${user.guest?.sessionId ?? user.id},now(),1)
        ON CONFLICT(${column}) DO UPDATE SET attempts=CASE WHEN ${table}.window_start<now()-interval '1 minute' THEN 1 ELSE ${table}.attempts+1 END,
        window_start=CASE WHEN ${table}.window_start<now()-interval '1 minute' THEN now() ELSE ${table}.window_start END RETURNING attempts`,
      );
      if (limit.attempts > 90)
        throw new GameError("Please wait a minute before trying again.", 429);
      const parsed = Command.safeParse(await readJSON(request));
      if (!parsed.success)
        throw new GameError("Check your answer and try again.", 400);
      if (practiceDay && practiceDay !== parsed.data.day)
        throw new GameError("Practice date mismatch.", 400);
      await perform(user.id, parsed.data, undefined, Boolean(practiceDay));
    }
    const response = NextResponse.json(
      {
        ...(await loadState(
          user.id,
          user.name,
          params.get("period") ?? "daily",
          undefined,
          { practiceDay, page, view: params.get("view") ?? "" },
        )),
        account: user.account
          ? {
              email: user.account.user.email,
              emailVerified: user.account.user.emailVerified,
              publishName: user.publish_name,
            }
          : null,
        googleEnabled: googleEnabled(),
      },
      { headers },
    );
    if (user.account && request.cookies.has("cast_session"))
      response.cookies.delete("cast_session");
    if (user.guest?.setCookie)
      response.cookies.set("cast_session", user.guest.cookie, {
        httpOnly: true,
        sameSite: "lax",
        secure,
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    return response;
  } catch (e) {
    return NextResponse.json(
      {
        error:
          e instanceof GameError
            ? e.message
            : "The projection booth is unavailable. Please try again.",
      },
      { status: e instanceof GameError ? e.status : 503, headers },
    );
  }
}
export const GET = observe("game", (request: NextRequest) =>
  handle(request, false),
);
export const POST = observe("game", (request: NextRequest) =>
  handle(request, true),
);
