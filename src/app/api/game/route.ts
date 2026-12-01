import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { prepareCurrent } from "@/server/challenges";
import { identity } from "@/server/identity";
import { Command, GameError, loadState, perform } from "@/server/game";
import { database, rows } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
async function readCommand(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  )
    throw new GameError("Expected a JSON command.", 415);
  const maxBytes = 1200;
  if (Number(request.headers.get("content-length")) > maxBytes)
    throw new GameError("Command is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new GameError("Missing command.", 400);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new GameError("Command is too large.", 413);
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new GameError("Invalid request.", 400);
  }
}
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
    if (mutation && origin && origin !== publicOrigin)
      throw new GameError("Origin mismatch.", 403);
    const raw = request.cookies.get("cast_session")?.value;
    if (mutation && !raw)
      throw new GameError("Reload the lobby to restore your session.", 401);
    await prepareCurrent();
    const user = await identity(raw, !mutation);
    if (!user)
      throw new GameError("Reload the lobby to restore your session.", 401);
    if (mutation) {
      const db = await database();
      const [limit] = await rows<{ attempts: number }>(
        db,
        sql`INSERT INTO command_limits VALUES(${user.sessionId},now(),1)
        ON CONFLICT(session_id) DO UPDATE SET attempts=CASE WHEN command_limits.window_start<now()-interval '1 minute' THEN 1 ELSE command_limits.attempts+1 END,
        window_start=CASE WHEN command_limits.window_start<now()-interval '1 minute' THEN now() ELSE command_limits.window_start END RETURNING attempts`,
      );
      if (limit.attempts > 90)
        throw new GameError("Please wait a minute before trying again.", 429);
      const parsed = Command.safeParse(await readCommand(request));
      if (!parsed.success)
        throw new GameError("Check your answer and try again.", 400);
      await perform(user.id, parsed.data);
    }
    const response = NextResponse.json(
      await loadState(
        user.id,
        user.name,
        request.nextUrl.searchParams.get("period") ?? "daily",
      ),
      { headers },
    );
    if (user.setCookie)
      response.cookies.set("cast_session", user.cookie, {
        httpOnly: true,
        sameSite: "lax",
        secure,
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    return response;
  } catch (e) {
    if (!(e instanceof GameError)) console.error("Game API", e);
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
export const GET = (request: NextRequest) => handle(request, false);
export const POST = (request: NextRequest) => handle(request, true);
