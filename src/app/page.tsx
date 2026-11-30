import { Lobby } from "@/components/lobby";
import { edition, isoDay, dayOffset } from "@/server/rules";
export const dynamic = "force-dynamic";
export default function Page() {
  // The server renders the UTC edition clock once per incoming request.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now(),
    day = isoDay(new Date(now));
  return (
    <Lobby
      initial={{
        day,
        number: edition(day),
        now,
        next: Date.parse(dayOffset(day, 1)),
      }}
    />
  );
}
