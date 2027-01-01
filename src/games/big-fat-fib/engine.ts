/**
 * BIG FAT FIB engine: the Museum of Doubtful Facts.
 *
 * Each round shows a strange but true fact with a blank. Everybody writes a believable FIB for it. Then all labels (the
 * truth and the fibs, shuffled) go on show and everybody picks the one they believe, never their own. The reveal goes
 * label by label: first, together, the fibs nobody fell for, then the others (fewest victims first), the truth last.
 *
 * POINTS  finding the truth 1000; 500 for every player who falls for your fib. The final round counts double.
 *   "Borrow a fib" hands in a ready-made one. It always works, but it earns half (250 per player), and it can never be the
 *   best fib of the night. Somebody who sends nothing in time gets a borrowed one too.
 *
 * WHAT A REFUSAL TELLS  A fib that is the truth (or nearly) cannot go up. The player only hears "that label can't go up",
 *   and nobody else hears anything. A sharp player will guess why; that is fair, because the answer was their own idea and
 *   it still has to be found among the labels. Trying out guesses does not pay: anything that is not refused is final.
 *
 * SECRETS  Before the reveal `pub` holds only the label texts, in an order shuffled by the host, all in capitals and tidied
 *   (see match.ts), so that neither place nor spelling gives anything away. Authors, victims and the truth appear in `pub`
 *   label by label; `priv` only ever has the seat's own fib, label and pick.
 *
 * LEAVING  Nobody waits for a seat that left; its fib stays on show. With fewer than two players left the museum closes at
 *   once: a round whose picks were all in still counts.
 *
 * Pure and deterministic.
 */
import { pickDistinct } from '../../content/pick';
import { makeRng, shuffle } from '../rng';
import type { BotLevel, GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Rng, Seat, ViewSummary } from '../types';
import { cleanText, isInt, isIntArray, isObj, isStr, pick } from '../util';
import { botFib, botPick } from './bots';
import { isTruth, label, norm, sameLie, tidy } from './match';
import { ADULT, FAMILY, fibBox, type FibQ } from './questions';

export { closeEnough, isTruth, sameLie } from './match';

// ---- settings ---------------------------------------------------------------------------------

export interface BFSettings {
  rounds: 5 | 7 | 10;
  /** Seconds to write a fib. */
  write: 45 | 60 | 90;
  /** Seconds to pick a label. */
  pick: 20 | 30;
  adult: boolean;
}

export const DEFAULT_SETTINGS: BFSettings = { rounds: 5, write: 60, pick: 30, adult: false };

export function parseSettings(x: unknown): BFSettings {
  const o = isObj(x) ? x : {};
  return {
    rounds: pick(o.rounds, [5, 7, 10] as const, DEFAULT_SETTINGS.rounds),
    write: pick(o.write, [45, 60, 90] as const, DEFAULT_SETTINGS.write),
    pick: pick(o.pick, [20, 30] as const, DEFAULT_SETTINGS.pick),
    adult: typeof o.adult === 'boolean' ? o.adult : false,
  };
}

/** The full bank (family first, then adult). Indices only live in the host state. */
export const BANK: readonly FibQ[] = [...FAMILY, ...ADULT];

// ---- timings & points --------------------------------------------------------------------------

export const LIE_MAX = 40;
/** The host waits a little longer than the clock shows: what a player has typed or tapped by then is sent at the end. */
export const WRITE_GRACE_MS = 1_500;
export const PICK_GRACE_MS = 800;
/** All labels once more, with the curator on the way. */
export const REVEAL_START_MS = 2_200;
export const TRUTH_MS = 6_500;
export const RESULT_MS = 25_000;
export const TRUTH_PTS = 1000;
export const FOOL_PTS = 500;
export const BORROWED_PTS = 250;
const MIN_PLAYERS = 2;

