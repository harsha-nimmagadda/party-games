/** Deterministic picking helpers for content (always pass the game's seeded rng, never Math.random). */
import type { Rng } from '../games/types';

/**
 * Pick `n` distinct items from `list` in random order (partial Fisher-Yates), skipping anything in `avoid`
 * (a set/array of items, or a predicate), and duplicates within `list`. Returns fewer than `n` if the list runs out.
 * Deterministic for a given rng state.
 *
 *   const words = pickDistinct(rng, pool.map((e) => e.w), 5, s.usedWords);
 */
export function pickDistinct<T>(rng: Rng, list: readonly T[], n: number, avoid?: Iterable<T> | ((x: T) => boolean)): T[] {
  const skip = typeof avoid === 'function' ? avoid : (() => {
    const set = new Set<T>(avoid ?? []);
    return (x: T) => set.has(x);
  })();
  const seen = new Set<T>();
  const cands: T[] = [];
  for (const x of list) {
    if (seen.has(x) || skip(x)) continue;
    seen.add(x);
    cands.push(x);
  }
  const out: T[] = [];
  for (let i = 0; i < cands.length && out.length < n; i++) {
    const j = i + rng.int(cands.length - i);
    [cands[i], cands[j]] = [cands[j]!, cands[i]!];
    out.push(cands[i]!);
  }
  return out;
}

/** One random item (undefined for an empty list). */
export function pickOne<T>(rng: Rng, list: readonly T[]): T | undefined {
  return list.length ? list[rng.int(list.length)] : undefined;
}
