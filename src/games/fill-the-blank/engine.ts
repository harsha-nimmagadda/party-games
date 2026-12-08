/**
 * FILL THE BLANK engine. A judge reads a prompt with one or two blanks; everyone else plays answer cards from a
 * 7-card hand (plus optional "blank cards" they write themselves, <= 60 chars). When all are in (or the clock runs
 * out) the submissions are shown anonymously and shuffled; the judge crowns the funniest, the author is revealed
 * and scores +1. The judge rotates. First to the target score wins.
 *
 * Pure and deterministic: seeded rng in the state, `now` passed in. Views: the public view carries submissions only
 * while judging (authors hidden until the pick); a hand is a private list of card ids.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, cleanText, isInt, isIntArray, isObj, pick } from '../util';
import { ADULT_ANSWERS, ANSWERS, FAMILY_ANSWERS } from './answers';
import { ADULT_PROMPTS, blanksOf, FAMILY_PROMPTS, PROMPTS } from './prompts';

// ---- settings ---------------------------------------------------------------------------------

export interface FBSettings {
  /** Points needed to win. */
  target: 5 | 7 | 10;
  /** Seconds to choose cards. */
  timer: 60 | 90;
  /** Custom blank cards each player holds (they write the text). */
  blanks: 0 | 1 | 2;
  adult: boolean;
}

export const DEFAULT_SETTINGS: FBSettings = { target: 7, timer: 60, blanks: 1, adult: false };

export function parseSettings(x: unknown): FBSettings {
  const o = isObj(x) ? x : {};
  return {
    target: pick(o.target, [5, 7, 10] as const, DEFAULT_SETTINGS.target),
    timer: pick(o.timer, [60, 90] as const, DEFAULT_SETTINGS.timer),
    blanks: pick(o.blanks, [0, 1, 2] as const, DEFAULT_SETTINGS.blanks),
    adult: bool(o.adult, false),
  };
}

// ---- constants --------------------------------------------------------------------------------

export const HAND = 7;
export const MIN_LIVE = 3;
export const JUDGE_MS = 90_000;
export const RESULT_MS = 15_000;
export const TEXT_MAX = 60;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'submit' | 'judge' | 'result' | 'over';
export type ResultReason = 'pick' | 'noSubs' | 'judgeLeft' | 'judgeIdle';

/** One played card: an answer id from the deck, or free text from a blank card. */
export type Played = number | string;

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number;
}

export interface FBResult {
  /** Winning seat (null = round skipped). */
  winner: Seat | null;
  /** Index of the winning submission in the shuffled order. */
  index: number | null;
  reason: ResultReason;
}

export interface FBState {
  n: number;
  settings: FBSettings;
  rng: number;
  round: number;
  phase: Phase;
  judge: Seat;
  /** Prompt id of the current round. */
  prompt: number;
  promptPile: number[];
  pile: number[];
  hands: number[][];
  /** Per seat: the cards played this round, or null. */
  played: (Played[] | null)[];
  /** Judge phase onward: submitter seats in shuffled order. */
  order: Seat[] | null;
  clock: Clock | null;
  result: FBResult | null;
  scores: number[];
  traded: boolean[];
  gone: boolean[];
}

// ---- actions ----------------------------------------------------------------------------------

export type FBAction = { t: 'play'; cards: Played[] } | { t: 'trade' } | { t: 'pick'; index: number } | { t: 'next' };

export function parseAction(x: unknown): FBAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'trade':
    case 'next':
      return { t: x.t };
    case 'pick':
      return isInt(x.index, 0, 99) ? { t: 'pick', index: x.index } : null;
    case 'play': {
      if (!Array.isArray(x.cards) || x.cards.length < 1 || x.cards.length > 2) return null;
      const cards: Played[] = [];
      for (const c of x.cards) {
        if (typeof c === 'number') {
          if (!isInt(c, 0, ANSWERS.length - 1)) return null;
          cards.push(c);
        } else {
          const t = cleanText(c, TEXT_MAX);
          if (t === null) return null;
          cards.push(t);
        }
      }
      return { t: 'play', cards };
    }
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

export interface FBPub {
  n: number;
  round: number;
  target: number;
  phase: Phase;
  judge: Seat;
  prompt: number;
  /** Blank cards each player holds. */
  blanks: number;
  /** Per seat: has played this round. */
  submitted: boolean[];
  timer: { n: number; limitMs: number } | null;
  /** Judging onward: submissions in shuffled order (authors hidden until the pick). */
  subs: Played[][] | null;
  /** After the pick: author seat of each submission. */
  authors: Seat[] | null;
  result: FBResult | null;
  scores: number[];
  traded: boolean[];
  gone: boolean[];
}

