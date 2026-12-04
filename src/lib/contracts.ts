import { awardTier, discreteVersion } from "./scoring";
export type Outcome = "correct" | "incorrect" | "skip" | "timeout";
export interface Film {
  id: number;
  title: string;
  year: number;
  poster: string;
  genres: string[];
}
export interface Reveal {
  round: number;
  film: Film;
  outcome: Outcome;
  points: number;
  name: string | null;
  character: string | null;
  photo: string | null;
  percent: number | null;
  common: string | null;
  alternatives: string[];
  example?: { name: string; character: string; photo: string | null };
}
export interface Game {
  scoringVersion: number;
  practice?: true;
  day: string;
  round: number;
  phase: "play" | "reveal" | "results";
  deadline: number;
  total: number;
  film: Pick<Film, "title" | "year">;
  reveal?: Reveal;
  rounds?: Reveal[];
  rank?: number;
  percentile?: number | null;
}
export interface RecordEntry {
  scoringVersion: number;
  day: string;
  total: number;
  correct: number;
  rank: number;
}
export interface RankEntry {
  name: string;
  total: number;
  mine: boolean;
  rank: number;
}
export interface State {
  scoringVersion: number;
  day: string;
  number: number;
  now: number;
  next: number;
  name: string;
  game: Game | null;
  history: RecordEntry[];
  streak: number;
  summary: {
    games: number;
    best: number;
    average: number;
    accuracy: number;
    longest: number;
  };
  statistics?: {
    rounds: { round: number; average: number; accuracy: number }[];
    distribution: { band: number; games: number }[];
    rarest: {
      name: string;
      film: string;
      points: number;
      scoringVersion: number;
    } | null;
    practice: { games: number; best: number };
  };
  personalRank: RankEntry | null;
  more: { leaders: boolean; archive: boolean; history: boolean };
  account?: {
    email: string;
    emailVerified: boolean;
    publishName: boolean;
  } | null;
  googleEnabled?: boolean;
  archive: {
    scoringVersion: number;
    day: string;
    number: number;
    players: number;
    officialTotal: number | null;
    practiceTotal: number | null;
  }[];
  leaders: RankEntry[];
}
export function shareText(
  dayNumber: number,
  rounds: Reveal[],
  percentile: number | null | undefined,
  url: string,
  version: number,
) {
  const blocks = rounds.map(
    (r) =>
      (r.points
        ? awardTier(r.points, version).symbol
        : version === discreteVersion
          ? "⬛"
          : "🟥") +
      " " +
      r.points,
  );
  if (version === discreteVersion) {
    const total = rounds.reduce((sum, round) => sum + round.points, 0);
    const correct = rounds.filter(
      (round) => round.outcome === "correct",
    ).length;
    return [
      `Cast Call #${String(dayNumber).padStart(3, "0")}`,
      "",
      ...blocks,
      "",
      `${total}/700 · ${correct}/7`,
      "",
      url,
    ].join("\n");
  }
  return [
    `🎬 Cast Call · Daily Challenge #${dayNumber}`,
    ...blocks,
    `Total: ${rounds.reduce((s, r) => s + r.points, 0).toLocaleString("en-US")} / 7,000`,
    `${rounds.filter((r) => r.outcome === "correct").length}/7 correct`,
    percentile ? `Top ${percentile}%` : "",
    url,
  ]
    .filter(Boolean)
    .join("\n");
}

// Wait for already-received commands to settle before recording a timeout.
export const settlementMs = 1500;
