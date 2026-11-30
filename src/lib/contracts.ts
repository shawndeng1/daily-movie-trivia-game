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
  day: string;
  round: number;
  phase: "play" | "reveal" | "results";
  deadline: number;
  total: number;
  film: Film;
  reveal?: Reveal;
  rounds?: Reveal[];
  rank?: number;
  percentile?: number | null;
}
export interface RecordEntry {
  day: string;
  total: number;
  correct: number;
}
export interface RankEntry {
  name: string;
  total: number;
  mine: boolean;
  rank: number;
}
export interface State {
  day: string;
  number: number;
  now: number;
  next: number;
  name: string;
  game: Game | null;
  history: RecordEntry[];
  streak: number;
  archive: { day: string; number: number; players: number }[];
  leaders: RankEntry[];
}
export function rarity(points: number) {
  return points >= 900
    ? "Legendary"
    : points >= 750
      ? "Very rare"
      : points >= 550
        ? "Rare"
        : points >= 350
          ? "Uncommon"
          : "Common";
}
export const tierNames = [
  "Blockbuster",
  "Audience favorite",
  "Popular",
  "Moderate",
  "Challenging",
  "Difficult",
  "Expert",
];
export function shareText(
  dayNumber: number,
  rounds: Reveal[],
  percentile: number | null | undefined,
  url: string,
) {
  const blocks = rounds.map(
    (r) =>
      (r.points >= 900
        ? "🟪"
        : r.points >= 750
          ? "🟦"
          : r.points >= 550
            ? "🟩"
            : r.points
              ? "🟨"
              : "🟥") +
      " " +
      r.points,
  );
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
