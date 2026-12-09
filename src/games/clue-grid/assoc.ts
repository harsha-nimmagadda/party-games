/**
 * Word associations for the bots, built from the tag table in ./words.ts. Pure, no state.
 *
 *  score(clue, wordId) says how strongly a clue points at a card:
 *    3   the clue is one of the card's tags ("honey" -> BEE)
 *    2   a stem match with a tag ("fishing" ~ "fish"), or the card is a tag of the clue word (clue "bee" -> HONEY)
 *    +.5 per tag shared between the clue word and the card (clue "dog" -> CAT: pet, fur, tail), at most +1.5
 *  Bot diggers rank cards with it; bot navigators simulate that ranking to choose safe clues.
 */
import { normalizeWord } from '../util';
import { ENTRIES, WORD_ID } from './words';

export const norm = (w: string): string => normalizeWord(w, { plural: true });

const wordTags: Set<string>[] = ENTRIES.map((e) => new Set(e.tags.map(norm)));
const wordNorm: string[] = ENTRIES.map((e) => norm(e.word));
const byNorm = new Map<string, number>(ENTRIES.map((e, i) => [norm(e.word), i]));

/** Tags of the clue when the clue is itself a word of the table (empty set otherwise). */
function relatedOf(c: string): Set<string> {
  const id = byNorm.get(c);
  return id === undefined ? new Set() : wordTags[id]!;
}

/** Precomputed clue info: score many cards against one clue cheaply. */
export interface ClueInfo {
  c: string;
  rel: Set<string>;
}

export const clueInfo = (clue: string): ClueInfo => {
  const c = norm(clue);
  return { c, rel: relatedOf(c) };
};

export function score(ci: ClueInfo, id: number): number {
  const tags = wordTags[id];
  if (!tags || !ci.c) return 0;
  const { c, rel } = ci;
  let s = 0;
  if (tags.has(c)) s = 3;
  else {
    if (c.length >= 4) {
      for (const t of tags) {
        if (t.length >= 4 && (t.startsWith(c) || c.startsWith(t))) {
          s = 2;
          break;
        }
      }
    }
    if (rel.has(wordNorm[id]!)) s = Math.max(s, 2);
  }
  let shared = 0;
  for (const r of rel) if (tags.has(r)) shared++;
  return s + Math.min(3, shared) * 0.5;
}

/** All tags of a word (candidate clues for a bot navigator). */
export const tagsOf = (id: number): readonly string[] => ENTRIES[id]?.tags ?? [];

/** Word id of a display word (or -1). */
export const idOf = (word: string): number => WORD_ID.get(word.toUpperCase()) ?? -1;
