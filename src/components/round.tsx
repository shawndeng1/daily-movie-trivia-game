import { useRef, useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Clock3,
  Film,
  SkipForward,
  Star,
  Timer,
  Trophy,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { rarity, rarityLevel, tierNames, type Game } from "@/lib/contracts";
import { Button } from "./ui/button";

export type Act = (
  action: "answer" | "skip" | "timeout" | "next",
  answer?: string,
) => Promise<void>;
function Poster({ film }: { film: Game["film"] }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="poster">
      {film.poster && !failed ? (
        /* eslint-disable-next-line @next/next/no-img-element -- Both local fixtures and synchronized external posters have a fixed frame. */
        <img
          src={film.poster}
          alt={film.title + " poster"}
          fetchPriority="high"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="poster-fallback">
          <Film size={45} />
          <b>{film.title}</b>
          <span>{film.year}</span>
        </div>
      )}
    </div>
  );
}
export function Round({
  game,
  now,
  busy,
  act,
}: {
  game: Game;
  now: number;
  busy: boolean;
  act: Act;
}) {
  const [answer, setAnswer] = useState(""),
    ref = useRef<HTMLInputElement>(null),
    revealRef = useRef<HTMLHeadingElement>(null);
  const reduced = useReducedMotion(),
    seconds = Math.min(
      25,
      Math.max(0, Math.ceil((game.deadline - now) / 1000)),
    );
  useEffect(() => {
    if (game.phase === "play") ref.current?.focus();
    else revealRef.current?.focus();
  }, [game.phase, game.round]);
  const reveal = game.reveal;
  const performer = reveal?.name ? reveal : reveal?.example;
  const badge =
    reveal?.outcome === "correct"
      ? "Correct answer"
      : reveal?.outcome === "skip"
        ? "Round skipped"
        : reveal?.outcome === "timeout"
          ? "Time’s up"
          : "Incorrect answer";
  return (
    <motion.section
      initial={{ opacity: reduced ? 1 : 0 }}
      animate={{ opacity: 1 }}
      className="game-wrap"
    >
      <div className="game-top">
        <span className="kicker">
          <span className="live-dot" />{" "}
          {game.practice ? "ARCHIVE PRACTICE" : "NOW PLAYING"}
        </span>
        <span className="score">
          <Trophy size={18} />
          {game.total.toLocaleString()} <small>pts</small>
        </span>
      </div>
      <div className="progress-bars" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} className={i + 1 <= game.round ? "lit" : ""} />
        ))}
      </div>
      <div className="round-panel">
        <Poster key={game.film.id} film={game.film} />
        <div className="round-info">
          <div className="film-heading">
            <div className="kicker" id="round-number">
              ROUND {String(game.round).padStart(2, "0")} / 07{" "}
              <span className="divider">|</span> {tierNames[game.round - 1]}
            </div>
            <h1 id="movie-title">{game.film.title}</h1>
            <p className="film-meta">
              {[game.film.year, ...game.film.genres.slice(0, 2)].join("  ·  ")}
            </p>
          </div>
          {game.phase === "play" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (answer.trim() && !busy) void act("answer", answer);
              }}
            >
              <div className={"timer" + (seconds <= 5 ? " urgent" : "")}>
                <span>
                  <Timer size={17} />
                  Time remaining
                </span>
                <b>{seconds}s</b>
              </div>
              <span className="sr-only" role="status">
                {seconds > 0 && seconds <= 5
                  ? "Five seconds or less remaining"
                  : ""}
              </span>
              <div
                className={"timer-track" + (seconds <= 5 ? " urgent" : "")}
                aria-hidden="true"
              >
                <i style={{ width: (seconds / 25) * 100 + "%" }} />
              </div>
              <label htmlFor="actor">Name a credited cast member</label>
              <input
                id="actor"
                aria-describedby="movie-title round-number"
                ref={ref}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={120}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Actor’s full name"
                disabled={busy || seconds === 0}
              />
              <div className="actions">
                <Button disabled={busy || !answer.trim() || seconds === 0}>
                  {busy ? "Recording…" : "Submit answer"}{" "}
                  <ArrowRight size={17} />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy || seconds === 0}
                  onClick={() => void act("skip")}
                >
                  Skip <SkipForward size={15} />
                </Button>
              </div>
            </form>
          ) : (
            reveal && (
              <div className="answer-reveal">
                <h2
                  ref={revealRef}
                  tabIndex={-1}
                  className={
                    "outcome " + (reveal.outcome === "correct" ? "correct" : "")
                  }
                >
                  {reveal.outcome === "correct" ? (
                    <Check />
                  ) : reveal.outcome === "timeout" ? (
                    <Clock3 />
                  ) : (
                    <X />
                  )}
                  {badge}
                </h2>
                {performer && (
                  <div className="actor-detail">
                    {performer.photo && (
                      /* eslint-disable-next-line @next/next/no-img-element -- Optional provider profile. */
                      <img
                        src={performer.photo}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.hidden = true;
                        }}
                      />
                    )}
                    <div>
                      {reveal.example && <small>One credited answer</small>}
                      <h3>{performer.name}</h3>
                      <p>{performer.character}</p>
                    </div>
                  </div>
                )}
                {reveal.outcome === "incorrect" && (
                  <p>That name didn’t match a credited cast member.</p>
                )}
                <div className="points">
                  <Star size={17} /> +{reveal.points} points{" "}
                  {reveal.points > 0 && (
                    <span
                      className={"rarity-badge r" + rarityLevel(reveal.points)}
                    >
                      {rarity(reveal.points)}
                    </span>
                  )}
                </div>
                {reveal.percent !== null && (
                  <p>{reveal.percent}% of players picked this actor.</p>
                )}
                <Button disabled={busy} onClick={() => void act("next")}>
                  {busy
                    ? "Opening…"
                    : game.round === 7
                      ? "See my results"
                      : "Next movie"}
                  <ArrowRight size={17} />
                </Button>
              </div>
            )
          )}
        </div>
      </div>
    </motion.section>
  );
}
