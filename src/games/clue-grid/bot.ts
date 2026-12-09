/**
 * Clue Grid bots. They only use what their seat may know:
 *  - a bot Navigator reads the PUBLIC view plus its own private view (the key);
 *  - a bot digger reads only the PUBLIC view (it never touches the key).
 * Both use the tag table (./assoc.ts): the navigator simulates the diggers' ranking to pick a clue whose top-ranked
 * tiles are all its crew's.
 *
 * Levels:
 *  - easy:   one-tile clues picked without checking the other tiles (so they are often ambiguous); diggers are noisy.
 *  - normal: links up to 3 tiles that out-rank every other tile; sometimes settles for a weaker clue; slight noise.
 *  - hard:   links up to 4 tiles with a safety margin over every other tile and none towards the whirlpool;
 *            no noise; uses the bonus dig on tiles left over from earlier clues.
 * A bot digger on a crew with human diggers only points (a suggestion) and leaves the digging to the humans.
 */
import type { BotLevel, Rng, Seat } from '../types';
import { clueInfo, idOf, score, tagsOf } from './assoc';
import { clueProblem, diggers, privateView, publicView, TRAP, type CGAction, type CGPub, type CGState, type Team } from './engine';

export function botMove(s: CGState, seat: Seat, level: BotLevel, rng: Rng): CGAction | null {
  const pub = publicView(s);
  if (pub.phase === 'clue') {
    if (pub.givers[pub.turn] !== seat) return null;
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
  margin: number;
}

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

  const cands = new Set<string>();
  for (const i of mine) for (const t of tagsOf(ids[i]!)) cands.add(t);
  const opts: Option[] = [];
  for (const word of cands) {
    if (!legal(word)) continue;
    const ci = clueInfo(word);
    const sc = open.map((i) => ({ i, v: score(ci, ids[i]!) }));
    let bad = 0;
    let trap = 0;
    for (const x of sc) {
      if (key[x.i] !== team) bad = Math.max(bad, x.v);
      if (key[x.i] === TRAP) trap = x.v;
    }
    const own = sc.filter((x) => key[x.i] === team).map((x) => x.v).sort((a, b) => b - a);
    let k = 0;
    if (level === 'hard') {
      const floor = Math.max(2.5, bad + 0.5, trap > 0 ? trap + 1.5 : 0);
      while (k < own.length && k < 4 && own[k]! >= floor) k++;
    } else {
      while (k < own.length && k < 3 && own[k]! >= 2 && own[k]! > bad) k++;
    }
    if (k > 0) opts.push({ word, k, margin: own[k - 1]! - bad });
  }
  if (opts.length) {
    opts.sort((a, b) => b.k - a.k || b.margin - a.margin || (a.word < b.word ? -1 : 1));
    const pickIt = level === 'normal' && rng.next() < 0.2 ? opts[rng.int(opts.length)]! : opts[0]!;
    return { t: 'clue', word: pickIt.word, num: pickIt.k };
  }
  // Nothing safe: point at one tile as best we can.
  for (const i of mine) {
    const tags = tagsOf(ids[i]!).filter(legal);
    if (tags.length) return { t: 'clue', word: tags[0]!, num: 1 };
  }
  return fallback(pub);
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

const NOISE: Record<BotLevel, number> = { easy: 2.2, normal: 0.6, hard: 0 };
const KEEP_GOING: Record<BotLevel, number> = { easy: 1, normal: 2, hard: 2.5 };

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
  const ranked = rankTiles(pub, clue.word)
    .map((x) => ({ i: x.i, v: x.v + (noise ? rng.next() * noise : 0) }))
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

/** Hard bots: a strong match for an earlier clue of our crew that was not fully found (bonus dig). */
function leftover(pub: CGPub, team: Team): number | null {
  let best: { i: number; v: number } | null = null;
  const cur = pub.log.length - 1;
  pub.log.forEach((c, n) => {
    if (n === cur || c.team !== team || c.num === null || c.num === 0 || c.got >= c.num) return;
    const top = rankTiles(pub, c.word)[0];
    if (top && top.v >= 3 && (!best || top.v > best.v)) best = top;
  });
  return best ? (best as { i: number }).i : null;
}
