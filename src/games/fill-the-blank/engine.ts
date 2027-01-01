/**
 * FILL THE BLANK engine ("The Daily Blank"). Each round shows a headline with one or two blanks. One player is the judge;
 * everybody else sends a headline made with cuttings from a hand of seven, or with words of their own (a written cutting,
 * counted per player for the whole match). Then the judge turns the front pages one by one, the same page for everybody,
 * and prints the funniest: one point for its author.
 *
 * A round always gets decided: a headline that came in alone wins at once; if the judge leaves, or lets a page or the final
 * choice run out of time, the other players vote (never for their own). Two headlines that could only vote for each other
 * share the win. Players who miss two rounds in a row are "away": they are not waited for and not made judge.
 *
 * Pure and deterministic: seeded rng in the state, `now` passed in. Views: pages become public one by one as the judge turns
 * them, without authors until the verdict; hands, own page, own vote and written cuttings left are private to their seat.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, cleanText, isInt, isIntArray, isObj, pick } from '../util';
import { ANSWERS, FAMILY_ANSWERS } from './answers';
import { tooStrong } from './language';
import { blanksOf, FAMILY_PROMPTS, PROMPTS } from './prompts';

// ---- settings ---------------------------------------------------------------------------------

export interface FBSettings {
  /** Points needed to win. */
  target: 3 | 5 | 7 | 10;
  /** Seconds to choose cuttings. */
  timer: 45 | 60 | 90;
  /** Written cuttings each player has for the whole match. */
  blanks: 0 | 1 | 2;
  adult: boolean;
}

export const DEFAULT_SETTINGS: FBSettings = { target: 5, timer: 60, blanks: 1, adult: false };

export function parseSettings(x: unknown): FBSettings {
  const o = isObj(x) ? x : {};
  return {
    target: pick(o.target, [3, 5, 7, 10] as const, DEFAULT_SETTINGS.target),
    timer: pick(o.timer, [45, 60, 90] as const, DEFAULT_SETTINGS.timer),
    blanks: pick(o.blanks, [0, 1, 2] as const, DEFAULT_SETTINGS.blanks),
    adult: bool(o.adult, false),
  };
}

// ---- constants --------------------------------------------------------------------------------

export const HAND = 7;
export const MIN_LIVE = 3;
export const TEXT_MAX = 60;
/** The judge has this long per new page (less with many pages), then this long for the choice once all are read. */
export const readMs = (pages: number): number => (pages <= 8 ? 20_000 : 12_000);
export const CHOOSE_MS = 40_000;
export const voteMs = (pages: number): number => 20_000 + 2_500 * pages;
export const resultMs = (pages: number): number => 14_000 + 700 * pages;
/** Rounds missed in a row before nobody waits for a player, and before they stop counting as present. */
export const AWAY_AFTER = 2;
export const LOST_AFTER = 4;
const MAX_WINS = 12;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'submit' | 'judge' | 'vote' | 'result' | 'over';
/** judge = crowned by the judge, vote = by the others, solo = the only one, shared = two that could not be voted on. */
export type How = 'judge' | 'vote' | 'solo' | 'shared' | 'none' | 'empty';

/** One played cutting: an answer id from the deck, or the player's own words. */
export type Played = number | string;

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number;
}

export interface FBResult {
  how: How;
  /** Winning pages (index in the shuffled order), usually one. */
  pages: number[];
  /** Votes per page, when the others voted. */
  votes: number[] | null;
}

/** A printed headline, for the results. */
export interface Win {
  seat: Seat;
  prompt: number;
  cards: Played[];
}

