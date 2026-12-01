import { z } from "zod";
import { initialize } from "@/server/challenges";
import { authentication, authOrigin, throttleAuth } from "@/server/auth";
import { GameError } from "@/server/game";
import { readJSON } from "@/server/http";

export const runtime = "nodejs";
const credentials = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});
async function handle(request: Request) {
  const path = new URL(request.url).pathname.slice("/api/auth/".length);
  try {
    const callback = path === "callback/google" && request.method === "GET";
    if (
      !callback &&
      !(
        request.method === "POST" &&
        [
          "sign-in/email",
          "sign-up/email",
          "sign-in/social",
          "sign-out",
        ].includes(path)
      )
    )
      throw new GameError("Unknown account action.", 404);
    const origin = authOrigin(request);
    if (
      request.headers.get("origin") &&
      request.headers.get("origin") !== origin
    )
      throw new GameError("Origin mismatch.", 403);
    await initialize();
    let body;
    if (!callback) {
      const input = await readJSON(request, 4096);
      if (path.endsWith("/email")) {
        const parsed = credentials.safeParse(input);
        if (!parsed.success)
          throw new GameError("Enter a valid email and password.", 400);
        body = { ...parsed.data, name: "Cast Call player" };
      } else if (path === "sign-in/social") {
        body = {
          provider: "google",
          callbackURL: origin + "/?account=1",
          errorCallbackURL: origin + "/?account=1&signin=failed",
        };
      } else body = {};
    }
    if (path !== "sign-out")
      await throttleAuth(
        request,
        body && "email" in body ? body.email : undefined,
      );
    const auth = await authentication(request);
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    const response = await auth.handler(
      new Request(
        origin + new URL(request.url).pathname + new URL(request.url).search,
        {
          method: request.method,
          headers,
          body: body ? JSON.stringify(body) : undefined,
        },
      ),
    );
    response.headers.set("Cache-Control", "private, no-store");
    if (response.ok && path.endsWith("/email")) {
      // The browser authenticates with the library's HttpOnly cookie.
      const cleanHeaders = new Headers(response.headers);
      cleanHeaders.delete("content-length");
      return Response.json({ ok: true }, { headers: cleanHeaders });
    }
    return response;
  } catch (e) {
    return Response.json(
      {
        message:
          e instanceof GameError ? e.message : "Account service unavailable.",
      },
      {
        status: e instanceof GameError ? e.status : 503,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }
}
export const GET = handle;
export const POST = handle;
