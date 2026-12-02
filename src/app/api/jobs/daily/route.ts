import { schedulerAuthorized } from "@/server/scheduler-auth";
import { initialize } from "@/server/challenges";
import { runJob } from "@/server/operations";
import { observe } from "@/server/telemetry";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const GET = observe("daily", async (request) => {
  if (!schedulerAuthorized(request))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  await initialize();
  const publication = await runJob("daily");
  const retention = await runJob("retention");
  return Response.json({ publication, retention });
});
