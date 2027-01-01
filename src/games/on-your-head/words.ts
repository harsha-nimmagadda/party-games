/** Small helpers for sentences and places. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Places, best first; equal scores share one (1, 1, 3). Null scores (people who left) get no place. */
export function places(scores: (number | null)[]): (number | null)[] {
  return scores.map((v) => (v === null ? null : 1 + scores.filter((o) => o !== null && o > v).length));
}
