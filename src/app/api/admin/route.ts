import { z } from "zod";
import { authOrigin } from "@/server/auth";
import { accountSession } from "@/server/players";
import { database } from "@/server/db";
import { initialize } from "@/server/challenges";
import { dashboard, edit, editorialInput, operator } from "@/server/editorial";
import { readJSON } from "@/server/http";
import { GameError } from "@/server/game";
import { isoDay } from "@/server/rules";
import { observe } from "@/server/telemetry";

const handle = observe("editorial", async (request) => {
  try {
    if (
      request.method === "POST" &&
      request.headers.get("origin") !== authOrigin(request)
    )
      throw new GameError("Origin mismatch.", 403);
    await initialize();
    const session = await accountSession(request);
    if (!session)
      throw new GameError("Sign in with an editorial account.", 401);
    const params = new URL(request.url).searchParams;
    const date = params.get("day") ?? isoDay(),
      search = params.get("search") ?? "";
    if (!z.iso.date().safeParse(date).success || search.length > 120)
      throw new GameError("Check the date or search term.", 400);
    const input =
      request.method === "POST"
        ? editorialInput.safeParse(await readJSON(request, 8192))
        : null;
    if (input && !input.success)
      throw new GameError("Check the editorial action and reason.", 400);
    const result = await (
      await database()
    ).transaction(async (tx) => {
      const role = await operator(tx, session.user.id, session.session.id);
      if (input?.success) {
        await edit(tx, session.user.id, role, input.data);
        return { ok: true };
      }
      return dashboard(tx, role, date, search);
    });
    return Response.json(result);
  } catch (e) {
    if (!(e instanceof GameError)) throw e;
    return Response.json({ message: e.message }, { status: e.status });
  }
});
export const GET = handle;
export const POST = handle;
