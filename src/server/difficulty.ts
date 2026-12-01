// Cold-start estimates of the chance of naming *any* performer in 25 seconds.
export interface Recognition {
  votes: number;
  popularity: number;
  year: number;
  castRecognition: number;
  franchise: string | null;
  curatedTier: number | null;
  attempts: number;
  successes: number;
}
function logScale(value: number, ceiling: number) {
  return Math.min(1, Math.log1p(Math.max(0, value)) / Math.log1p(ceiling));
}
export function estimatedSuccess(f: Recognition, year: number) {
  const breadth = logScale(f.votes, 20000);
  const age = Math.max(0, year - f.year);
  // A widely voted back-catalog film has had time to reach multiple audiences.
  const stayingPower = breadth * Math.min(age / 15, 1);
  let prior =
    0.04 +
    0.42 * breadth ** 2 +
    0.24 * logScale(f.castRecognition, 70) +
    0.1 * stayingPower +
    0.07 * logScale(f.popularity, 100) +
    (f.franchise ? 0.06 : 0);
  if (f.curatedTier !== null)
    prior = 0.6 * prior + 0.4 * (1 - (f.curatedTier - 0.5) / 7);
  return (prior * 80 + f.successes) / (80 + f.attempts);
}