/** One fib on stage; a little quicker when there are many. */
export const fibMs = (fibs: number): number => (fibs <= 3 ? 5_400 : fibs <= 6 ? 4_800 : 4_200);
/** The fibs nobody fell for, all together. */
export const dudsMs = (n: number): number => 2_800 + 250 * Math.min(8, n);

export const times = (round: number, rounds: number): 1 | 2 => (round >= rounds ? 2 : 1);

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'write' | 'pick' | 'reveal' | 'result' | 'over';

export interface Answer {
  text: string;
  /** Who wrote it (empty for the truth). */
  authors: Seat[];
  truth: boolean;
}

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface BestFib {
  prompt: string;
  text: string;
  /** Only those who wrote it themselves. */
  authors: Seat[];
  fooled: number;
  /** Out of how many who could have fallen for it. */
  of: number;
  likes: number;
}

export interface Ended {
  /** Fewer than two players were left. */
  few: boolean;
  /** Rounds that counted. */
  rounds: number;
  winners: Seat[];
  best: BestFib | null;
  /** The sharpest eye: who found the truth most often. */
  eye: { seats: Seat[]; found: number; of: number } | null;
}

export interface BFState {
  n: number;
  settings: BFSettings;
  rng: number;
  /** Bank indices for every round (picked at init). */
  qs: number[];
  round: number;
  phase: Phase;
  /** Fib per seat this round (null = not yet). */
  lies: (string | null)[];
  /** The fib was borrowed. */
  half: boolean[];
  /** Times a seat's fib was refused this round. */
  warn: number[];
  /** Shuffled labels (pick phase onwards). */
  answers: Answer[];
  /** Label picked per seat (-1 = none). */
  picks: number[];
  /** The reveal, step by step: labels shown together (the duds), then one at a time, the truth last. */
  steps: number[][];
  /** How many of `steps` are revealed. */
  shown: number;
  /** Seats that liked each label. */
  likes: Seat[][];
  clock: Clock;
  /** Points this round (added when the result shows). */
  delta: number[];
  scores: number[];
  /** How often each seat found the truth, and in how many rounds there was something to find. */
  found: number[];
  judged: number;
  best: BestFib | null;
  gone: boolean[];
  ended: Ended | null;
}

// ---- actions ----------------------------------------------------------------------------------

export type BFAction = { t: 'lie'; text: string } | { t: 'auto' } | { t: 'pick'; a: number } | { t: 'like'; a: number } | { t: 'next' };

export function parseAction(x: unknown): BFAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'lie': {
      const text = cleanText(x.text, LIE_MAX);
      return text && norm(text) ? { t: 'lie', text } : null;
    }
    case 'auto':
    case 'next':
      return { t: x.t };
    case 'pick':
    case 'like':
      return isInt(x.a, 0, 99) ? { t: x.t, a: x.a } : null;
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

export interface RevealItem {
  /** Label index. */
  a: number;
  truth: boolean;
  authors: Seat[];
  /** Authors who borrowed it. */
  half: Seat[];
  pickers: Seat[];
  likes: Seat[];
}

export interface BFPub {
  n: number;
  round: number;
  rounds: number;
  phase: Phase;
  /** The fact with its blank. */
  prompt: string;
  timer: { n: number; limitMs: number } | null;
  /** Write phase: who has written (not what). */
  written: boolean[];
  /** The labels (pick phase onwards), shuffled, in capitals; no authors. */
  answers: string[];
  /** Pick phase: who has picked (not what). */
  picked: boolean[];
  /** Labels revealed so far, oldest first (all of them in result / over, the truth first). */
  reveals: RevealItem[];
  /** Reveal: how many of `reveals` belong to the newest step, and how long it stays (0 before the first one). */
  step: { size: number; ms: number };
  /** The true answer in normal writing, once it is revealed. */
  truth: string | null;
  /** Points gained this round (result / over). */
  delta: number[] | null;
  scores: number[];
  gone: boolean[];
  ended: Ended | null;
}

