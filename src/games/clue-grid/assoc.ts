/**
 * Word associations for the bots, built from the tag table in ./words.ts. Pure, no game state.
 *
 *  score(clue, wordId) says how strongly a clue points at a card:
 *    3   the clue is one of the card's tags ("honey" -> BEE)
 *    2   a stem match with a tag ("fishing" ~ "fish"), or the card is a tag of the clue word (clue "bee" -> HONEY)
 *    +   0 to 1.9 for how alike the clue and the card are: a clue is described by the tags of the cards it belongs to
 *        (clue "sea" ~ fish, beach, wave...), rare tags count more than common ones ("tusk" over "big")
 *  Bot diggers rank cards with it; bot navigators simulate that ranking to choose clues.
 */
import { normalizeWord } from '../util';
import { ENTRIES, WORD_ID } from './words';

export const norm = (w: string): string => normalizeWord(w, { plural: true });

/** The part of the score that comes from likeness alone never reaches a stem match. */
export const LIKE_MAX = 1.9;

type Vec = Map<string, number>;

const wordNorm: string[] = ENTRIES.map((e) => norm(e.word));
const wordTags: Set<string>[] = ENTRIES.map((e) => new Set(e.tags.map(norm)));
const byNorm = new Map<string, number>(wordNorm.map((w, i) => [w, i]));

/** Which cards carry a tag. */
const cardsOf = new Map<string, number[]>();
wordTags.forEach((tags, i) => {
  for (const t of tags) {
    const l = cardsOf.get(t);
    if (l) l.push(i);
    else cardsOf.set(t, [i]);
  }
});

/** Rare tags say more. */
const weight = (t: string): number => Math.log((ENTRIES.length + 1) / (1 + (cardsOf.get(t)?.length ?? 0)));

function unit(v: Vec): Vec {
  let n = 0;
  for (const x of v.values()) n += x * x;
  const len = Math.sqrt(n) || 1;
  for (const [k, x] of v) v.set(k, x / len);
  return v;
}

/** Each card as a direction in tag space (its own name counts as a tag: other cards may carry it). */
const cardVec: Vec[] = ENTRIES.map((_, i) => {
  const v: Vec = new Map();
  for (const t of wordTags[i]!) v.set(t, weight(t));
  v.set(wordNorm[i]!, weight(wordNorm[i]!));
  return unit(v);
});

/** Precomputed clue info: score many cards against one clue cheaply. */
export interface ClueInfo {
  c: string;
  /** Tags of the clue when it is itself a word of the table. */
  rel: ReadonlySet<string>;
  like: Vec;
}

const cache = new Map<string, ClueInfo>();
const NONE: ReadonlySet<string> = new Set();

export function clueInfo(clue: string): ClueInfo {
  const c = norm(clue);
  const hit = cache.get(c);
  if (hit) return hit;
  const id = byNorm.get(c);
  const like: Vec = new Map();
  const add = (v: Vec, k: number) => {
    for (const [t, x] of v) like.set(t, (like.get(t) ?? 0) + x * k);
  };
  const cards = cardsOf.get(c) ?? [];
  for (const i of cards) add(cardVec[i]!, 1 / cards.length);
  if (id !== undefined) add(cardVec[id]!, 1);
  const info: ClueInfo = { c, rel: id === undefined ? NONE : wordTags[id]!, like: unit(like) };
  // Players can type anything: only words the table knows are worth keeping (and their number is limited).
  if (like.size) cache.set(c, info);
  return info;
}

const known = (c: string): boolean => cardsOf.has(c) || byNorm.has(c);
const ENDINGS = ['s', 'y', 'ing', 'er', 'ed', 'ly', 'en', 'ful'];
function sameStem(a: string, b: string): boolean {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.startsWith(short) && ENDINGS.includes(long.slice(short.length));
}

export function score(ci: ClueInfo, id: number): number {
  const tags = wordTags[id];
  if (!tags || !ci.c) return 0;
  const { c, rel, like } = ci;
  let s = 0;
  if (tags.has(c)) s = 3;
  else {
    // "fishing" ~ "fish"; but "flow" and "flower" are two different known words.
    if (!known(c)) for (const t of tags) if (sameStem(c, t)) s = 2;
    if (rel.has(wordNorm[id]!)) s = Math.max(s, 2);
  }
  let dot = 0;
  for (const [t, x] of cardVec[id]!) dot += x * (like.get(t) ?? 0);
  return s + Math.min(LIKE_MAX, dot * LIKE_K);
}
const LIKE_K = 4;

/** All tags of a word. */
export const tagsOf = (id: number): readonly string[] => ENTRIES[id]?.tags ?? [];

/** Every clue the bots know: all tags and all map words, in a fixed order. */
export const VOCAB: readonly string[] = [...new Set([...ENTRIES.filter((e) => !e.adult).flatMap((e) => e.tags), ...ENTRIES.filter((e) => !e.adult).map((e) => e.word.toLowerCase())])];

/** Word id of a display word (or -1). */
export const idOf = (word: string): number => WORD_ID.get(word.toUpperCase()) ?? -1;
