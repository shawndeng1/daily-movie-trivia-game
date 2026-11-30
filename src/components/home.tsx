import {
  ArrowRight,
  Clapperboard,
  Clock3,
  Film,
  ListVideo,
  Play,
  ScanFace,
  Sparkles,
  Ticket,
  Trophy,
} from "lucide-react";
import type { State } from "@/lib/contracts";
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
const rules = [
  {
    Icon: Clapperboard,
    title: "Meet the movie",
    text: "Seven films, one at a time. Each round goes a little deeper into cinema.",
  },
  {
    Icon: ScanFace,
    title: "Name a cast member",
    text: "You have 25 seconds to name any credited actor from the film.",
  },
  {
    Icon: Sparkles,
    title: "Go for rarity",
    text: "The less obvious your pick, the more you score. Earn up to 1,000 points per film.",
  },
];
export function Rules() {
  return (
    <section className="rules" id="how-to-play">
      <div className="section-title">
        <h2>How to play</h2>
        <span />
      </div>
      <div className="rule-grid">
        {rules.map(({ Icon, title, text }, i) => (
          <article className="rule-card" key={title}>
            <div className={"rule-icon tone-" + i}>
              <Icon size={23} strokeWidth={1.65} />
            </div>
            <h3>{title}</h3>
            <p>{text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
export function Home({
  info,
  now,
  game,
  busy,
  onPlay,
}: {
  info: Pick<State, "day" | "number" | "next">;
  now: number;
  game: State["game"];
  busy: boolean;
  onPlay: () => void;
}) {
  const edition = String(info.number).padStart(3, "0");
  return (
    <>
      <div className="lobby-date">
        <div>
          <span className="live-dot" /> DAILY SCREENING
        </div>
        <time>{formatDay(info.day)}</time>
      </div>
      <section className="marquee">
        <div className="hero">
          <div className="hero-copy">
            <div className="edition">
              <Ticket size={15} /> DAILY CHALLENGE <b>№ {edition}</b>
            </div>
            <h1>
              The Daily
              <br />
              <em>Cast Call</em>
            </h1>
            <p>
              Name a cast member from each film.
              <br />
              The rarer your pick, the higher your score.
            </p>
            <Button disabled={busy} onClick={onPlay}>
              <Play size={15} fill="currentColor" />
              {busy
                ? "Loading challenge…"
                : game?.phase === "results"
                  ? "View results"
                  : game
                    ? "Resume challenge"
                    : "Play today's challenge"}
              <ArrowRight size={17} />
            </Button>
          </div>
        </div>
        <div className="facts">
          <div>
            <Film />
            <span>
              <strong>7</strong> films
            </span>
          </div>
          <div>
            <Clock3 />
            <span>
              <strong>25s</strong> per round
            </span>
          </div>
          <div>
            <Trophy />
            <span>
              <strong>7,000</strong> max points
            </span>
          </div>
          <div className="reset">
            <span>Next challenge</span>
            <strong>{countdown(info.next - now)}</strong>
          </div>
        </div>
      </section>
      <Rules />
      <div className="rarity-strip">
        <span>
          <ListVideo size={17} /> Rarity scale
        </span>
        <div>
          {["Common", "Uncommon", "Rare", "Very rare", "Legendary"].map(
            (v, i) => (
              <span className={"rarity r" + i} key={v}>
                <i />
                {v}
              </span>
            ),
          )}
        </div>
      </div>
    </>
  );
}