export interface BFPriv {
  /** My fib this round. */
  lie: string | null;
  /** I borrowed it. */
  half: boolean;
  /** How often a fib of mine was refused this round. */
  warn: number;
  /** Index of my own fib among the labels (-1 none / not yet). */
  mine: number;
  /** My pick (-1 none). */
  pick: number;
}

export type BFView = PartyView<BFPub, BFPriv>;

const q = (s: BFState): FibQ => BANK[s.qs[s.round - 1]!]!;
const live = (s: { n: number; gone: boolean[] }): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i]);

function item(s: BFState, a: number): RevealItem {
  const ans = s.answers[a]!;
  return {
    a,
    truth: ans.truth,
    authors: ans.authors.slice(),
    half: ans.authors.filter((i) => s.half[i]),
    pickers: s.picks.map((p, i) => (p === a ? i : -1)).filter((i) => i >= 0),
    likes: s.likes[a]!.slice(),
  };
}

export function publicView(s: BFState): BFPub {
  const end = s.phase === 'result' || s.phase === 'over';
  let reveals: RevealItem[] = [];
  let step = { size: 0, ms: 0 };
  if (s.phase === 'reveal') {
    reveals = s.steps.slice(0, s.shown).flat().map((a) => item(s, a));
    if (s.shown > 0) step = { size: s.steps[s.shown - 1]!.length, ms: s.clock.limitMs };
  } else if (end) {
    reveals = s.answers.map((_, a) => item(s, a)).sort((x, y) => Number(y.truth) - Number(x.truth) || y.pickers.length - x.pickers.length || x.a - y.a);
  }
  const timed = s.phase === 'write' || s.phase === 'pick' || s.phase === 'result';
  return {
    n: s.n,
    round: s.round,
    rounds: s.settings.rounds,
    phase: s.phase,
    prompt: q(s).q,
    timer: timed ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    written: s.lies.map((l) => l !== null),
    answers: s.phase === 'write' ? [] : s.answers.map((a) => label(a.text)),
    picked: s.picks.map((p) => p >= 0),
    reveals,
    step,
    truth: end || reveals.some((r) => r.truth) ? q(s).a : null,
    delta: end ? s.delta.slice() : null,
    scores: s.scores.slice(),
    gone: s.gone.slice(),
    ended: s.ended,
  };
}

export function privateView(s: BFState, seat: Seat): BFPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over') return null;
  return {
    lie: s.lies[seat] ?? null,
    half: s.half[seat] ?? false,
    warn: s.warn[seat] ?? 0,
    mine: s.answers.findIndex((a) => a.authors.includes(seat)),
    pick: s.picks[seat] ?? -1,
  };
}

const PHASES: Phase[] = ['write', 'pick', 'reveal', 'result', 'over'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const seats = (x: unknown, n: number): x is Seat[] => isIntArray(x, null, 0, n - 1) && x.length <= n && new Set(x).size === x.length;

function parseEnded(x: unknown, n: number): Ended | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || typeof x.few !== 'boolean' || !isInt(x.rounds, 0, 10) || !seats(x.winners, n)) return undefined;
  let best: BestFib | null = null;
  if (x.best !== null) {
    const b = x.best;
    if (!isObj(b) || !isStr(b.prompt, 400) || !isStr(b.text, LIE_MAX * 2) || !seats(b.authors, n) || !isInt(b.fooled, 1, n) || !isInt(b.of, b.fooled, n) || !isInt(b.likes, 0, n)) return undefined;
    best = { prompt: b.prompt, text: b.text, authors: b.authors, fooled: b.fooled, of: b.of, likes: b.likes };
  }
  let eye: Ended['eye'] = null;
  if (x.eye !== null) {
    const e = x.eye;
    if (!isObj(e) || !seats(e.seats, n) || !isInt(e.found, 1, 10) || !isInt(e.of, e.found, 10)) return undefined;
    eye = { seats: e.seats, found: e.found, of: e.of };
  }
  return { few: x.few, rounds: x.rounds, winners: x.winners, best, eye };
}

