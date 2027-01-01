/** Texts: tidying what people type so that nobody's typing gives a fib away, and deciding when two answers are the same. */
import { normalizeWord } from '../util';
import { BLANK, type FibQ } from './questions';

export const norm = (x: string): string => normalizeWord(x, { plural: true });
const words = (x: string): string[] => x.trim().split(/\s+/).map(norm).filter(Boolean);

const NUMBERS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
function digits(x: string): string {
  const w = x.toLowerCase().split(/[\s-]+/).filter((v) => v !== 'and' && v !== 'a');
  if (!w.length || w.length > 4 || !w.every((v) => v in NUMBERS)) return x;
  let n = 0;
  for (const v of w) n = v === 'hundred' ? Math.max(1, n) * 100 : n + NUMBERS[v]!;
  return String(n);
}

/**
 * How an answer goes on its label: without quotes, a full stop, or an article or word that the fact itself already has
 * around the blank; numbers as digits. Otherwise small habits would tell a typed fib from the museum's own answer.
 */
export function tidy(text: string, prompt: string): string {
  const i = prompt.indexOf(BLANK);
  const before = prompt.slice(0, Math.max(0, i));
  const after = norm(prompt.slice(i + BLANK.length).match(/^[\s"]*([\p{L}\d]+)/u)?.[1] ?? '');
  let t = text.trim().replace(/^["'“”‘’]+|["“”]+$/g, '');
  if (!/\b\p{L}\.\p{L}\.$/u.test(t)) t = t.replace(/[\s.,;:!?…]+$/u, '');
  if (/\b(a|an|the|its|their|his)\s+["“]?$/i.test(before)) t = t.replace(/^(a|an|the|its|their|his)\s+(?=\S)/i, '');
  const w = t.split(/\s+/);
  if (w.length > 1 && after && norm(w[w.length - 1]!) === after) t = w.slice(0, -1).join(' ');
  t = digits(t.replace(/^(\d{1,3}),(?=\d{3}$)/, '$1'));
  return norm(t) ? t : text;
}

/** The label as everybody sees it: all capitals, so that "Dog", "dog" and the museum's own way of writing look alike. */
export const label = (text: string): string => text.toUpperCase();

function lev(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Two letters swapped ("hores"), or a doubled letter too many or too few ("appple"). */
function slip(a: string, b: string): boolean {
  const single = (x: string) => x.replace(/(.)\1+/g, '$1');
  if (single(a) === single(b)) return true;
  if (a.length !== b.length) return false;
  const d = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter((i) => i >= 0);
  return d.length === 2 && d[1] === d[0]! + 1 && a[d[0]!] === b[d[1]!] && a[d[1]!] === b[d[0]!];
}

/** Same answer, allowing a typo on longer words (normalized: case, articles, punctuation, plurals). */
export function closeEnough(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (/\d/.test(x + y)) return false; // 1912 is not a typo for 1913
  const len = Math.min(x.length, y.length);
  if (len >= 4 && (slip(x, y) || slip(normalizeWord(a), normalizeWord(b)))) return true;
  const cap = len >= 10 ? 2 : len >= 6 ? 1 : 0;
  return cap > 0 && lev(x, y, cap) <= cap;
}

/** Duplicate fibs: same words after normalizing (no typo tolerance, so "horses" and "houses" stay apart). */
export const sameLie = (a: string, b: string): boolean => norm(a) !== '' && norm(a) === norm(b);

/** All words of `part`, in order and next to each other, inside `whole`: "a big coffee pot" holds "coffee pot". */
function holds(whole: string, part: string): boolean {
  const p = words(part).join(' ');
  return p.length >= 3 && ` ${words(whole).join(' ')} `.includes(` ${p} `);
}

/** Really the true answer (or one that would also be true), with a typo or a few extra words. */
export function isTruth(f: FibQ, lie: string): boolean {
  const t = tidy(lie, f.q);
  return [f.a, ...(f.alt ?? [])].some((a) => closeEnough(t, a) || closeEnough(lie, a)) || holds(t, f.a);
}
