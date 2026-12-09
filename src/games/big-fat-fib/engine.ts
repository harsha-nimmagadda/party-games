/**
 * BIG FAT FIB engine: bluffing trivia.
 *
 * Each round shows an odd-but-true fact with a blank. Everyone writes a believable LIE (a lie that matches the
 * truth is rejected privately; identical lies merge and share credit; "Lie for me" submits a ready-made lie that
 * scores like any other). Then all answers (truth + lies, shuffled) are shown and everyone picks the one they think
 * is true (never their own lie). The reveal goes lie by lie (who fell for it, whose lie it was), truth last.
 * Scoring: finding the truth +1000 (x2 in the final round); +500 for every player fooled by your lie.
 * Likes on funny lies are a cosmetic counter.
 *
 * Pure and deterministic. Public view never maps lies to authors before the reveal; the truth only appears in
 * the public view once revealed.
 */
import { pickDistinct } from '../../content/pick';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Rng, Seat, ViewSummary } from '../types';
import { cleanText, isInt, isIntArray, isObj, isStr, normalizeWord, pick } from '../util';
import { ADULT, FAMILY, type FibQ } from './questions';

// ---- settings ---------------------------------------------------------------------------------

export interface BFSettings {
  rounds: 5 | 7 | 10;
  /** Seconds to write a lie. */
  write: 45 | 60 | 90;
  /** Seconds to pick an answer. */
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
export const REVEAL_START_MS = 1_500;
export const STEP_MS = 4_000;
export const TRUTH_MS = 5_000;
export const RESULT_MS = 20_000;
export const TRUTH_PTS = 1000;
export const FOOL_PTS = 500;

// ---- matching ---------------------------------------------------------------------------------

const norm = (x: string) => normalizeWord(x, { plural: true });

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

/** Same answer, allowing a typo on longer words (normalized: case, articles, punctuation, plurals). */
export function closeEnough(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const len = Math.min(x.length, y.length);
  const cap = len >= 10 ? 2 : len >= 6 ? 1 : 0;
  return cap > 0 && lev(x, y, cap) <= cap;
}

/** Duplicate lies: same words after normalizing (no typo tolerance, so "horses" and "houses" stay apart). */
export const sameLie = (a: string, b: string): boolean => norm(a) !== '' && norm(a) === norm(b);

/** True if `lie` is really the truth (or one of its accepted alternatives) for question `q`. */
export function isTruth(q: FibQ, lie: string): boolean {
  return [q.a, ...(q.alt ?? [])].some((t) => closeEnough(lie, t));
}

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'write' | 'pick' | 'reveal' | 'result' | 'over';

export interface Answer {
  text: string;
  /** Lie authors (empty for the truth). */
  authors: Seat[];
  truth: boolean;
}

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface BFState {
  n: number;
  settings: BFSettings;
  rng: number;
  /** Bank indices for every round (picked at init). */
  qs: number[];
  round: number;
  phase: Phase;
  /** Lie per seat this round (null = not yet). */
  lies: (string | null)[];
  /** Times a seat's lie was rejected as the truth this round. */
  warn: number[];
  /** Shuffled answers (pick phase onwards). */
  answers: Answer[];
  /** Answer index picked per seat (-1 = none). */
  picks: number[];
  /** Reveal order (picked lies, fewest pickers first, then the truth). */
  order: number[];
  /** How many of `order` are revealed. */
  shown: number;
  /** Seats that liked each answer. */
  likes: Seat[][];
  clock: Clock;
  /** Points this round (applied when the result shows). */
  delta: number[];
  scores: number[];
  /** Total likes received per seat (cosmetic). */
  liked: number[];
  gone: boolean[];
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
  /** Answer index. */
  a: number;
  truth: boolean;
  authors: Seat[];
  pickers: Seat[];
  likes: Seat[];
}

export interface BFPub {
  n: number;
  round: number;
  rounds: number;
  phase: Phase;
  /** The question text with its blank. */
  prompt: string;
  timer: { n: number; limitMs: number } | null;
  /** Write phase: who has written (not what). */
  written: boolean[];
  /** Answer texts (pick phase onwards), shuffled; no authors. */
  answers: string[];
  /** Pick phase: who has picked (not what). */
  picked: boolean[];
  /** Revealed answers so far (all answers in result / over). */
  reveals: RevealItem[];
  /** Points gained this round (result / over). */
  delta: number[] | null;
  scores: number[];
  liked: number[];
  gone: boolean[];
}

export interface BFPriv {
  /** My lie this round (write phase onwards). */
  lie: string | null;
  /** Rejection counter (the UI shows "that's the truth!" when it goes up). */
  warn: number;
  /** Index of my own lie among the answers (-1 none / not yet). */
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
    pickers: s.picks.map((p, i) => (p === a ? i : -1)).filter((i) => i >= 0),
    likes: s.likes[a]!.slice(),
  };
}