export function parseView(x: unknown): BFView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 16)) return null;
  const n = p.n;
  if (!isInt(p.rounds, 1, 10) || !isInt(p.round, 1, p.rounds) || !PHASES.includes(p.phase as Phase)) return null;
  if (!isStr(p.prompt, 400) || p.prompt.length === 0) return null;
  let timer: BFPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!boolArr(p.written, n) || !boolArr(p.picked, n) || !boolArr(p.gone, n)) return null;
  if (!Array.isArray(p.answers) || p.answers.length > n + 1 || !p.answers.every((a) => isStr(a, LIE_MAX * 3))) return null;
  const na = p.answers.length;
  if (!isIntArray(p.scores, n, 0, 1e6)) return null;
  if (!(p.delta === null || isIntArray(p.delta, n, 0, 1e5))) return null;
  if (!(p.truth === null || isStr(p.truth, 80))) return null;
  if (!Array.isArray(p.reveals) || p.reveals.length > na) return null;
  const reveals: RevealItem[] = [];
  for (const r of p.reveals) {
    if (!isObj(r) || !isInt(r.a, 0, na - 1) || typeof r.truth !== 'boolean' || !seats(r.authors, n) || !seats(r.half, n) || !seats(r.pickers, n) || !seats(r.likes, n)) return null;
    reveals.push({ a: r.a, truth: r.truth, authors: r.authors, half: r.half, pickers: r.pickers, likes: r.likes });
  }
  const st = p.step;
  if (!isObj(st) || !isInt(st.size, 0, reveals.length) || !isInt(st.ms, 0, 60_000)) return null;
  const ended = parseEnded(p.ended, n);
  if (ended === undefined || (ended !== null) !== (p.phase === 'over')) return null;
  const pub: BFPub = {
    n,
    round: p.round,
    rounds: p.rounds,
    phase: p.phase as Phase,
    prompt: p.prompt,
    timer,
    written: p.written,
    answers: p.answers as string[],
    picked: p.picked,
    reveals,
    step: { size: st.size, ms: st.ms },
    truth: p.truth,
    delta: p.delta as number[] | null,
    scores: p.scores,
    gone: p.gone,
    ended,
  };
  let priv: BFPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const v = x.priv;
    if (!isObj(v) || !(v.lie === null || (isStr(v.lie, LIE_MAX * 2) && v.lie.length > 0)) || typeof v.half !== 'boolean' || !isInt(v.warn, 0, 1e6) || !isInt(v.mine, -1, na - 1) || !isInt(v.pick, -1, na - 1)) return null;
    priv = { lie: v.lie as string | null, half: v.half, warn: v.warn, mine: v.mine, pick: v.pick };
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const fill = <T>(n: number, v: T): T[] => Array<T>(n).fill(v);
const clock = (s: { clock: Clock }, ms: number, now: number, grace = 0): Clock => ({ n: s.clock.n + 1, limitMs: ms, endsAt: now + ms + grace });

function startRound(s: BFState, round: number, now: number): BFState {
  return {
    ...s,
    round,
    phase: 'write',
    lies: fill<string | null>(s.n, null),
    half: fill(s.n, false),
    warn: fill(s.n, 0),
    answers: [],
    picks: fill(s.n, -1),
    steps: [],
    shown: 0,
    likes: [],
    delta: fill(s.n, 0),
    clock: clock(s, s.settings.write * 1000, now, WRITE_GRACE_MS),
  };
}

export function init(players: PlayerInfo[], settings: BFSettings, seed: number, now: number, _mode: PlayMode = 'online'): BFState {
  const n = players.length;
  const st = parseSettings(settings);
  const rng = makeRng(seed >>> 0);
  const pool = BANK.map((_, i) => i).filter((i) => st.adult || i < FAMILY.length);
  const qs = pickDistinct(rng, pool, st.rounds);
  const base: BFState = {
    n,
    settings: st,
    rng: rng.state(),
    qs,
    round: 1,
    phase: 'write',
    lies: [],
    half: [],
    warn: [],
    answers: [],
    picks: [],
    steps: [],
    shown: 0,
    likes: [],
    clock: { n: 0, limitMs: 0, endsAt: null },
    delta: [],
    scores: fill(n, 0),
    found: fill(n, 0),
    judged: 0,
    best: null,
    gone: fill(n, false),
    ended: null,
  };
  return startRound(base, 1, now);
}