export interface FBState {
  n: number;
  settings: FBSettings;
  rng: number;
  round: number;
  phase: Phase;
  judge: Seat;
  prompt: number;
  promptPile: number[];
  pile: number[];
  hands: number[][];
  /** Per seat: the cuttings played this round, or null. */
  played: (Played[] | null)[];
  /** From the first page on: authors in shuffled order. */
  order: Seat[] | null;
  /** The page on show, and how many pages have been turned up so far. */
  at: number;
  seen: number;
  votes: (number | null)[];
  clock: Clock | null;
  result: FBResult | null;
  scores: number[];
  traded: boolean[];
  /** Written cuttings left, per seat. */
  left: number[];
  /** Rounds missed in a row, per seat. */
  missed: number[];
  gone: boolean[];
  wins: Win[];
  ended: 'target' | 'few' | null;
}

// ---- actions ----------------------------------------------------------------------------------

export type FBAction =
  | { t: 'play'; cards: Played[] }
  | { t: 'trade' }
  | { t: 'show'; page: number }
  | { t: 'pick'; page: number }
  | { t: 'vote'; page: number }
  | { t: 'next' }
  | { t: 'here' };

export function parseAction(x: unknown): FBAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'trade':
    case 'next':
    case 'here':
      return { t: x.t };
    case 'show':
    case 'pick':
    case 'vote':
      return isInt(x.page, 0, 99) ? { t: x.t, page: x.page } : null;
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
  /** Written cuttings each player starts the match with. */
  blanks: number;
  /** Per seat: has sent a headline this round. */
  submitted: boolean[];
  timer: { n: number; limitMs: number } | null;
  /** Pages turned up so far, in shuffled order (authors hidden until the verdict). */
  subs: Played[][] | null;
  /** How many pages there are in all. */
  total: number;
  /** The page the judge shows. */
  at: number;
  /** After the verdict: author of each page. */
  authors: Seat[] | null;
  /** Vote phase: who has voted (never for what). */
  voted: boolean[] | null;
  result: FBResult | null;
  scores: number[];
  traded: boolean[];
  away: boolean[];
  gone: boolean[];
  /** Match over: the winners' printed headlines, latest first. */
  wins: Win[] | null;
  ended: 'target' | 'few' | null;
}

/** A seat's secrets. Written words are never sent back (-1 stands for them), so this stays small in big rooms. */
export interface FBPriv {
  hand: number[];
  mine: number[] | null;
  /** Written cuttings left for the rest of the match. */
  left: number;
  /** While pages are read or voted on: which one is mine. */
  own: number | null;
  vote: number | null;
}

export type FBView = PartyView<FBPub, FBPriv>;

export function publicView(s: FBState): FBPub {
  const over = s.phase === 'over';
  const revealed = s.phase === 'result' || over;
  const shown = !s.order ? null : s.phase === 'judge' ? s.order.slice(0, s.seen) : s.order;
  let wins: Win[] | null = null;
  if (over) {
    const top = leaders(s.scores, s.gone);
    wins = s.wins.filter((w) => top.includes(w.seat)).slice(-MAX_WINS).reverse();
  }
  return {
    n: s.n,
    round: s.round,
    target: s.settings.target,
    phase: s.phase,
    judge: s.judge,
    prompt: s.prompt,
    blanks: s.settings.blanks,
    submitted: s.played.map((p) => p !== null),
    timer: s.clock && !over ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    subs: shown ? shown.map((seat) => s.played[seat]!) : null,
    total: s.order?.length ?? 0,
    at: s.at,
    authors: revealed && s.order ? s.order.slice() : null,
    voted: s.phase === 'vote' ? s.votes.map((v) => v !== null) : null,
    result: s.result,
    scores: s.scores.slice(),
    traded: s.traded.slice(),
    away: awayFlags(s),
    gone: s.gone.slice(),
    wins,
    ended: s.ended,
  };
}

export function privateView(s: FBState, seat: Seat): FBPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over' || s.gone[seat]) return null;
  const p = s.played[seat];
  const own = s.order && (s.phase === 'judge' || s.phase === 'vote') ? s.order.indexOf(seat) : -1;
  return {
    hand: s.hands[seat]!.slice(),
    mine: p && s.phase !== 'result' ? p.map((c) => (typeof c === 'number' ? c : -1)) : null,
    left: s.left[seat]!,
    own: own >= 0 ? own : null,
    vote: s.phase === 'vote' ? (s.votes[seat] ?? null) : null,
  };
}

