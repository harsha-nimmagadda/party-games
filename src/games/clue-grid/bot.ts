/**
 * Clue Grid bots. They only use what their seat may know:
 *  - a bot Navigator reads the PUBLIC view plus its own private view (the key);
 *  - a bot digger reads only the PUBLIC view (it never touches the key).
 * Both use the tag table (./assoc.ts): the navigator simulates the diggers' ranking to pick a clue whose top-ranked
 * tiles are all its crew's.
 *
 * Levels:
 *  - easy:   one-tile clues picked without checking the other tiles (so they are often ambiguous); diggers are noisy.
 *  - normal: links up to 2 tiles, sure links first, and settles for the first clue that comes to mind half of the time; diggers slip a little.
 *  - hard:   searches every clue it knows for the one that links the most tiles while staying clear of the rest, most
 *            of all of the whirlpool; diggers do not slip, keep away from tiles the other crew's clues point at, and
 *            use the bonus dig on tiles left over from earlier clues.
 * A bot digger on a crew with human diggers only points (a suggestion) and leaves the digging to the humans.
 */
import type { BotLevel, Rng, Seat } from '../types';
import { clueInfo, idOf, score, tagsOf, VOCAB } from './assoc';
import { clueProblem, diggers, privateView, publicView, TRAP, type CGAction, type CGPub, type CGState, type Team } from './engine';

export function botMove(s: CGState, seat: Seat, level: BotLevel, rng: Rng): CGAction | null {
  const pub = publicView(s);
  if (pub.phase === 'clue') {
    if (pub.hold || pub.givers[pub.turn] !== seat) return null;
    const priv = privateView(s, seat);
    return priv ? navigate(pub, priv.key, level, rng) : null;
  }
  if (pub.phase === 'guess') return dig(pub, seat, level, rng);
  return null;
}

// ---- navigator --------------------------------------------------------------------------------

interface Option {
  word: string;
  k: number;
  /** Which of our tiles it links (bit = position in our list). */
  set: number;
  clear: number;
}

/** What makes a link good enough, per level. */
interface Care {
  /** Most tiles in one clue. */
  max: number;
  /** Weakest link it still counts on (see score()). */
  floor: number;
  /** Lead over the best tile that is not ours, and over the whirlpool. */
  lead: number;
  trapLead: number;
}
const CARE: Record<'normal' | 'hard', Care> = {
  normal: { max: 2, floor: 1.4, lead: 0.1, trapLead: 0.3 },
  hard: { max: 5, floor: 0.7, lead: 0.2, trapLead: 0.6 },
};

/** Generic fallbacks when no tag of our tiles is a legal clue (very rare). */
const FALLBACK = ['thing', 'stuff', 'object', 'item', 'idea', 'clue', 'hint', 'gadget', 'widget', 'whatnot'];

export function navigate(pub: CGPub, key: readonly number[], level: BotLevel, rng: Rng): CGAction {
  const team = pub.turn;
  const ids = pub.words.map(idOf);
  const open = ids.map((_, i) => i).filter((i) => pub.rev[i] === -1);
  const mine = open.filter((i) => key[i] === team);
  const legal = (w: string) => clueProblem(w, pub.words) === null;

  if (level === 'easy') {
    // One tile, any of its tags, no look at the rest of the map.
    for (const i of shuffled(mine, rng)) {
      const tags = shuffled(tagsOf(ids[i]!).filter(legal), rng);
      if (tags.length) return { t: 'clue', word: tags[0]!, num: 1 };
    }
    return fallback(pub);
  }

  const care = CARE[level];
  const cands = level === 'hard' ? VOCAB : [...new Set(mine.flatMap((i) => tagsOf(ids[i]!)))];
  const opts: Option[] = [];
  for (const word of cands) {
    const ci = clueInfo(word);
    let bad = 0;
    const own: { v: number; bit: number }[] = [];
    for (const i of open) {
      const v = score(ci, ids[i]!);
      if (key[i] === team) own.push({ v, bit: 1 << mine.indexOf(i) });
      else bad = Math.max(bad, v + (key[i] === TRAP ? care.trapLead : care.lead));
    }
    own.sort((a, b) => b.v - a.v);
    const floor = Math.max(care.floor, bad);
    let k = 0;
    let set = 0;
    while (k < own.length && k < care.max && own[k]!.v >= floor) set |= own[k++]!.bit;
    // Among clues for the same tiles, the clearest: strong links, far ahead of everything else.
    if (k > 0 && legal(word)) opts.push({ word, k, set, clear: 2 * own[k - 1]!.v - floor });
  }
  if (opts.length) {
    const after = level === 'hard' ? cluesNeeded(opts, mine.length) : null;
    const rest = (o: Option) => (after ? after[((1 << mine.length) - 1) & ~o.set]! : 0);
    opts.sort((a, b) => rest(a) - rest(b) || b.k - a.k || b.clear - a.clear || (a.word < b.word ? -1 : 1));
    const pickIt = level === 'normal' && rng.next() < 0.5 ? opts[rng.int(opts.length)]! : opts[0]!;
    return { t: 'clue', word: pickIt.word, num: pickIt.k };
  }
  // Nothing safe: point at one tile as best we can.
  for (const i of mine) {
    const tags = tagsOf(ids[i]!).filter(legal);
    if (tags.length) return { t: 'clue', word: tags[0]!, num: 1 };
  }
  return fallback(pub);
}

