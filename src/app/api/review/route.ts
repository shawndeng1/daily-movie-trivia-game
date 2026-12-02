import { NextRequest } from "next/server";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { authOrigin } from "@/server/auth";
import { requestPlayer } from "@/server/players";
import { database, rows } from "@/server/db";
import { GameError } from "@/server/game";
import { readJSON } from "@/server/http";
import { observe } from "@/server/telemetry";

const input = z.object({
  day: z.iso.date(),
  round: z.number().int().min(1).max(7),
  note: z.string().trim().min(3).max(300),
  appeal: z.boolean().default(false),
});
export const POST = observe("review", async (request: NextRequest) => {
  try {
    if (request.headers.get("origin") !== authOrigin(request))
      throw new GameError("Origin mismatch.", 403);
    const data = input.safeParse(await readJSON(request, 2048));
    if (!data.success)
      throw new GameError("Enter the edition, round and a short reason.", 400);
    const { day, round, note, appeal } = data.data;
    const player = await requestPlayer(request, false);
    const db = await database();
    const result = await rows(
      db,
      appeal
        ? sql`UPDATE review_cases c SET status='appealed',appealed=true,appeal_note=${note} FROM game_sessions g WHERE g.id=c.game_id AND g.user_id=${player.id} AND g.day=${day} AND c.round=${round} AND NOT c.appealed AND c.status IN ('upheld','dismissed') RETURNING c.id`
        : sql`INSERT INTO review_cases(game_id,round,note) SELECT g.id,${round},${note} FROM official_games g JOIN player_submissions s ON s.game_id=g.id WHERE g.user_id=${player.id} AND g.day=${day} AND s.round=${round} ON CONFLICT DO NOTHING RETURNING id`,
    );
    if (!result.length)
      throw new GameError("No eligible submission or review transition.");
    return Response.json({ ok: true });
  } catch (e) {
    if (!(e instanceof GameError)) throw e;
    return Response.json({ message: e.message }, { status: e.status });
  }
});

export const GET = observe("review", async (request: NextRequest) => {
  try {
    const player = await requestPlayer(request, false);
    return Response.json(
      await rows(
        await database(),
        sql`SELECT g.day::text,c.round,c.status,c.resolution FROM review_cases c JOIN game_sessions g ON g.id=c.game_id WHERE g.user_id=${player.id} ORDER BY c.created_at DESC LIMIT 50`,
      ),
    );
  } catch (e) {
    if (!(e instanceof GameError)) throw e;
    return Response.json({ message: e.message }, { status: e.status });
  }
});