const PHASES: Phase[] = ['submit', 'judge', 'vote', 'result', 'over'];
const HOWS: How[] = ['judge', 'vote', 'solo', 'shared', 'none', 'empty'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const isPlayed = (x: unknown): x is Played => (typeof x === 'number' ? isInt(x, 0, ANSWERS.length - 1) : typeof x === 'string' && x.length >= 1 && x.length <= TEXT_MAX * 2);
const isCards = (x: unknown): x is Played[] => Array.isArray(x) && x.length >= 1 && x.length <= 2 && x.every(isPlayed);
const orNull = (x: unknown, max: number): x is number | null => x === null || isInt(x, 0, max);

/** Validate an untrusted `{ pub, priv }`. Anything off -> null. */
export function parseView(x: unknown): FBView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100) || !isInt(p.round, 1, 9999) || !isInt(p.target, 1, 99) || !PHASES.includes(p.phase as Phase)) return null;
  const n = p.n;
  const phase = p.phase as Phase;
  if (!isInt(p.judge, 0, n - 1) || !isInt(p.prompt, 0, PROMPTS.length - 1) || !isInt(p.blanks, 0, 2)) return null;
  if (!boolArr(p.submitted, n) || !boolArr(p.traded, n) || !boolArr(p.gone, n) || !boolArr(p.away, n) || !isIntArray(p.scores, n, 0, 9999)) return null;
  let timer: FBPub['timer'] = null;
  if (p.timer !== null) {
    if (!isObj(p.timer) || !isInt(p.timer.n, 0, 1e9) || !isInt(p.timer.limitMs, 1, 600_000)) return null;
    timer = { n: p.timer.n, limitMs: p.timer.limitMs };
  }
  if (!isInt(p.total, 0, n) || !isInt(p.at, 0, n)) return null;
  let subs: Played[][] | null = null;
  if (p.subs !== null) {
    if (!Array.isArray(p.subs) || p.subs.length < 1 || p.subs.length > p.total || !p.subs.every(isCards)) return null;
    subs = p.subs as Played[][];
    if (p.at >= subs.length) return null;
  }
  if ((phase === 'judge' || phase === 'vote') && !subs) return null;
  let authors: Seat[] | null = null;
  if (p.authors !== null) {
    if (!subs || !isIntArray(p.authors, subs.length, 0, n - 1)) return null;
    authors = p.authors;
  }
  if (!(p.voted === null || boolArr(p.voted, n))) return null;
  let result: FBResult | null = null;
  if (p.result !== null) {
    const r = p.result;
    if (!isObj(r) || !HOWS.includes(r.how as How)) return null;
    const k = subs?.length ?? 0;
    if (!Array.isArray(r.pages) || r.pages.length > k || !isIntArray(r.pages, null, 0, Math.max(0, k - 1))) return null;
    if (!(r.votes === null || isIntArray(r.votes, k, 0, n))) return null;
    result = { how: r.how as How, pages: r.pages, votes: r.votes as number[] | null };
  }
  if (phase === 'result' && !result) return null;
  let wins: Win[] | null = null;
  if (p.wins !== null) {
    if (!Array.isArray(p.wins) || p.wins.length > MAX_WINS) return null;
    wins = [];
    for (const w of p.wins) {
      if (!isObj(w) || !isInt(w.seat, 0, n - 1) || !isInt(w.prompt, 0, PROMPTS.length - 1) || !isCards(w.cards)) return null;
      wins.push({ seat: w.seat, prompt: w.prompt, cards: w.cards });
    }
  }
  if (!(p.ended === null || p.ended === 'target' || p.ended === 'few')) return null;
  const pub: FBPub = {
    n,
    round: p.round,
    target: p.target,
    phase,
    judge: p.judge,
    prompt: p.prompt,
    blanks: p.blanks,
    submitted: p.submitted,
    timer,
    subs,
    total: p.total,
    at: p.at,
    authors,
    voted: p.voted as boolean[] | null,
    result,
    scores: p.scores,
    traded: p.traded,
    away: p.away,
    gone: p.gone,
    wins,
    ended: p.ended,
  };
  let priv: FBPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || !isIntArray(q.hand, null, 0, ANSWERS.length - 1) || q.hand.length > HAND) return null;
    if (!(q.mine === null || (isIntArray(q.mine, null, -1, ANSWERS.length - 1) && q.mine.length >= 1 && q.mine.length <= 2))) return null;
    if (!isInt(q.left, 0, 2) || !orNull(q.own, n) || !orNull(q.vote, n)) return null;
    priv = { hand: q.hand, mine: q.mine as number[] | null, left: q.left, own: q.own, vote: q.vote };
  }
  return { pub, priv };
}