/** A seat's secrets: its hand and what it played (custom cards shown as -1). */
export interface FBPriv {
  hand: number[];
  mine: number[] | null;
}

export type FBView = PartyView<FBPub, FBPriv>;

export function publicView(s: FBState): FBPub {
  const judging = s.order !== null && (s.phase === 'judge' || s.phase === 'result' || s.phase === 'over');
  const revealed = s.phase === 'result' || s.phase === 'over';
  return {
    n: s.n,
    round: s.round,
    target: s.settings.target,
    phase: s.phase,
    judge: s.judge,
    prompt: s.prompt,
    blanks: s.settings.blanks,
    submitted: s.played.map((p) => p !== null),
    timer: s.clock && s.phase !== 'over' ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    subs: judging ? s.order!.map((seat) => s.played[seat]!) : null,
    authors: judging && revealed && s.result?.reason === 'pick' ? s.order!.slice() : null,
    result: s.result,
    scores: s.scores.slice(),
    traded: s.traded.slice(),
    gone: s.gone.slice(),
  };
}

export function privateView(s: FBState, seat: Seat): FBPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over' || s.gone[seat]) return null;
  const p = s.played[seat];
  const hand = s.hands[seat] ?? [];
  return { hand: hand.slice(), mine: p && s.phase !== 'result' ? p.map((c) => (typeof c === 'number' ? c : -1)) : null };
}

const PHASES: Phase[] = ['submit', 'judge', 'result', 'over'];
const REASONS: ResultReason[] = ['pick', 'noSubs', 'judgeLeft', 'judgeIdle'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const isPlayed = (x: unknown): x is Played => (typeof x === 'number' ? isInt(x, 0, ANSWERS.length - 1) : typeof x === 'string' && x.length >= 1 && x.length <= TEXT_MAX * 2);

/** Validate an untrusted `{ pub, priv }`. Anything off -> null. */
export function parseView(x: unknown): FBView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100) || !isInt(p.round, 1, 9999) || !isInt(p.target, 1, 99) || !PHASES.includes(p.phase as Phase)) return null;
  const n = p.n;
  if (!isInt(p.judge, 0, n - 1) || !isInt(p.prompt, 0, PROMPTS.length - 1) || !isInt(p.blanks, 0, 2)) return null;
  if (!boolArr(p.submitted, n) || !boolArr(p.traded, n) || !boolArr(p.gone, n) || !isIntArray(p.scores, n, 0, 999)) return null;
  let timer: FBPub['timer'] = null;
  if (p.timer !== null) {
    if (!isObj(p.timer) || !isInt(p.timer.n, 0, 1e9) || !isInt(p.timer.limitMs, 1, 600_000)) return null;
    timer = { n: p.timer.n, limitMs: p.timer.limitMs };
  }
  let subs: Played[][] | null = null;
  if (p.subs !== null) {
    if (!Array.isArray(p.subs) || p.subs.length > n - 1) return null;
    subs = [];
    for (const e of p.subs) {
      if (!Array.isArray(e) || e.length < 1 || e.length > 2 || !e.every(isPlayed)) return null;
      subs.push(e as Played[]);
    }
  }
  let authors: Seat[] | null = null;
  if (p.authors !== null) {
    if (!subs || !isIntArray(p.authors, subs.length, 0, n - 1)) return null;
    authors = p.authors;
  }
  let result: FBResult | null = null;
  if (p.result !== null) {
    const r = p.result;
    if (!isObj(r) || !REASONS.includes(r.reason as ResultReason)) return null;
    if (!(r.winner === null || isInt(r.winner, 0, n - 1)) || !(r.index === null || isInt(r.index, 0, n))) return null;
    result = { winner: r.winner as Seat | null, index: r.index as number | null, reason: r.reason as ResultReason };
  }
  const pub: FBPub = {
    n,
    round: p.round,
    target: p.target,
    phase: p.phase as Phase,
    judge: p.judge,
    prompt: p.prompt,
    blanks: p.blanks,
    submitted: p.submitted,
    timer,
    subs,
    authors,
    result,
    scores: p.scores,
    traded: p.traded,
    gone: p.gone,
  };
  let priv: FBPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || !isIntArray(q.hand, null, 0, ANSWERS.length - 1) || q.hand.length > HAND) return null;
    if (!(q.mine === null || (isIntArray(q.mine, null, -1, ANSWERS.length - 1) && q.mine.length >= 1 && q.mine.length <= 2))) return null;
    priv = { hand: q.hand, mine: q.mine as number[] | null };
  }
  return { pub, priv };
}

// ---- helpers ----------------------------------------------------------------------------------

const live = (s: FBState): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i]);

