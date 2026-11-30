import { prepareWindow } from "@/server/challenges";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  await prepareWindow();
  return Response.json({ prepared: true });
}