// ---- helpers ----------------------------------------------------------------------------------

const seats = (n: number): Seat[] => Array.from({ length: n }, (_, i) => i);
const live = (s: FBState): Seat[] => seats(s.n).filter((i) => !s.gone[i]);

/** Players whom the match waits for: everybody still here, minus those who are away (unless that leaves too few). */
function awaited(gone: boolean[], away: boolean[]): Seat[] {
  const here = seats(gone.length).filter((i) => !gone[i]);
  const active = here.filter((i) => !away[i]);
  return active.length >= MIN_LIVE ? active : here;
}
const awayFlags = (s: FBState): boolean[] => s.missed.map((m, i) => m >= AWAY_AFTER && !s.gone[i]);
const expected = (s: FBState): Seat[] => awaited(s.gone, awayFlags(s));

/** Seats with the top score among the players still here (nobody while that is 0). */
function leaders(scores: number[], gone: boolean[]): Seat[] {
  const top = Math.max(0, ...scores.filter((_, i) => !gone[i]));
  return top > 0 ? seats(scores.length).filter((i) => !gone[i] && scores[i] === top) : [];
}

const answerPool = (adult: boolean): number[] => seats(adult ? ANSWERS.length : FAMILY_ANSWERS.length);
const promptPool = (adult: boolean): number[] => seats(adult ? PROMPTS.length : FAMILY_PROMPTS.length);

/** Working copy used while dealing: draws cuttings, reshuffling the ones nobody holds when the pile runs dry. */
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

/** The next judge: the next player in seat order who is here and not away. */
export function judgeAfter(p: { judge: Seat; gone: boolean[]; away: boolean[] }): Seat {
  const ok = awaited(p.gone, p.away);
  return ok.find((s) => s > p.judge) ?? ok[0] ?? p.judge;
}

/** Start a round with `judge`: new headline, clear submissions. */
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
    at: 0,
    seen: 0,
    votes: Array<number | null>(s.n).fill(null),
    result: null,
    clock: newClock(s, s.settings.timer * 1000, now),
  };
}

const over = (s: FBState, ended: 'target' | 'few'): FBState => ({ ...s, phase: 'over', clock: null, ended });

/** Round decided: score, take away the played cuttings, refill those hands, then wait for "next" (or end the match). */
function finish(s: FBState, how: How, pages: number[], votes: number[] | null, now: number): FBState {
  const scores = s.scores.slice();
  const wins = s.wins.slice();
  for (const p of pages) {
    const seat = s.order![p]!;
    scores[seat]! += 1;
    wins.push({ seat, prompt: s.prompt, cards: s.played[seat]! });
  }
  const rng = makeRng(s.rng);
  const d = new Dealer(s, rng, answerPool(s.settings.adult));
  const used = new Set<number>();
  s.played.forEach((p, seat) => {
    for (const c of p ?? []) if (typeof c === 'number') used.add(c);
    if (p) d.hands[seat] = d.hands[seat]!.filter((c) => !p.includes(c));
  });
  s.played.forEach((p, seat) => p && !s.gone[seat] && d.fill(seat, used));
  const t: FBState = { ...s, scores, wins, result: { how, pages, votes }, rng: rng.state(), pile: d.pile, hands: d.hands };
  if (scores.some((v, i) => !s.gone[i] && v >= s.settings.target)) return over(t, 'target');
  return { ...t, phase: 'result', clock: newClock(t, resultMs(s.order?.length ?? 0), now) };
}