const answerPool = (adult: boolean): number[] => Array.from({ length: adult ? ANSWERS.length : FAMILY_ANSWERS.length }, (_, i) => i);
const promptPool = (adult: boolean): number[] => Array.from({ length: adult ? PROMPTS.length : FAMILY_PROMPTS.length }, (_, i) => i);

/** Working copy used while dealing: draws cards, reshuffling unheld ones when the pile runs dry. */
class Dealer {
  pile: number[];
  hands: number[][];
  constructor(s: FBState, readonly rng: ReturnType<typeof makeRng>, private pool: number[]) {
    this.pile = s.pile.slice();
    this.hands = s.hands.map((h) => h.slice());
  }
  draw(k: number, avoid: Iterable<number> = []): number[] {
    if (this.pile.length < k) {
      const skip = new Set<number>([...this.pile, ...avoid]);
      for (const h of this.hands) for (const c of h) skip.add(c);
      this.pile = this.pile.concat(shuffle(this.pool.filter((c) => !skip.has(c)), this.rng));
    }
    return this.pile.splice(0, k);
  }
  fill(seat: Seat, avoid: Iterable<number> = []): void {
    const h = this.hands[seat]!;
    if (h.length < HAND) h.push(...this.draw(HAND - h.length, avoid));
  }
}

function newClock(s: FBState, limitMs: number, now: number): Clock {
  return { n: (s.clock?.n ?? 0) + 1, limitMs, endsAt: now + limitMs };
}

function nextLive(s: FBState, from: Seat): Seat {
  for (let i = 1; i <= s.n; i++) {
    const c = (from + i) % s.n;
    if (!s.gone[c]) return c;
  }
  return from;
}

/** Start a round with `judge`: new prompt, clear submissions. */
function startRound(s: FBState, judge: Seat, round: number, now: number): FBState {
  const rng = makeRng(s.rng);
  let promptPile = s.promptPile.slice();
  if (promptPile.length === 0) promptPile = shuffle(promptPool(s.settings.adult).filter((p) => p !== s.prompt), rng);
  const prompt = promptPile.shift()!;
  return {
    ...s,
    rng: rng.state(),
    round,
    phase: 'submit',
    judge,
    prompt,
    promptPile,
    played: Array<Played[] | null>(s.n).fill(null),
    order: null,
    result: null,
    clock: newClock(s, s.settings.timer * 1000, now),
  };
}

function over(s: FBState): FBState {
  return { ...s, phase: 'over', clock: null };
}

/** Round done: score, refill the hands of everyone who played, then wait for "next" (or end the match). */
function finish(s: FBState, index: number | null, reason: ResultReason, now: number): FBState {
  const winner = index !== null && s.order ? s.order[index]! : null;
  const scores = s.scores.slice();
  if (winner !== null) scores[winner]! += 1;
  let t: FBState = { ...s, scores, result: { winner, index, reason } };
  if (reason === 'pick') {
    // Played cards leave the hands, then everybody who played draws back up to a full hand.
    const rng = makeRng(t.rng);
    const d = new Dealer(t, rng, answerPool(t.settings.adult));
    const used = new Set<number>();
    for (let seat = 0; seat < t.n; seat++) {
      const p = t.played[seat];
      if (!p) continue;
      for (const c of p) if (typeof c === 'number') used.add(c);
      d.hands[seat] = d.hands[seat]!.filter((c) => !p.includes(c));
    }
    for (let seat = 0; seat < t.n; seat++) if (t.played[seat]) d.fill(seat, used);
    t = { ...t, rng: rng.state(), pile: d.pile, hands: d.hands };
  }
  if (winner !== null && scores[winner]! >= t.settings.target) return over(t);
  return { ...t, phase: 'result', clock: newClock(t, RESULT_MS, now) };
}

/** Everyone is in (or time is up): shuffle the submissions and hand them to the judge. */
function toJudge(s: FBState, now: number): FBState {
  const subs = Array.from({ length: s.n }, (_, i) => i).filter((i) => s.played[i] !== null);
  if (subs.length === 0) return finish(s, null, 'noSubs', now);
  const rng = makeRng(s.rng);
  const order = shuffle(subs, rng);
  return { ...s, rng: rng.state(), phase: 'judge', order, clock: newClock(s, JUDGE_MS, now) };
}

const waitingFor = (s: FBState): Seat[] => live(s).filter((i) => i !== s.judge && s.played[i] === null);

// ---- engine -----------------------------------------------------------------------------------

