import { Archive, BarChart3, CalendarDays, Trophy } from "lucide-react";
import { Table } from "./ui/table";
import dynamic from "next/dynamic";
import { awardTier, dailyMaximum } from "@/lib/scoring";
import type { State } from "@/lib/contracts";
import { formatDay } from "./home";
import { Button } from "./ui/button";

const RoundChart = dynamic(() => import("./round-chart"), { ssr: false });

export type PageView =
  "Daily challenge" | "Statistics" | "Leaderboard" | "Archive" | "Account";
export function Records({
  view,
  state,
  period,
  setPeriod,
  page,
  setPage,
  onPlay,
}: {
  view: PageView;
  state: State;
  period: string;
  setPeriod: (p: string) => void;
  page: number;
  setPage: (page: number) => void;
  onPlay: () => void;
}) {
  const history = state.history,
    games = state.summary.games;
  const pager = (more: boolean) =>
    (page > 1 || more) && (
      <div className="pager">
        <Button
          variant="outline"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </Button>
        <span>Page {page}</span>
        <Button
          variant="outline"
          disabled={!more}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </div>
    );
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
        <span className="kicker">Official standings</span>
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
        <p className="subtitle">
          {period === "daily"
            ? "Today’s official scores"
            : "Each edition contributes up to 700 adjusted points"}{" "}
          · Ties share a rank.
          {period === "weekly" && " Weeks begin Monday at 00:00 UTC."}
        </p>
        {state.personalRank && (
          <p className="personal-rank">
            Your position <b>#{state.personalRank.rank}</b> ·{" "}
            {state.personalRank.total.toLocaleString()} points
          </p>
        )}
        {state.leaders.length ? (
          <Table className="standings">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Player</th>
                <th>Points</th>
              </tr>
            </thead>
            <tbody>
              {state.leaders.map((entry, index) => (
                <tr key={index}>
                  <td>#{entry.rank}</td>
                  <th scope="row">
                    {entry.name}
                    {entry.mine && " (you)"}
                  </th>
                  <td>{entry.total.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          empty(
            Trophy,
            "The first seat is open.",
            "Finish a challenge to put your score on the board.",
          )
        )}
        {pager(state.more.leaders)}
      </section>
    );
  if (view === "Archive")
    return (
      <section className="content-page">
        <span className="kicker">Past editions</span>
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
                <div className="archive-link">
                  {a.officialTotal !== null && (
                    <small>
                      Official · {a.officialTotal}/
                      {dailyMaximum(a.scoringVersion).toLocaleString()}
                    </small>
                  )}
                  <a href={"/?practice=" + a.day}>
                    {a.practiceTotal === null
                      ? "Play practice"
                      : "Practice · " +
                        a.practiceTotal +
                        "/" +
                        dailyMaximum(a.scoringVersion).toLocaleString()}
                  </a>
                </div>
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
        {pager(state.more.archive)}
      </section>
    );
  return (
    <section className="content-page">
      <span className="kicker">Official record</span>
      <h1>Player statistics</h1>
      <p className="subtitle">
        {state.name} · Career scores use a 700-point scale.
      </p>
      <div className="mini-stats">
        {[
          ["Games played", games],
          ["Personal best", state.summary.best.toLocaleString()],
          ["Average score", state.summary.average.toLocaleString()],
          ["Correct answers", state.summary.accuracy + "%"],
          ["Longest streak", state.summary.longest + " days"],
          [
            "Current streak",
            state.streak + (state.streak === 1 ? " day" : " days"),
          ],
        ].map(([a, b]) => (
          <div key={a}>
            <small>{a}</small>
            <b>{b}</b>
          </div>
        ))}
      </div>
      {state.statistics && (
        <>
          {state.statistics.rarest && (
            <p className="best-answer">
              Rarest correct answer · <b>{state.statistics.rarest.name}</b> in{" "}
              {state.statistics.rarest.film} ·{" "}
              {
                awardTier(
                  state.statistics.rarest.points,
                  state.statistics.rarest.scoringVersion,
                ).label
              }{" "}
              · {state.statistics.rarest.points} pts
            </p>
          )}
          {games > 0 && (
            <div className="chart-grid">
              <section>
                <h2>Performance by round</h2>
                <p>Average award out of 100 and share of correct answers.</p>
                <RoundChart rounds={state.statistics.rounds} />
              </section>
              <section>
                <h2>Score distribution</h2>
                <p>Completed editions on the 700-point scale</p>
                {Array.from({ length: 7 }, (_, i) => {
                  const count =
                    state.statistics!.distribution.find((b) => b.band === i)
                      ?.games ?? 0;
                  return (
                    <div className="chart-row" key={i}>
                      <span>
                        {i * 100}–{i === 6 ? "700" : "<" + (i + 1) * 100}
                      </span>
                      <meter
                        aria-label={"Games in score band " + (i + 1)}
                        min={0}
                        max={games}
                        value={count}
                      />
                      <b>{count}</b>
                    </div>
                  );
                })}
              </section>
            </div>
          )}
          <p className="practice-summary">
            Archive practice · {state.statistics.practice.games} completed
            {state.statistics.practice.games > 0 &&
              " · Best " +
                state.statistics.practice.best.toLocaleString() +
                " / 700"}
          </p>
        </>
      )}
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
                <p>
                  {h.correct} / 7 correct · Daily rank #{h.rank}
                </p>
              </div>
              <b>
                {h.total.toLocaleString()} /{" "}
                {dailyMaximum(h.scoringVersion).toLocaleString()}
              </b>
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
      {pager(state.more.history)}
    </section>
  );
}