/** Everyone is in (or time is up): shuffle the headlines and open the first page, or settle what needs no judge. */
function close(s: FBState, now: number): FBState {
  const rng = makeRng(s.rng);
  const subs = seats(s.n).filter((i) => s.played[i] !== null);
  if (subs.length === 0) return finish(s, 'empty', [], null, now);
  const t: FBState = { ...s, order: shuffle(subs, rng), rng: rng.state() };
  if (subs.length === 1) return finish(t, 'solo', [0], null, now);
  if (s.gone[s.judge]) return toVote(t, now);
  return { ...t, phase: 'judge', at: 0, seen: 1, clock: newClock(s, readMs(subs.length), now) };
}

/** No judge any more: the others decide. Two authors alone could only swap votes, so they share the win. */
function toVote(s: FBState, now: number): FBState {
  const k = s.order!.length;
  const voters = live(s).filter((i) => i !== s.judge);
  if (k === 2 && voters.every((i) => s.order!.includes(i))) return finish(s, 'shared', [0, 1], null, now);
  return { ...s, phase: 'vote', at: 0, seen: k, votes: Array<number | null>(s.n).fill(null), clock: newClock(s, voteMs(k), now) };
}

function countVotes(s: FBState, now: number): FBState {
  const votes = s.order!.map((_, i) => s.votes.filter((v) => v === i).length);
  const top = Math.max(...votes);
  if (top === 0) return finish(s, 'none', [], votes, now);
  return finish(s, 'vote', votes.flatMap((v, i) => (v === top ? [i] : [])), votes, now);
}

const waitingFor = (s: FBState): Seat[] => expected(s).filter((i) => i !== s.judge && s.played[i] === null);
const notVoted = (s: FBState): Seat[] => expected(s).filter((i) => i !== s.judge && s.votes[i] === null);

const back = (s: FBState, seat: Seat): number[] => (s.missed[seat] ? s.missed.map((m, i) => (i === seat ? 0 : m)) : s.missed);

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
    at: 0,
    seen: 0,
    votes: Array<number | null>(n).fill(null),
    clock: null,
    result: null,
    scores: Array<number>(n).fill(0),
    traded: Array<boolean>(n).fill(false),
    left: Array<number>(n).fill(settings.blanks),
    missed: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
    wins: [],
    ended: null,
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
      let written = 0;
      for (const c of a.cards) {
        if (typeof c === 'number') {
          if (!hand.includes(c) || ids.has(c)) return null;
          ids.add(c);
        } else if (++written > s.left[seat]! || c.length === 0 || Array.from(c).length > TEXT_MAX || tooStrong(c, s.settings.adult)) return null;
      }
      const played = s.played.slice();
      played[seat] = a.cards.slice();
      const left = s.left.slice();
      left[seat]! -= written;
      const t = { ...s, played, left, missed: back(s, seat) };
      return waitingFor(t).length === 0 ? close(t, now) : t;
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
      return { ...s, rng: rng.state(), pile: d.pile, hands: d.hands, traded, missed: back(s, seat) };
    }
    case 'show': {
      // Any page already turned up, or the next new one. Only a new page gives the judge new time.
      if (s.phase !== 'judge' || seat !== s.judge || a.page > s.seen || a.page >= s.order!.length || a.page === s.at) return null;
      const t = { ...s, at: a.page, missed: back(s, seat) };
      if (a.page < s.seen) return t;
      const seen = s.seen + 1;
      return { ...t, seen, clock: newClock(s, seen === s.order!.length ? CHOOSE_MS : readMs(s.order!.length), now) };
    }
    case 'pick': {
      if (s.phase !== 'judge' || seat !== s.judge || s.seen < s.order!.length || a.page >= s.order!.length) return null;
      return finish({ ...s, missed: back(s, seat) }, 'judge', [a.page], null, now);
    }
    case 'vote': {
      if (s.phase !== 'vote' || seat === s.judge || a.page >= s.order!.length || s.order![a.page] === seat || s.votes[seat] === a.page) return null;
      const votes = s.votes.slice();
      votes[seat] = a.page;
      const t = { ...s, votes, missed: back(s, seat) };
      return notVoted(t).length === 0 ? countVotes(t, now) : t;
    }
    case 'next': {
      if (s.phase !== 'result' || !expected(s).includes(seat)) return null;
      return nextRound(s, now);
    }
    case 'here':
      return s.missed[seat] && s.phase !== 'over' ? { ...s, missed: back(s, seat) } : null;
  }
}