export function init(players: PlayerInfo[], settings: FBSettings, seed: number, now: number, _mode?: PlayMode): FBState {
  const n = players.length;
  const rng = makeRng(seed);
  const base: FBState = {
    n,
    settings,
    rng: 0,
    round: 0,
    phase: 'submit',
    judge: 0,
    prompt: 0,
    promptPile: shuffle(promptPool(settings.adult), rng),
    pile: shuffle(answerPool(settings.adult), rng),
    hands: Array.from({ length: n }, () => []),
    played: Array<Played[] | null>(n).fill(null),
    order: null,
    clock: null,
    result: null,
    scores: Array<number>(n).fill(0),
    traded: Array<boolean>(n).fill(false),
    gone: Array<boolean>(n).fill(false),
  };
  const d = new Dealer(base, rng, answerPool(settings.adult));
  for (let i = 0; i < n; i++) d.fill(i);
  const judge = rng.int(n);
  return startRound({ ...base, rng: rng.state(), pile: d.pile, hands: d.hands }, judge, 1, now);
}

export function apply(s: FBState, seat: Seat, a: FBAction, now: number): FBState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'play': {
      if (s.phase !== 'submit' || seat === s.judge || s.played[seat] !== null) return null;
      if (a.cards.length !== blanksOf(s.prompt)) return null;
      const hand = s.hands[seat]!;
      const ids = new Set<number>();
      let custom = 0;
      for (const c of a.cards) {
        if (typeof c === 'number') {
          if (!hand.includes(c) || ids.has(c)) return null;
          ids.add(c);
        } else if (++custom > s.settings.blanks || c.length === 0 || c.length > TEXT_MAX) return null;
      }
      const played = s.played.slice();
      played[seat] = a.cards.slice();
      const t = { ...s, played };
      return waitingFor(t).length === 0 ? toJudge(t, now) : t;
    }
    case 'trade': {
      if (s.phase !== 'submit' || seat === s.judge || s.played[seat] !== null || s.traded[seat]) return null;
      const rng = makeRng(s.rng);
      const d = new Dealer(s, rng, answerPool(s.settings.adult));
      const old = d.hands[seat]!;
      d.hands[seat] = [];
      d.fill(seat, old);
      const traded = s.traded.slice();
      traded[seat] = true;
      return { ...s, rng: rng.state(), pile: d.pile, hands: d.hands, traded };
    }
    case 'pick': {
      if (s.phase !== 'judge' || seat !== s.judge || !s.order || a.index >= s.order.length) return null;
      return finish(s, a.index, 'pick', now);
    }
    case 'next': {
      if (s.phase !== 'result') return null;
      return nextRound(s, now);
    }
  }
}

function nextRound(s: FBState, now: number): FBState {
  if (live(s).length < MIN_LIVE) return over(s);
  return startRound(s, nextLive(s, s.judge), s.round + 1, now);
}

export function tick(s: FBState, now: number): FBState | null {
  if (!s.clock || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'submit':
      return toJudge(s, now);
    case 'judge':
      return finish(s, null, 'judgeIdle', now);
    case 'result':
      return nextRound(s, now);
    default:
      return null;
  }
}

/** A player left for good: never wait for them. */
export function leave(s: FBState, seat: Seat, now: number): FBState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: FBState = { ...s, gone };
  if (s.phase === 'over') return t;
  if (live(t).length < MIN_LIVE) return over(t);
  if (s.phase === 'submit') {
    if (seat === s.judge) return finish(t, null, 'judgeLeft', now);
    return waitingFor(t).length === 0 ? toJudge(t, now) : t;
  }
  if (s.phase === 'judge' && seat === s.judge) return finish(t, null, 'judgeLeft', now);
  return t;
}

export function summary(p: FBPub): ViewSummary {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  let status = `Round ${p.round} · first to ${p.target}`;
  switch (p.phase) {
    case 'submit':
      toAct = all.filter((i) => i !== p.judge && !p.submitted[i]);
      status = `Round ${p.round} · play your cards`;
      break;
    case 'judge':
      toAct = p.gone[p.judge] ? [] : [p.judge];
      status = `Round ${p.round} · the judge decides`;
      break;
    case 'result':
      toAct = all;
      status = `Round ${p.round} · winner revealed`;
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return { toAct, scores: p.scores, status, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: FBPub): Outcome {
  const top = Math.max(...p.scores);
  const winners = top > 0 ? p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0) : [];
  return { winners, text: top > 0 ? `Top score: ${top} point${top === 1 ? '' : 's'}` : 'Nobody scored' };
}

export const engine: GameEngine<FBState, FBAction, FBPub, FBPriv, FBSettings> = {
  init,
  parseAction,
  apply,
  tick,
  publicView,
  privateView,
  parseView,
  summary,
  leave,
};

export { ADULT_ANSWERS, ADULT_PROMPTS };