/** A ready-made fib: one that nobody used yet this round if possible. */
function borrowed(s: BFState, rng: Rng): string {
  const f = q(s);
  const ok = f.fakes.filter((x) => !isTruth(f, x));
  const unused = ok.filter((x) => !s.lies.some((l) => l !== null && sameLie(l, x)));
  const from = unused.length ? unused : ok;
  return tidy(from[rng.int(from.length)]!, f.q);
}

/** Merge equal fibs, add the truth, shuffle, and put them on show. */
function startPick(s: BFState, now: number): BFState {
  const rng = makeRng(s.rng);
  const lies = s.lies.slice();
  const half = s.half.slice();
  for (const i of live(s)) {
    if (lies[i] !== null) continue;
    lies[i] = borrowed({ ...s, lies }, rng);
    half[i] = true;
  }
  const groups: Answer[] = [];
  lies.forEach((l, i) => {
    if (l === null) return;
    const g = groups.find((x) => sameLie(x.text, l));
    if (g) g.authors.push(i);
    else groups.push({ text: l, authors: [i], truth: false });
  });
  const f = q(s);
  const answers = shuffle([...groups, { text: tidy(f.a, f.q), authors: [], truth: true }], rng);
  return { ...s, rng: rng.state(), phase: 'pick', lies, half, answers, picks: fill(s.n, -1), likes: answers.map(() => []), clock: clock(s, s.settings.pick * 1000, now, PICK_GRACE_MS) };
}

/** What one victim is worth to this author. */
const foolPts = (s: BFState, seat: Seat): number => (s.half[seat] ? BORROWED_PTS : FOOL_PTS) * times(s.round, s.settings.rounds);

/** Score the round and start the reveal. */
function startReveal(s: BFState, now: number): BFState {
  const delta = fill(s.n, 0);
  const count = s.answers.map(() => 0);
  s.picks.forEach((p, i) => {
    if (p < 0) return;
    count[p]!++;
    const a = s.answers[p]!;
    if (a.truth) delta[i]! += TRUTH_PTS * times(s.round, s.settings.rounds);
    else for (const au of a.authors) delta[au]! += foolPts(s, au);
  });
  const truth = s.answers.findIndex((a) => a.truth);
  const fibs = s.answers.map((_, i) => i).filter((i) => i !== truth);
  const duds = fibs.filter((i) => count[i] === 0);
  const hits = fibs.filter((i) => count[i]! > 0).sort((a, b) => count[a]! - count[b]! || a - b);
  const steps = [...(duds.length ? [duds] : []), ...hits.map((i) => [i]), [truth]];
  return { ...s, phase: 'reveal', delta, steps, shown: 0, clock: clock(s, REVEAL_START_MS, now) };
}

function stepMs(s: BFState, step: number[]): number {
  if (s.answers[step[0]!]!.truth) return TRUTH_MS;
  return s.picks.some((p) => step.includes(p)) ? fibMs(s.answers.length - 1) : dudsMs(step.length);
}

/** The reveal is over: the points go on the board. */
function addPoints(s: BFState): BFState {
  const truth = s.answers.findIndex((a) => a.truth);
  return { ...s, shown: s.steps.length, scores: s.scores.map((v, i) => v + s.delta[i]!), found: s.found.map((v, i) => v + (s.picks[i] === truth ? 1 : 0)), judged: s.judged + 1 };
}

