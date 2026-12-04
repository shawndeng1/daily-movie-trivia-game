// Published editions keep their original scale, labels and share symbols.
export const discreteVersion = 3;
export const currentVersion = discreteVersion;
const classic = [
  { min: 100, label: "Common", symbol: "⬜", tone: "neutral" },
  { min: 350, label: "Uncommon", symbol: "🟨", tone: "amber" },
  { min: 550, label: "Rare", symbol: "🟩", tone: "green" },
  { min: 750, label: "Very rare", symbol: "🟦", tone: "blue" },
  { min: 900, label: "Legendary", symbol: "🟪", tone: "purple" },
];
export const discreteTiers = [
  {
    min: 10,
    label: "Blockbuster",
    symbol: "⬜",
    tone: "neutral",
    below: Infinity,
    fraction: 0,
  },
  {
    min: 15,
    label: "Box Office Hit",
    symbol: "🟦",
    tone: "blue",
    below: 0.28,
    fraction: 0,
  },
  {
    min: 30,
    label: "Fan Favourite",
    symbol: "🟩",
    tone: "green",
    below: 0.12,
    fraction: 0,
  },
  {
    min: 60,
    label: "Cult Classic",
    symbol: "🟪",
    tone: "purple",
    below: 0.055,
    fraction: 0.15,
  },
  {
    min: 85,
    label: "Hidden Gem",
    symbol: "🟨",
    tone: "amber",
    below: 0.025,
    fraction: 0.45,
  },
  {
    min: 100,
    label: "Deep Cut",
    symbol: "🟥",
    tone: "crimson",
    below: 0.008,
    fraction: 0.9,
  },
] as const;
export function tiersFor(version: number) {
  if (version === discreteVersion) return discreteTiers;
  if (version === 1 || version === 2) return classic;
  throw new Error("Unknown scoring version.");
}
export function dailyMaximum(version: number) {
  if (version === discreteVersion) return 700;
  if (version === 1 || version === 2) return 7000;
  throw new Error("Unknown scoring version.");
}
export function awardTier(points: number, version: number) {
  const tier = tiersFor(version).findLast((tier) =>
    version === discreteVersion
      ? points === tier.min
      : points >= tier.min && points <= 1000,
  );
  if (!tier || !Number.isInteger(points))
    throw new Error("Invalid correct award.");
  return tier;
}