export function publicView(s: BFState): BFPub {
  let reveals: RevealItem[] = [];
  if (s.phase === 'reveal') reveals = s.order.slice(0, s.shown).map((a) => item(s, a));
  else if (s.phase === 'result' || s.phase === 'over') {
    const rest = s.answers.map((_, i) => i).filter((i) => !s.order.includes(i));
    reveals = [...s.order, ...rest].map((a) => item(s, a));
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
    answers: s.phase === 'write' ? [] : s.answers.map((a) => a.text),
    picked: s.picks.map((p) => p >= 0),
    reveals,
    delta: s.phase === 'result' || s.phase === 'over' ? s.delta.slice() : null,
    scores: s.scores.slice(),
    liked: s.liked.slice(),
    gone: s.gone.slice(),
  };
}

export function privateView(s: BFState, seat: Seat): BFPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over') return null;
  return {
    lie: s.lies[seat] ?? null,
    warn: s.warn[seat] ?? 0,
    mine: s.answers.findIndex((a) => a.authors.includes(seat)),
    pick: s.picks[seat] ?? -1,
  };
}

const PHASES: Phase[] = ['write', 'pick', 'reveal', 'result', 'over'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const seats = (x: unknown, n: number): x is Seat[] => isIntArray(x, null, 0, n - 1) && x.length <= n && new Set(x).size === x.length;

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
  if (!Array.isArray(p.answers) || p.answers.length > n + 1 || !p.answers.every((a) => isStr(a, 80))) return null;
  const na = p.answers.length;
  if (!isIntArray(p.scores, n, -1e6, 1e6) || !isIntArray(p.liked, n, 0, 1e6)) return null;
  if (!(p.delta === null || isIntArray(p.delta, n, -1e5, 1e5))) return null;
  if (!Array.isArray(p.reveals) || p.reveals.length > na) return null;
  const reveals: RevealItem[] = [];
  for (const r of p.reveals) {
    if (!isObj(r) || !isInt(r.a, 0, na - 1) || typeof r.truth !== 'boolean' || !seats(r.authors, n) || !seats(r.pickers, n) || !seats(r.likes, n)) return null;
    reveals.push({ a: r.a, truth: r.truth, authors: r.authors, pickers: r.pickers, likes: r.likes });
  }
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
    delta: p.delta as number[] | null,
    scores: p.scores,
    liked: p.liked,
    gone: p.gone,
  };
  let priv: BFPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const v = x.priv;
    if (!isObj(v) || !(v.lie === null || (isStr(v.lie, LIE_MAX * 2) && v.lie.length > 0)) || !isInt(v.warn, 0, 1e6) || !isInt(v.mine, -1, na - 1) || !isInt(v.pick, -1, na - 1)) return null;
    priv = { lie: v.lie as string | null, warn: v.warn, mine: v.mine, pick: v.pick };
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

