/** Votes as plain numbers: no DOM, safe to use in an engine. */
import type { Seat } from '../types';

/** Votes needed when "more than `share` of the voters" must agree (1/2 = a majority, 2/3 = a strong majority). */
export const needed = (voters: number, share: number): number => Math.floor(voters * share + 1e-9) + 1;

export interface Tally {
  /** Votes per seat. */
  counts: number[];
  /** The highest count (0 = nobody voted). */
  top: number;
  /** Everyone with the highest count; empty if nobody voted. More than one = a tie. */
  leaders: Seat[];
}

/** `picks[voter]` = chosen seat, or a negative number for "no vote". Only the seats in `voters` count. */
export function tally(n: number, picks: readonly number[], voters: readonly Seat[]): Tally {
  const counts = Array<number>(n).fill(0);
  for (const v of voters) {
    const t = picks[v] ?? -1;
    if (t >= 0 && t < n) counts[t]!++;
  }
  const top = Math.max(0, ...counts);
  return { counts, top, leaders: top > 0 ? counts.flatMap((c, i) => (c === top ? [i] : [])) : [] };
}

/** "Kim", "Kim and Sam", "Kim, Sam and 3 more". */
export function shortList(names: readonly string[], max = 3): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= max) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.slice(0, max - 1).join(', ')} and ${names.length - max + 1} more`;
}