/** The round's best home-made fib against the best so far: more victims, then more likes, then the earlier one. */
function keepBest(s: BFState): BFState {
  let best = s.best;
  s.answers.forEach((a, i) => {
    const authors = a.authors.filter((x) => !s.half[x]);
    const fooled = s.picks.filter((p) => p === i).length;
    if (a.truth || !authors.length || !fooled) return;
    const likes = s.likes[i]!.length;
    if (best && (fooled < best.fooled || (fooled === best.fooled && likes <= best.likes))) return;
    const of = s.picks.filter((p, x) => p >= 0 && !a.authors.includes(x)).length;
    best = { prompt: q(s).q, text: a.text, authors, fooled, of, likes };
  });
  return { ...s, best };
}

function endMatch(s: BFState, few: boolean): BFState {
  const here = live(s);
  const top = Math.max(0, ...(few ? s.scores : here.map((i) => s.scores[i]!)));
  const winners = top > 0 ? here.filter((i) => s.scores[i] === top) : [];
  const found = Math.max(0, ...s.found);
  const eye = found > 0 ? { seats: s.found.map((v, i) => (v === found ? i : -1)).filter((i) => i >= 0), found, of: s.judged } : null;
  return { ...s, phase: 'over', clock: { n: s.clock.n + 1, limitMs: 0, endsAt: null }, ended: { few, rounds: s.judged, winners, best: s.best, eye } };
}

function nextRound(s: BFState, now: number): BFState {
  const t = keepBest(s);
  return t.round >= t.settings.rounds ? endMatch(t, false) : startRound(t, t.round + 1, now);
}

/** Too few left: what was already decided counts, an unfinished round does not. */
function closeEarly(s: BFState): BFState {
  let t = s;
  if (t.phase === 'reveal') t = addPoints(t);
  if (t.phase === 'reveal' || t.phase === 'result') t = keepBest(t);
  else t = { ...t, delta: fill(t.n, 0) };
  return endMatch(t, true);
}

const allWritten = (s: BFState) => live(s).every((i) => s.lies[i] !== null);
const allPicked = (s: BFState) => live(s).every((i) => s.picks[i]! >= 0);

function submitLie(s: BFState, seat: Seat, text: string, half: boolean, now: number): BFState {
  const t = { ...s, lies: s.lies.map((l, i) => (i === seat ? text : l)), half: s.half.map((v, i) => (i === seat ? half : v)) };
  return allWritten(t) ? startPick(t, now) : t;
}

export function apply(s: BFState, seat: Seat, a: BFAction, now: number): BFState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'lie': {
      if (s.phase !== 'write' || s.lies[seat] !== null) return null;
      const f = q(s);
      if (isTruth(f, a.text)) return { ...s, warn: s.warn.map((v, i) => (i === seat ? v + 1 : v)) };
      return submitLie(s, seat, tidy(a.text, f.q), false, now);
    }
    case 'auto': {
      if (s.phase !== 'write' || s.lies[seat] !== null) return null;
      const rng = makeRng(s.rng);
      const text = borrowed(s, rng);
      return submitLie({ ...s, rng: rng.state() }, seat, text, true, now);
    }
    case 'pick': {
      if (s.phase !== 'pick' || s.picks[seat]! >= 0 || a.a >= s.answers.length || s.answers[a.a]!.authors.includes(seat)) return null;
      const t = { ...s, picks: s.picks.map((p, i) => (i === seat ? a.a : p)) };
      return allPicked(t) ? startReveal(t, now) : t;
    }
    case 'like': {
      if (s.phase !== 'reveal' && s.phase !== 'result') return null;
      const visible = s.phase === 'result' || s.steps.slice(0, s.shown).some((st) => st.includes(a.a));
      const ans = s.answers[a.a];
      if (!ans || ans.truth || !visible || ans.authors.includes(seat) || s.likes[a.a]!.includes(seat)) return null;
      return { ...s, likes: s.likes.map((l, i) => (i === a.a ? [...l, seat] : l)) };
    }
    case 'next':
      return s.phase === 'result' ? nextRound(s, now) : null;
  }
}

