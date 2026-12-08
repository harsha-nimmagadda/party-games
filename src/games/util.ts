/** Small validation helpers for parseAction / parseView / settings.parse, plus free-text helpers for party games. */
export const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
export const isInt = (x: unknown, min: number, max: number): x is number => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
export const clampInt = (x: unknown, min: number, max: number, fallback: number): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : fallback;
export const pick = <T extends string | number>(x: unknown, options: readonly T[], fallback: T): T => (options.includes(x as T) ? (x as T) : fallback);
export const bool = (x: unknown, fallback: boolean): boolean => (typeof x === 'boolean' ? x : fallback);
export const isIntArray = (x: unknown, len: number | null, min: number, max: number): x is number[] =>
  Array.isArray(x) && (len === null || x.length === len) && x.every((v) => isInt(v, min, max));
/** String of at most `max` chars (use for strings in views; actions should go through cleanText). */
export const isStr = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
export const isStrArray = (x: unknown, len: number | null, max: number): x is string[] =>
  Array.isArray(x) && (len === null || x.length === len) && x.every((v) => isStr(v, max));
/** JSON size in characters (for budget checks in tests). */
export const jsonSize = (x: unknown): number => JSON.stringify(x)?.length ?? 0;

// ---- free text --------------------------------------------------------------------------------

// C0/C1 controls, zero-width and bidi override characters (they can be used to spoof or hide text).
const CTRL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

/**
 * Clean untrusted player text for an action: strips control / zero-width / bidi characters, collapses whitespace
 * (newlines become spaces unless `multiline`), trims and caps the length. Returns null if nothing is left.
 * Always use this in parseAction for answers, clues, guesses, captions...; render the result with textContent.
 */
export function cleanText(x: unknown, maxLen: number, opts: { multiline?: boolean } = {}): string | null {
  if (typeof x !== 'string') return null;
  let s = x.slice(0, maxLen * 4);
  if (opts.multiline) {
    s = s.replace(/\r\n?/g, '\n');
    s = s.replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n');
    s = s.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '');
  } else {
    s = s.replace(/\s+/g, ' ').replace(CTRL, '');
  }
  s = s.trim();
  // Cap by code points so we never split a surrogate pair.
  const cps = Array.from(s);
  if (cps.length > maxLen) s = cps.slice(0, maxLen).join('').trim();
  return s.length > 0 ? s : null;
}

/**
 * Canonical form for comparing guesses: lower case, diacritics removed (é -> e), "&" -> "and", punctuation and
 * spaces removed, leading article (a / an / the) dropped. "The Eiffel-Tower!" and "eiffel tower" both give
 * "eiffeltower". With `plural: true` a trailing plural is also dropped ("cats" -> "cat", "boxes" -> "box",
 * "berries" -> "berry"), so near-miss plurals count as the same word.
 */
export function normalizeWord(x: string, opts: { plural?: boolean } = {}): string {
  let s = x.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  s = s.replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(the|a|an) (?=\S)/, '');
  if (opts.plural) s = s.split(' ').map(singular).join(' ');
  return s.replace(/ /g, '');
}

function singular(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(ches|shes|sses|xes|zes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1);
  return w;
}

/** True if two guesses mean the same word (see normalizeWord). Empty strings never match. */
export function sameWord(a: string, b: string, opts: { plural?: boolean } = { plural: true }): boolean {
  const x = normalizeWord(a, opts);
  return x.length > 0 && x === normalizeWord(b, opts);
}
