import { z } from "zod";
import { Lobby } from "@/components/lobby";
import { edition, isoDay, dayOffset } from "@/server/rules";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const practice = z.iso.date().safeParse(query.practice);
  // The server renders the UTC edition clock once per incoming request.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now(),
    day = isoDay(new Date(now));
  return (
    <Lobby
      initialView={typeof query.view === "string" ? query.view : undefined}
      initialAccount={query.account === "1"}
      oauthFailed={query.signin === "failed"}
      practiceDay={practice.success ? practice.data : undefined}
      initial={{
        day,
        number: edition(day),
        now,
        next: Date.parse(dayOffset(day, 1)),
      }}
    />
  );
}
