import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { database } from "./db";

export function observe<T extends Request>(
  area: string,
  handler: (request: T) => Promise<Response>,
) {
  return async (request: T) => {
    const start = performance.now(),
      id = randomUUID();
    let response: Response;
    try {
      response = await handler(request);
    } catch {
      response = Response.json(
        { error: "Service temporarily unavailable." },
        { status: 503 },
      );
    }
    const event = {
      event: "request",
      area,
      id,
      status: response.status,
      ms: Math.round(performance.now() - start),
    };
    if (process.env.NODE_ENV !== "test") console.info(JSON.stringify(event));
    if (response.status >= 500) {
      try {
        await (
          await database()
        )
          .execute(sql`INSERT INTO operational_errors VALUES(${area},now(),${id},1)
        ON CONFLICT(area) DO UPDATE SET last_seen=now(),request_id=excluded.request_id,occurrences=operational_errors.occurrences+1`);
      } catch {
        /* The structured event remains available during database outages. */
      }
    }
    response.headers.set("Server-Timing", "app;dur=" + event.ms);
    response.headers.set("X-Request-ID", id);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
}