function nextRound(s: FBState, now: number): FBState {
  if (live(s).filter((i) => s.missed[i]! < LOST_AFTER).length < MIN_LIVE) return over(s, 'few');
  return startRound(s, judgeAfter({ ...s, away: awayFlags(s) }), s.round + 1, now);
}

export function tick(s: FBState, now: number): FBState | null {
  if (!s.clock || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'submit':
      return close({ ...s, missed: s.missed.map((m, i) => (i === s.judge || s.gone[i] || s.played[i] ? m : m + 1)) }, now);
    case 'judge':
      // An idle judge: the others take over, and nobody makes them judge again until they do something.
      return toVote({ ...s, missed: s.missed.map((m, i) => (i === s.judge ? Math.max(m + 1, AWAY_AFTER) : m)) }, now);
    case 'vote':
      return countVotes(s, now);
    case 'result':
      return nextRound(s, now);
    default:
      return null;
  }
}

/** A player left for good: never wait for them. What they sent stays in the round, still without a name. */
export function leave(s: FBState, seat: Seat, now: number): FBState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const t: FBState = { ...s, gone: s.gone.map((g, i) => g || i === seat) };
  if (s.phase === 'over') return t;
  if (live(t).length < MIN_LIVE) return over(t, 'few');
  if (s.phase === 'submit') return waitingFor(t).length === 0 ? close(t, now) : t;
  if (s.phase === 'judge' && seat === s.judge) return toVote(t, now);
  if (s.phase === 'vote') return notVoted(t).length === 0 ? countVotes(t, now) : t;
  return t;
}

export function summary(p: FBPub): ViewSummary {
  const here = awaited(p.gone, p.away);
  let toAct: Seat[] = [];
  let status = '';
  let turnText: string | undefined;
  switch (p.phase) {
    case 'submit':
      toAct = here.filter((i) => i !== p.judge && !p.submitted[i]);
      status = `Round ${p.round} · fill the blank`;
      break;
    case 'judge':
      toAct = p.gone[p.judge] ? [] : [p.judge];
      status = `Round ${p.round} · the judge reads`;
      turnText = 'You are the judge!';
      break;
    case 'vote':
      toAct = here.filter((i) => i !== p.judge && !p.voted?.[i]);
      status = `Round ${p.round} · vote`;
      break;
    case 'result':
      toAct = here;
      status = `Round ${p.round} · printed`;
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return { toAct, scores: p.scores, status, turnText, quiet: p.phase !== 'judge', outcome: p.phase === 'over' ? outcome(p) : null, endMs: p.ended === 'target' ? 7000 : 2500 };
}

function outcome(p: FBPub): Outcome {
  const winners = leaders(p.scores, p.gone);
  const text = p.ended === 'few' ? 'Too few players left, so the paper closes early.' : `First to ${p.target} points.`;
  return { winners, text };
}

export const engine: GameEngine<FBState, FBAction, FBPub, FBPriv, FBSettings> = { init, parseAction, apply, tick, publicView, privateView, parseView, summary, leave };