export function tick(s: BFState, now: number): BFState | null {
  if (s.clock.endsAt === null || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'write':
      return startPick(s, now);
    case 'pick':
      return startReveal(s, now);
    case 'reveal': {
      if (s.shown >= s.steps.length) return { ...addPoints(s), phase: 'result', clock: clock(s, RESULT_MS, now) };
      return { ...s, shown: s.shown + 1, clock: clock(s, stepMs(s, s.steps[s.shown]!), now) };
    }
    case 'result':
      return nextRound(s, now);
    case 'over':
      return null;
  }
}

export function leave(s: BFState, seat: Seat, now: number): BFState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const t: BFState = { ...s, gone: s.gone.map((g, i) => g || i === seat) };
  if (t.phase === 'over') return t;
  if (live(t).length < MIN_PLAYERS) return closeEarly(t);
  if (t.phase === 'write' && allWritten(t)) return startPick(t, now);
  if (t.phase === 'pick' && allPicked(t)) return startReveal(t, now);
  return t;
}

/** The table: whoever is still here, best first, ties sharing a rank; then those who left, without a rank (they cannot win). */
export function ranking(scores: number[], gone: boolean[]): { seat: Seat; rank: number | null }[] {
  const here = scores.map((_, i) => i).filter((i) => !gone[i]);
  const sorted = scores.map((_, i) => i).sort((a, b) => Number(gone[a]) - Number(gone[b]) || scores[b]! - scores[a]! || a - b);
  return sorted.map((seat) => ({ seat, rank: gone[seat] ? null : 1 + here.filter((o) => scores[o]! > scores[seat]!).length }));
}

export const points = (n: number): string => (n === 1 ? '1 point' : `${n} points`);

export function summary(p: BFPub): ViewSummary {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  const at = `Round ${p.round} of ${p.rounds}`;
  const by: Record<Phase, [Seat[], string]> = {
    write: [all.filter((i) => !p.written[i]), `${at} · write a fib`],
    pick: [all.filter((i) => !p.picked[i]), `${at} · find the truth`],
    reveal: [[], `${at} · the reveal`],
    result: [all, `${at} · scores`],
    over: [[], 'The museum is closed'],
  };
  const [toAct, status] = by[p.phase];
  return { toAct, status, scores: p.scores, quiet: true, endMs: p.ended?.few ? 1800 : 3600, outcome: p.ended ? outcome(p, p.ended) : null };
}

function outcome(p: BFPub, e: Ended): Outcome {
  const top = e.winners.length ? p.scores[e.winners[0]!]! : 0;
  if (e.few) {
    return { winners: e.winners, title: 'The museum closed early', text: `Everybody else has left.${e.rounds > 0 ? ` These are the scores after ${e.rounds === 1 ? '1 round' : `${e.rounds} rounds`}.` : ''}` };
  }
  return { winners: e.winners, text: top > 0 ? `${points(top)} after ${p.rounds} rounds.` : 'Nobody scored a single point.' };
}

/**
 * Bots. They are handed what their seat can see (and for writing, the box of ready-made fibs), never the state: see bots.ts.
 */
function bot(s: BFState, seat: Seat, level: BotLevel, rng: Rng): BFAction | null {
  const view: BFView = { pub: publicView(s), priv: privateView(s, seat) };
  if (view.pub.phase === 'write' && view.priv?.lie === null) return { t: 'lie', text: botFib(fibBox(view.pub.prompt), seat, view.pub.round, level, rng) };
  if (view.pub.phase === 'pick' && !view.pub.picked[seat]) {
    const a = botPick(view, level, rng);
    return a >= 0 ? { t: 'pick', a } : null;
  }
  return null;
}

export const engine: GameEngine<BFState, BFAction, BFPub, BFPriv, BFSettings> = {
  init,
  parseAction,
  apply,
  tick,
  publicView,
  privateView,
  parseView,
  summary,
  leave,
  bot,
  botDelayMs: 2500,
};
