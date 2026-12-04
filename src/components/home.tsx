import { ArrowRight } from "lucide-react";
import type { State } from "@/lib/contracts";
import { dailyMaximum, tiersFor } from "@/lib/scoring";
import { Button } from "./ui/button";

export function countdown(ms: number) {
  const n = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
export function formatDay(day: string, short = false) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: short ? undefined : "long",
    month: short ? "short" : "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(day + "T12:00:00Z"));
}
export function Rules({ version }: { version: number }) {
  return (
    <section className="rules">
      <h2>How to play</h2>
      <ol>
        <li>Each edition has seven films. You have 25 seconds per film.</li>
        <li>Enter the full name of any credited cast member, then submit.</li>
        <li>
          Less common answers earn more points. A perfect edition earns{" "}
          {dailyMaximum(version).toLocaleString()}.
        </li>
      </ol>
    </section>
  );
}

export function Home({
  info,
  now,
  game,
  busy,
  onPlay,
  version,
}: {
  info: Pick<State, "day" | "number" | "next">;
  now: number;
  game: State["game"];
  busy: boolean;
  onPlay: () => void;
  version?: number;
}) {
  return (
    <div className="daily-page">
      <div className="edition-line">
        <span>
          Daily challenge <b>№ {String(info.number).padStart(3, "0")}</b>
        </span>
        <time dateTime={info.day}>{formatDay(info.day)}</time>
      </div>
      <section className="marquee">
        <div className="hero-copy">
          <h1>
            The daily
            <br />
            <em>screening.</em>
          </h1>
          <p>
            Seven films. Name a cast member from each one. The rarer your pick,
            the more you score.
          </p>
          <Button disabled={busy} onClick={onPlay}>
            {busy
              ? "Loading challenge…"
              : game?.phase === "results"
                ? "View results"
                : game
                  ? "Resume challenge"
                  : "Play today's challenge"}
            <ArrowRight size={17} />
          </Button>
          <div className="game-facts">
            <span>25s per film</span>
            {version && (
              <span>{dailyMaximum(version).toLocaleString()} max points</span>
            )}
          </div>
        </div>
        <div className="camera-plate" aria-hidden="true" />
      </section>
      {version && (
        <section className="rarity-guide" aria-labelledby="scale-title">
          <div className="scale-heading">
            <h2 id="scale-title">The rarity scale</h2>
            <small>Next edition in {countdown(info.next - now)}</small>
          </div>
          <ol>
            {tiersFor(version).map((tier) => (
              <li key={tier.min} data-tone={tier.tone}>
                <strong>
                  {tier.min}
                  <small>{version < 3 ? "+ " : " "}pts</small>
                </strong>
                <span>{tier.label}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
