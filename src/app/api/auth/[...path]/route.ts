import { observe } from "@/server/telemetry";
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
          "send-verification-email",
          "request-password-reset",
          "reset-password",
          "verify-email",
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
      } else if (
        path === "request-password-reset" ||
        path === "send-verification-email"
      ) {
        const parsed = z
          .object({ email: credentials.shape.email })
          .safeParse(input);
        if (!parsed.success) throw new GameError("Enter a valid email.", 400);
        body = parsed.data;
      } else if (path === "reset-password" || path === "verify-email") {
        const token = z.string().min(1).max(2048);
        const parsed = (
          path === "reset-password"
            ? z.object({ token, newPassword: z.string().min(12).max(128) })
            : z.object({ token })
        ).safeParse(input);
        if (!parsed.success)
          throw new GameError("Check your link and password.", 400);
        body = parsed.data;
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
    const verified = path === "verify-email" && body && "token" in body;
    const target = new URL("/api/auth/" + path, origin);
    if (callback) target.search = new URL(request.url).search;
    if (verified && body && "token" in body)
      target.searchParams.set("token", body.token);
    if (path === "request-password-reset" || path === "send-verification-email")
      headers.delete("cookie");
    const response = await auth.handler(
      new Request(target, {
        method: verified ? "GET" : request.method,
        headers,
        body: !verified && body ? JSON.stringify(body) : undefined,
      }),
    );
    response.headers.set("Cache-Control", "private, no-store");
    if (verified)
      return Response.json(
        {
          ok: response.ok,
          message: response.ok
            ? "Email verified."
            : "This link has expired or is invalid.",
        },
        {
          status: response.ok ? 200 : 400,
          headers: { "Cache-Control": "no-store" },
        },
      );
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
export const GET = observe("auth", handle);
export const POST = observe("auth", handle);
