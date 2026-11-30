export interface CastMember {
  id: number;
  name: string;
  character: string;
  billing: number;
  popularity: number;
  aliases: string[];
  photo: string | null;
}
export interface FrozenActor extends CastMember {
  points: number;
}
export function normalizeName(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}
function oneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a === b) return true;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length)
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] &&
        a[i + 1] === b[i] &&
        a.slice(i + 2) === b.slice(i + 2))
    );
  return a.length > b.length
    ? a.slice(i + 1) === b.slice(i)
    : a.slice(i) === b.slice(i + 1);
}
export function matchActor<T extends CastMember>(
  answer: string,
  cast: T[],
): T | undefined {
  const input = normalizeName(answer);
  if (!input) return;
  const compact = input.replaceAll(" ", "");
  const names = cast.map((actor) => ({
    actor,
    names: [actor.name, ...actor.aliases].map(normalizeName),
  }));
  const exact = names.filter((row) =>
    row.names.some((n) => n.replaceAll(" ", "") === compact),
  );
  if (exact.length) return exact.length === 1 ? exact[0].actor : undefined;
  const words = input.split(" ");
  if (words.length < 2 || compact.length < 7) return;
  const fuzzy = names.filter((row) =>
    row.names.some((name) => {
      const parts = name.split(" ");
      return (
        parts.length === words.length &&
        parts.every(
          (p, i) =>
            p === words[i] ||
            (Math.min(p.length, words[i].length) >= 3 && oneEdit(p, words[i])),
        ) &&
        parts.filter((p, i) => p !== words[i]).length === 1
      );
    }),
  );
  return fuzzy.length === 1 ? fuzzy[0].actor : undefined;
}
export function freezeScores(
  cast: CastMember[],
  counts: Record<number, number>,
  priorStrength = 40,
  attempts = Object.values(counts).reduce((sum, n) => sum + n, 0),
): FrozenActor[] {
  const weights = cast.map(
    (a) =>
      (1 + Math.log1p(Math.max(0, a.popularity)) * 0.22) /
      Math.pow(1 + a.billing, 1.28),
  );
  const weightTotal = weights.reduce((a, b) => a + b, 0);
  return cast.map((actor, i) => {
    const p =
      ((counts[actor.id] || 0) + (priorStrength * weights[i]) / weightTotal) /
      (attempts + priorStrength);
    const points = Math.max(
      100,
      Math.min(1000, Math.round(1000 - 900 * Math.sqrt(p))),
    );
    return { ...actor, points };
  });
}
export const isoDay = (date = new Date()) => date.toISOString().slice(0, 10);
export const dayOffset = (day: string, n: number) =>
  isoDay(new Date(Date.parse(day) + n * 86400000));
export const edition = (day: string) =>
  Math.floor((Date.parse(day) - Date.UTC(2026, 0, 1)) / 86400000) + 1;