function startRound(s: BFState, round: number, now: number): BFState {
  const ms = s.settings.write * 1000;
  return {
    ...s,
    round,
    phase: 'write',
    lies: Array<string | null>(s.n).fill(null),
    warn: Array<number>(s.n).fill(0),
    answers: [],
    picks: Array<number>(s.n).fill(-1),
    order: [],
    shown: 0,
    likes: [],
    delta: Array<number>(s.n).fill(0),
    clock: { n: s.clock.n + 1, limitMs: ms, endsAt: now + ms },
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
    warn: [],
    answers: [],
    picks: [],
    order: [],
    shown: 0,
    likes: [],
    clock: { n: 0, limitMs: 0, endsAt: null },
    delta: [],
    scores: Array<number>(n).fill(0),
    liked: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
  };
  return startRound(base, 1, now);
}

/** A ready-made lie for `seat`: one not used yet this round if possible. */
function suggestion(s: BFState, rng: Rng): string {
  const fq = q(s);
  const ok = fq.fakes.filter((f) => !isTruth(fq, f));
  const unused = ok.filter((f) => !s.lies.some((l) => l !== null && sameLie(l, f)));
  const from = unused.length ? unused : ok.length ? ok : ['a big fat fib'];
  return from[rng.int(from.length)]!;
}

/** Group the lies (merging duplicates), add the truth, shuffle, and open the pick phase. */
function startPick(s: BFState, now: number): BFState {
  const rng = makeRng(s.rng);
  const lies = s.lies.slice();
  let t: BFState = s;
  for (const i of live(s)) {
    if (lies[i] === null) {
      lies[i] = suggestion({ ...t, lies }, rng);
    }
  }
  const groups: Answer[] = [];
  for (let i = 0; i < s.n; i++) {
    const l = lies[i];
    if (l === null || l === undefined) continue;
    const g = groups.find((x) => sameLie(x.text, l));
    if (g) g.authors.push(i);
    else groups.push({ text: l, authors: [i], truth: false });
  }
  const answers = shuffle([...groups, { text: q(s).a, authors: [], truth: true }], rng);
  const ms = s.settings.pick * 1000;
  t = {
    ...s,
    rng: rng.state(),
    phase: 'pick',
    lies,
    answers,
    picks: Array<number>(s.n).fill(-1),
    likes: answers.map(() => []),
    clock: { n: s.clock.n + 1, limitMs: ms, endsAt: now + ms },
  };
  return t;
}

/** Score the round and start the reveal. */
function startReveal(s: BFState, now: number): BFState {
  const final = s.round >= s.settings.rounds;
  const delta = Array<number>(s.n).fill(0);
  const count = s.answers.map(() => 0);
  for (let i = 0; i < s.n; i++) {
    const p = s.picks[i]!;
    if (p < 0) continue;
    count[p]!++;
    const a = s.answers[p]!;
    if (a.truth) delta[i]! += TRUTH_PTS * (final ? 2 : 1);
    else for (const au of a.authors) if (au !== i) delta[au]! += FOOL_PTS;
  }
  const truth = s.answers.findIndex((a) => a.truth);
  const lies = s.answers
    .map((_, i) => i)
    .filter((i) => i !== truth && count[i]! > 0)
    .sort((a, b) => count[a]! - count[b]! || a - b);
  return { ...s, phase: 'reveal', delta, order: [...lies, truth], shown: 0, clock: { n: s.clock.n + 1, limitMs: REVEAL_START_MS, endsAt: now + REVEAL_START_MS } };
}

function startResult(s: BFState, now: number): BFState {
  return {
    ...s,
    phase: 'result',
    shown: s.order.length,
    scores: s.scores.map((v, i) => v + s.delta[i]!),
    clock: { n: s.clock.n + 1, limitMs: RESULT_MS, endsAt: now + RESULT_MS },
  };
}

function nextRound(s: BFState, now: number): BFState {
  if (s.round >= s.settings.rounds) return { ...s, phase: 'over', clock: { ...s.clock, n: s.clock.n + 1, endsAt: null } };
  return startRound(s, s.round + 1, now);
}

const allWritten = (s: BFState) => live(s).every((i) => s.lies[i] !== null);
const allPicked = (s: BFState) => live(s).every((i) => s.picks[i]! >= 0);