/** For every set of our tiles: the fewest clues that dig them all up (a tile no clue reaches costs one of its own). */
function cluesNeeded(opts: readonly Option[], tiles: number): Uint8Array {
  const sets = [...new Set([...opts.map((o) => o.set), ...Array.from({ length: tiles }, (_, i) => 1 << i)])];
  const need = new Uint8Array(1 << tiles).fill(255);
  need[0] = 0;
  for (let m = 1; m < need.length; m++) {
    const first = m & -m;
    for (const s of sets) if (s & first) need[m] = Math.min(need[m]!, need[m & ~s]! + 1);
  }
  return need;
}

function fallback(pub: CGPub): CGAction {
  const w = FALLBACK.find((f) => clueProblem(f, pub.words) === null) ?? 'zzz';
  return { t: 'clue', word: w, num: 1 };
}

function shuffled<T>(a: readonly T[], rng: Rng): T[] {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

// ---- digger (public view only) ----------------------------------------------------------------

const NOISE: Record<BotLevel, number> = { easy: 2.2, normal: 1, hard: 0 };
/** Weakest link worth another dig. */
const KEEP_GOING: Record<BotLevel, number> = { easy: 1, normal: 1.3, hard: 0.6 };

/** Ranked unrevealed tiles for a clue word (best first). Uses only public information. */
export function rankTiles(pub: CGPub, word: string): { i: number; v: number }[] {
  const ci = clueInfo(word);
  const ids = pub.words.map(idOf);
  return ids
    .map((id, i) => ({ i, v: pub.rev[i] === -1 ? score(ci, id) : -1 }))
    .filter((x) => x.v >= 0)
    .sort((a, b) => b.v - a.v || a.i - b.i);
}

export function dig(pub: CGPub, seat: Seat, level: BotLevel, rng: Rng): CGAction | null {
  const team = pub.turn;
  const clue = pub.clue;
  if (!clue || !diggers(pub, team).includes(seat)) return null;
  const noise = NOISE[level];
  const theirs = level === 'hard' ? enemyHints(pub, team) : null;
  const ranked = rankTiles(pub, clue.word)
    .map((x) => ({ i: x.i, v: x.v + (noise ? rng.next() * noise : 0) - (theirs?.has(x.i) ? 0.15 : 0) }))
    .sort((a, b) => b.v - a.v || a.i - b.i);
  if (!ranked.length) return null;
  const unlimited = clue.num === null || clue.num === 0;
  let choice: number | null = ranked[0]!.i;

  if (pub.made >= 1) {
    const intendedDone = !unlimited && clue.got >= clue.num!;
    if (intendedDone) choice = level === 'hard' ? leftover(pub, team) : null;
    else if (ranked[0]!.v < KEEP_GOING[level]) choice = null;
  }

  const humans = diggers(pub, team).some((i) => i !== seat && pub.human[i]);
  if (humans) {
    // Suggest only: point at our pick (or nothing), let the humans dig.
    const want = choice ?? -1;
    return pub.point[seat] === want ? null : { t: 'point', card: want };
  }
  if (choice === null) return { t: 'pass' };
  return { t: 'reveal', card: choice };
}

/** Tiles the other crew's unfinished clues point at (they are probably theirs): only public information. */
function enemyHints(pub: CGPub, team: Team): Set<number> {
  const out = new Set<number>();
  for (const c of pub.log) {
    if (c.team === team || !c.num || c.got >= c.num) continue;
    for (const x of rankTiles(pub, c.word).slice(0, c.num - c.got)) if (x.v >= 1) out.add(x.i);
  }
  return out;
}

/** Hard bots: a strong match for an earlier clue of our crew that was not fully found (bonus dig). */
function leftover(pub: CGPub, team: Team): number | null {
  let best: { i: number; v: number } | null = null;
  const cur = pub.log.length - 1;
  pub.log.forEach((c, n) => {
    if (n === cur || c.team !== team || c.num === null || c.num === 0 || c.got >= c.num) return;
    const top = rankTiles(pub, c.word)[0];
    if (top && top.v >= 1.5 && (!best || top.v > best.v)) best = top;
  });
  return best ? (best as { i: number }).i : null;
}
