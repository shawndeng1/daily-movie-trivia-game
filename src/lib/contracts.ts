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
  practice?: true;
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
  rank: number;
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
    rarest: { name: string; film: string; points: number } | null;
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
    day: string;
    number: number;
    players: number;
    officialTotal: number | null;
    practiceTotal: number | null;
  }[];
  leaders: RankEntry[];
}
export const rarityTiers = [
  { min: 100, label: "Common", symbol: "⬜" },
  { min: 350, label: "Uncommon", symbol: "🟨" },
  { min: 550, label: "Rare", symbol: "🟩" },
  { min: 750, label: "Very rare", symbol: "🟦" },
  { min: 900, label: "Legendary", symbol: "🟪" },
];
export function rarityLevel(points: number) {
  return rarityTiers.reduce(
    (level, tier, i) => (points >= tier.min ? i : level),
    0,
  );
}
export function rarity(points: number) {
  return rarityTiers[rarityLevel(points)].label;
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
      (r.points ? rarityTiers[rarityLevel(r.points)].symbol : "🟥") +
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

// Wait for already-received commands to settle before recording a timeout.
export const settlementMs = 1500;
