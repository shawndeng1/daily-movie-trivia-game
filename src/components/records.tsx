import { Archive, BarChart3, CalendarDays, Trophy } from "lucide-react";
import type { State } from "@/lib/contracts";
import { formatDay } from "./home";
import { Button } from "./ui/button";

export type PageView =
  "Daily challenge" | "Statistics" | "Leaderboard" | "Archive";
export function Records({
  view,
  state,
  period,
  setPeriod,
  onPlay,
}: {
  view: PageView;
  state: State;
  period: string;
  setPeriod: (p: string) => void;
  onPlay: () => void;
}) {
  const history = state.history,
    games = history.length;
  const empty = (Icon: typeof Trophy, title: string, description: string) => (
    <div className="empty">
      <Icon size={30} />
      <h3>{title}</h3>
      <p>{description}</p>
      <Button variant="outline" onClick={onPlay}>
        Daily challenge
      </Button>
    </div>
  );
  if (view === "Leaderboard")
    return (
      <section className="content-page">
        <span className="kicker">
          <Trophy size={17} /> THE STANDINGS
        </span>
        <h1>Leaderboard</h1>
        <div className="tabs">
          {["daily", "weekly", "monthly", "all"].map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              aria-pressed={p === period}
            >
              {p === "all" ? "All time" : p}
            </button>
          ))}
        </div>
        {state.leaders.length ? (
          <div className="table-list">
            <div className="table-head">
              <span>Rank</span>
              <span>Player</span>
              <span>Points</span>
            </div>
            {state.leaders.map((l, i) => (
              <div className="table-row" key={i}>
                <span>#{l.rank}</span>
                <strong>
                  {l.name}
                  {l.mine ? " (you)" : ""}
                </strong>
                <b>{l.total.toLocaleString()}</b>
              </div>
            ))}
          </div>
        ) : (
          empty(
            Trophy,
            "The first seat is open.",
            "Finish a challenge to put your score on the board.",
          )
        )}
      </section>
    );
  if (view === "Archive")
    return (
      <section className="content-page">
        <span className="kicker">
          <Archive size={17} /> PAST SCREENINGS
        </span>
        <h1>Challenge archive</h1>
        {state.archive.length ? (
          <div className="table-list">
            {state.archive.map((a) => (
              <div className="archive-row" key={a.day}>
                <CalendarDays />
                <div>
                  <strong>Daily Challenge № {a.number}</strong>
                  <p>{formatDay(a.day, true)}</p>
                </div>
                <b>
                  {history
                    .find((h) => h.day === a.day)
                    ?.total.toLocaleString() ?? "Unplayed"}
                </b>
              </div>
            ))}
          </div>
        ) : (
          empty(
            Archive,
            "The archive opens tomorrow.",
            "Past daily challenges will appear here after the next UTC reset.",
          )
        )}
      </section>
    );
  return (
    <section className="content-page">
      <span className="kicker">
        <BarChart3 size={17} /> YOUR RECORD
      </span>
      <h1>Player statistics</h1>
      <p className="subtitle">{state.name}</p>
      <div className="mini-stats">
        {[
          ["Games played", games],
          [
            "Personal best",
            Math.max(0, ...history.map((h) => h.total)).toLocaleString(),
          ],
          [
            "Average score",
            games
              ? Math.round(history.reduce((a, b) => a + b.total, 0) / games)
              : 0,
          ],
          [
            "Correct answers",
            (games
              ? Math.round(
                  (100 * history.reduce((a, b) => a + b.correct, 0)) /
                    (7 * games),
                )
              : 0) + "%",
          ],
          ["Current streak", state.streak + (state.streak === 1 ? " day" : " days")],
        ].map(([a, b]) => (
          <div key={a}>
            <small>{a}</small>
            <b>{b}</b>
          </div>
        ))}
      </div>
      <div className="section-title">
        <h2>Daily history</h2>
        <span />
      </div>
      {games ? (
        <div className="table-list">
          {history.map((h) => (
            <div className="archive-row" key={h.day}>
              <CalendarDays />
              <div>
                <strong>{formatDay(h.day, true)}</strong>
                <p>{h.correct} / 7 correct</p>
              </div>
              <b>{h.total.toLocaleString()} pts</b>
            </div>
          ))}
        </div>
      ) : (
        empty(
          BarChart3,
          "Your record starts here.",
          "Complete your first daily challenge to see your score history.",
        )
      )}
    </section>
  );
}
