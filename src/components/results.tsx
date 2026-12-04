import { useEffect, useRef, useState } from "react";
import { Award, ChevronDown, Share2, Trophy } from "lucide-react";
import { Poster } from "./round";
import { dailyMaximum, awardTier } from "@/lib/scoring";
import { shareText, type State } from "@/lib/contracts";
import { Button } from "./ui/button";
import { countdown } from "./home";
export function Results({ state, now }: { state: State; now: number }) {
  const game = state.game!,
    rounds = game.rounds ?? [],
    [message, setMessage] = useState(""),
    [manual, setManual] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const rarest = rounds
    .filter((r) => r.points > 0)
    .sort((a, b) => b.points - a.points)[0];
  async function share() {
    const text = shareText(
      state.number,
      rounds,
      game.percentile,
      window.location.origin,
      game.scoringVersion,
    );
    try {
      if (navigator.share) {
        await navigator.share({ text });
        setMessage("Shared");
      } else {
        await navigator.clipboard.writeText(text);
        setMessage("Copied to clipboard");
      }
      void fetch("/api/game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "shared", day: game.day }),
        keepalive: true,
      }).catch(() => {});
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setManual(text);
        setMessage("Select and copy your results below.");
      }
    }
  }
  return (
    <section className="content-page">
      <p className="kicker">
        <Award size={17} />{" "}
        {game.practice ? "ARCHIVE PRACTICE" : "DAILY CHALLENGE"} №{" "}
        {state.number}
      </p>
      <h1 ref={title} tabIndex={-1}>
        That’s a wrap.
      </h1>
      <div className="result-banner">
        <div>
          <span className="kicker">FINAL SCORE</span>
          <h2>
            {game.total.toLocaleString()}{" "}
            <small>
              / {dailyMaximum(game.scoringVersion).toLocaleString()}
            </small>
          </h2>
          <div className="score-strip" aria-hidden="true">
            {rounds.map((r) => (
              <i
                key={r.round}
                data-tone={
                  r.points
                    ? awardTier(r.points, game.scoringVersion).tone
                    : "miss"
                }
              />
            ))}
          </div>
          <p>
            {rounds.filter((r) => r.outcome === "correct").length} of 7 correct
            {game.practice
              ? " · Practice result"
              : " · Leaderboard #" + game.rank}
            {game.percentile ? ` · Top ${game.percentile}%` : ""}
          </p>
        </div>
        {!game.practice && (
          <Button onClick={share}>
            <Share2 size={17} />
            Share results
          </Button>
        )}
      </div>
      <p role="status">{message}</p>
      {manual && (
        <textarea aria-label="Spoiler-free results" readOnly value={manual} />
      )}
      {!game.practice && (
        <div className="mini-stats">
          <div>
            <small>Daily streak</small>
            <b>
              {state.streak} {state.streak === 1 ? "day" : "days"}
            </b>
          </div>
          <div>
            <small>Personal best / 700</small>
            <b>{state.summary.best.toLocaleString()}</b>
          </div>
          <div>
            <small>Next challenge</small>
            <b>{countdown(state.next - now)}</b>
          </div>
        </div>
      )}
      {rarest && (
        <div className="highlight">
          <Trophy size={21} />
          <span>
            Rarest pick <b>{rarest.name}</b> ·{" "}
            {awardTier(rarest.points, game.scoringVersion).label} ·{" "}
            {rarest.points} points
          </span>
        </div>
      )}
      <div className="section-title">
        <h2>Your seven films</h2>
        <span />
      </div>
      <div className="results-list">
        {rounds.map((r) => (
          <details key={r.round}>
            <summary>
              <small>{String(r.round).padStart(2, "0")}</small>
              <Poster film={r.film} />
              <strong>{r.film.title}</strong>
              <b
                data-tone={
                  r.points
                    ? awardTier(r.points, game.scoringVersion).tone
                    : "miss"
                }
              >
                {r.points} pts
              </b>
              <ChevronDown size={16} />
            </summary>
            <div>
              <p>
                Your answer ·{" "}
                {r.name ??
                  {
                    skip: "Skipped",
                    timeout: "Timed out",
                    incorrect: "Incorrect",
                    correct: "Correct",
                  }[r.outcome]}
                {r.character ? " as " + r.character : ""}
              </p>
              {r.points > 0 && (
                <p>
                  {awardTier(r.points, game.scoringVersion).label} · {r.points}{" "}
                  points
                </p>
              )}
              <p>Most guessed · {r.common ?? "No correct guesses yet"}</p>
              <p>Other rare picks · {r.alternatives.join(", ")}</p>
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
