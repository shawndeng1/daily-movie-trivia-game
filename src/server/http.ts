import { GameError } from "./game";
export async function readJSON(request: Request, maxBytes = 1200) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/json"
  )
    throw new GameError("Expected a JSON command.", 415);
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