function submitLie(s: BFState, seat: Seat, text: string, now: number): BFState {
  const lies = s.lies.slice();
  lies[seat] = text;
  const t = { ...s, lies };
  return allWritten(t) ? startPick(t, now) : t;
}

export function apply(s: BFState, seat: Seat, a: BFAction, now: number): BFState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'lie': {
      if (s.phase !== 'write' || s.lies[seat] !== null) return null;
      if (isTruth(q(s), a.text)) {
        const warn = s.warn.slice();
        warn[seat]!++;
        return { ...s, warn };
      }
      return submitLie(s, seat, a.text, now);
    }
    case 'auto': {
      if (s.phase !== 'write' || s.lies[seat] !== null) return null;
      const rng = makeRng(s.rng);
      const text = suggestion(s, rng);
      return submitLie({ ...s, rng: rng.state() }, seat, text, now);
    }
    case 'pick': {
      if (s.phase !== 'pick' || s.picks[seat]! >= 0 || a.a >= s.answers.length || s.answers[a.a]!.authors.includes(seat)) return null;
      const picks = s.picks.slice();
      picks[seat] = a.a;
      const t = { ...s, picks };
      return allPicked(t) ? startReveal(t, now) : t;
    }
    case 'like': {
      if (s.phase !== 'reveal' && s.phase !== 'result') return null;
      const visible = s.phase === 'result' ? s.answers.map((_, i) => i) : s.order.slice(0, s.shown);
      const ans = s.answers[a.a];
      if (!ans || ans.truth || !visible.includes(a.a) || ans.authors.includes(seat) || s.likes[a.a]!.includes(seat)) return null;
      const likes = s.likes.map((l, i) => (i === a.a ? [...l, seat] : l));
      const liked = s.liked.map((v, i) => (ans.authors.includes(i) ? v + 1 : v));
      return { ...s, likes, liked };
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
      if (s.shown >= s.order.length) return startResult(s, now);
      const shown = s.shown + 1;
      const ms = s.answers[s.order[shown - 1]!]!.truth ? TRUTH_MS : STEP_MS;
      return { ...s, shown, clock: { n: s.clock.n + 1, limitMs: ms, endsAt: now + ms } };
    }
    case 'result':
      return nextRound(s, now);
    case 'over':
      return null;
  }
}

export function leave(s: BFState, seat: Seat, now: number): BFState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: BFState = { ...s, gone };
  if (live(t).length === 0) return t;
  if (t.phase === 'write' && allWritten(t)) return startPick(t, now);
  if (t.phase === 'pick' && allPicked(t)) return startReveal(t, now);
  return t;
}

export function summary(p: BFPub): ViewSummary {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  let status = `Round ${p.round} of ${p.rounds}`;
  switch (p.phase) {
    case 'write':
      toAct = all.filter((i) => !p.written[i]);
      status += ' · write a lie';
      break;
    case 'pick':
      toAct = all.filter((i) => !p.picked[i]);
      status += ' · find the truth';
      break;
    case 'reveal':
      status += ' · the reveal';
      break;
    case 'result':
      toAct = all;
      status += ' · scores';
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return { toAct, status, scores: p.scores, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: BFPub): Outcome {
  const top = Math.max(...p.scores);
  const winners = top > 0 ? p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0) : [];
  return { winners, text: `Top score: ${top} points after ${p.rounds} rounds` };
}

/** Bots (vs computer): write a ready-made lie, then pick a random answer that is not their own. */
function bot(s: BFState, seat: Seat, _level: unknown, rng: Rng): BFAction | null {
  if (s.phase === 'write' && s.lies[seat] === null) return { t: 'auto' };
  if (s.phase === 'pick' && s.picks[seat]! < 0) {
    const opts = s.answers.map((_, i) => i).filter((i) => !s.answers[i]!.authors.includes(seat));
    return opts.length ? { t: 'pick', a: opts[rng.int(opts.length)]! } : null;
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
  botDelayMs: 1500,
};
