import { describe, expect, it } from 'vitest';
import { makeRng } from '../src/games/rng';
import { ADULT_WORDS, CATEGORIES, pickDistinct, pickWords, WORDS, wordPool } from '../src/content/words';

describe('word bank', () => {
  it('has at least 600 family entries across the categories, all three difficulties each', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(600);
    for (const c of CATEGORIES) {
      const inCat = WORDS.filter((w) => w.cat === c.id);
      expect(inCat.length).toBeGreaterThanOrEqual(40);
      for (const d of ['easy', 'medium', 'hard'] as const) expect(inCat.some((w) => w.d === d)).toBe(true);
    }
  });

  it('has no duplicates and a separate ~100 entry adult list', () => {
    const all = [...WORDS, ...ADULT_WORDS].map((w) => w.w.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
    expect(ADULT_WORDS.length).toBeGreaterThanOrEqual(90);
    expect(ADULT_WORDS.every((w) => w.cat === 'adult')).toBe(true);
    expect(wordPool().some((w) => w.cat === 'adult')).toBe(false);
    expect(wordPool({ adult: true }).length).toBe(WORDS.length + ADULT_WORDS.length);
    expect(wordPool({ adultOnly: true }).length).toBe(ADULT_WORDS.length);
  });

  it('entries are short, trimmed, printable', () => {
    for (const w of [...WORDS, ...ADULT_WORDS]) {
      expect(w.w).toBe(w.w.trim());
      expect(w.w.length).toBeGreaterThan(1);
      expect(w.w.length).toBeLessThanOrEqual(28);
    }
  });

  it('pickDistinct is deterministic, distinct, and honours avoid', () => {
    const list = ['a', 'b', 'c', 'd', 'e', 'b'];
    const x = pickDistinct(makeRng(7), list, 4, ['c']);
    expect(pickDistinct(makeRng(7), list, 4, ['c'])).toEqual(x);
    expect(new Set(x).size).toBe(4);
    expect(x).not.toContain('c');
    expect(pickDistinct(makeRng(1), list, 10).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(pickDistinct(makeRng(1), list, 3, (s) => s < 'c').every((s) => s >= 'c')).toBe(true);
    expect(pickWords(makeRng(3), 5, { difficulty: ['easy'], categories: ['animals'] })).toHaveLength(5);
  });
});
