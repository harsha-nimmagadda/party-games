/**
 * ON YOUR HEAD engine.
 *
 * One player at a time is the GUESSER. They press start and get a run of cards; everyone else gives clues (no saying the
 * card!). Right = 1 point and a new card, pass = a new card. When the clock ends, a recap lists the cards: the guesser can
 * put a wrong nod right there. Then the next player is up. Everybody who stays gets `turns` turns.
 *
 * Who may see the card of the moment:
 *  - Online: everybody EXCEPT the guesser, each on their own phone. It is in their private views, never in the public one
 *    (the guesser receives that too) and never in the guesser's.
 *  - Pass & play: it is on the one phone, which the guesser holds to their forehead, so it is in the guesser's view.
 * A card that is done (got or passed) is no secret any more and is listed in the public view.
 *
 * Turn order: a fixed rota of `turns` rounds. Seats that left are stepped over, so nobody gets a turn more than anyone else.
 *
 * Pure and deterministic: seeded rng in the state, `now` passed in, no DOM.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, isStr, pick } from '../util';
import { DECK_IDS, DECKS, isCard, poolDecks, spareDecks } from './decks';

// ---- settings ---------------------------------------------------------------------------------

export interface OYSettings {
  /** Seconds per turn. */
  secs: 60 | 90;
  /** Turns each player gets as guesser. */
  turns: 1 | 2 | 3;
  /** Deck id or 'mix'. */
  deck: string;
  adult: boolean;
}

export const DEFAULT_SETTINGS: OYSettings = { secs: 60, turns: 2, deck: 'mix', adult: false };

export function parseSettings(x: unknown): OYSettings {
  const o = isObj(x) ? x : {};
  const adult = bool(o.adult, false);
  let deck = typeof o.deck === 'string' && (o.deck === 'mix' || DECK_IDS.includes(o.deck)) ? o.deck : 'mix';
  if (!adult && DECKS.find((d) => d.id === deck)?.adult) deck = 'mix';
  return { secs: pick(o.secs, [60, 90] as const, 60), turns: pick(o.turns, [1, 2, 3] as const, 2), deck, adult };
}

// ---- timings and limits -----------------------------------------------------------------------

/** "Get ready" (2 s), then 3-2-1. */
export const COUNT_MS = 5000;
/** Online: how long the guesser may dawdle before the turn is skipped. */
export const READY_MS = 60_000;
/** Online: the recap moves on by itself after this long. */
export const RECAP_MS = 30_000;
/** No human gets through more cards than this in one turn. */
export const MAX_LOG = 120;
/** Cards listed in the final view, over all players (keeps it inside the 24 KB budget). */
export const MAX_HISTORY = 2400;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'ready' | 'count' | 'play' | 'recap' | 'over';
/** What became of a card. 'time': it was still showing when the clock ran out. */
export type Result = 'got' | 'pass' | 'time';

interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface LogEntry {
  /** Card code (see decks.ts). */
  c: number;
  r: Result;
}

export interface OYState {
  n: number;
  pass: boolean;
  settings: OYSettings;
  rng: number;
  /** Place in the rota, 0 .. n * turns - 1. Seat of slot k: (first + k) % n. */
  slot: number;
  first: Seat;
  /** 1-based number of this turn, counting only turns that really came up. */
  turn: number;
  phase: Phase;
  guesser: Seat;
  /** Shuffled card codes and the next index to draw. */
  pool: number[];
  pos: number;
  /** The card showing right now (play phase only). */
  card: number | null;
  log: LogEntry[];
  /** Cards of each seat's finished turns. */
  hist: LogEntry[][];
  clock: Clock;
  scores: number[];
  gone: boolean[];
}

function buildPool(settings: OYSettings, rng: ReturnType<typeof makeRng>): number[] {
  const codes = (decks: number[]) => shuffle(decks.flatMap((d) => DECKS[d]!.cards.map((_, i) => d * 1000 + i)), rng);
  return [...codes(poolDecks(settings.deck, settings.adult)), ...codes(spareDecks(settings.deck, settings.adult))];
}

/** Put the next card up, reshuffling when every card of every deck is used up. */
function draw(s: OYState): OYState {
  if (s.pos < s.pool.length) return { ...s, pos: s.pos + 1, card: s.pool[s.pos]! };
  const rng = makeRng(s.rng);
  const pool = buildPool(s.settings, rng);
  return { ...s, rng: rng.state(), pool, pos: 1, card: pool[0]! };
}

// ---- actions ----------------------------------------------------------------------------------

/**
 * `k`: how many cards were done when the player answered. A second answer for the same card (a nod and a touch together,
 * a message sent twice) no longer fits and is refused.
 */
export type OYAction = { t: 'start' } | { t: 'hit'; k: number } | { t: 'skip'; k: number } | { t: 'stop' } | { t: 'fix'; i: number; ok: boolean } | { t: 'next' };

export function parseAction(x: unknown): OYAction | null {
  if (!isObj(x)) return null;
  switch (x.t) {
    case 'start':
    case 'stop':
    case 'next':
      return { t: x.t };
    case 'hit':
    case 'skip':
      return isInt(x.k, 0, MAX_LOG) ? { t: x.t, k: x.k } : null;
    case 'fix':
      return isInt(x.i, 0, MAX_LOG) && typeof x.ok === 'boolean' ? { t: 'fix', i: x.i, ok: x.ok } : null;
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

export interface OYPub {
  n: number;
  /** Is the card on the one shared phone? Otherwise it is on everybody's phone but the guesser's. */
  pass: boolean;
  turn: number;
  /** Turns in this match as it stands now (fewer once somebody has left). */
  turns: number;
  phase: Phase;
  guesser: Seat;
  /** Who is up after this turn (null = this is the last one). */
  next: Seat | null;
  /** The setting's deck id ('mix' or a deck id). */
  deck: string;
  timer: { n: number; limitMs: number } | null;
  /** Finished cards of this turn. */
  log: LogEntry[];
  scores: number[];
  gone: boolean[];
  /** Match over: every seat's cards, packed as code * 2 + (got ? 1 : 0). Null before that. */
  hist: number[][] | null;
}

export interface OYPriv {
  /** Code of the card of the moment. */
  card: number;
}
export type OYView = PartyView<OYPub, OYPriv>;

const seatOf = (s: OYState, slot: number): Seat => (s.first + slot) % s.n;
const slots = (s: OYState): number => s.n * s.settings.turns;

/** The next slot of the rota whose seat is still here, or null. */
function nextSlot(s: OYState): number | null {
  for (let k = s.slot + 1; k < slots(s); k++) if (!s.gone[seatOf(s, k)]) return k;
  return null;
}

function turnsLeft(s: OYState): number {
  let c = 0;
  for (let k = s.slot + 1; k < slots(s); k++) if (!s.gone[seatOf(s, k)]) c++;
  return c;
}

function packHistory(s: OYState): number[][] {
  const total = s.hist.reduce((a, l) => a + l.length, 0);
  const cap = total > MAX_HISTORY ? Math.floor(MAX_HISTORY / s.n) : Infinity;
  return s.hist.map((l) => l.slice(0, cap).map((e) => e.c * 2 + (e.r === 'got' ? 1 : 0)));
}

export function publicView(s: OYState): OYPub {
  const next = s.phase === 'over' || liveSeats(s).length < 2 ? null : nextSlot(s);
  return {
    n: s.n,
    pass: s.pass,
    turn: s.turn,
    turns: s.turn + (s.phase === 'over' ? 0 : turnsLeft(s)),
    phase: s.phase,
    guesser: s.guesser,
    next: next === null ? null : seatOf(s, next),
    deck: s.settings.deck,
    timer: s.phase !== 'over' && s.clock.endsAt !== null ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    log: s.log.map((e) => ({ ...e })),
    scores: s.scores.slice(),
    gone: s.gone.slice(),
    hist: s.phase === 'over' ? packHistory(s) : null,
  };
}

/** Online the card goes to everybody but the guesser; in pass & play to the guesser, who holds the phone for the others. */
export function privateView(s: OYState, seat: Seat): OYPriv | null {
  if (s.phase !== 'play' || s.card === null || seat < 0 || seat >= s.n || s.gone[seat]) return null;
  return (seat === s.guesser) === s.pass ? { card: s.card } : null;
}

const PHASES: Phase[] = ['ready', 'count', 'play', 'recap', 'over'];
const RESULTS: Result[] = ['got', 'pass', 'time'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');

export function parseView(x: unknown): OYView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 2, 100)) return null;
  const n = p.n;
  if (typeof p.pass !== 'boolean') return null;
  if (!isInt(p.turn, 1, 400) || !isInt(p.turns, 1, 400) || !PHASES.includes(p.phase as Phase) || !isInt(p.guesser, 0, n - 1)) return null;
  if (p.next !== null && !isInt(p.next, 0, n - 1)) return null;
  if (!isStr(p.deck, 24) || !(p.deck === 'mix' || DECK_IDS.includes(p.deck))) return null;
  if (!boolArr(p.gone, n) || !isIntArray(p.scores, n, 0, 10_000)) return null;
  let timer: OYPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!Array.isArray(p.log) || p.log.length > MAX_LOG + 1) return null;
  const log: LogEntry[] = [];
  for (const e of p.log) {
    if (!isObj(e) || !isCard(e.c) || !RESULTS.includes(e.r as Result)) return null;
    log.push({ c: e.c, r: e.r as Result });
  }
  let hist: number[][] | null = null;
  if (p.hist !== null) {
    if (!Array.isArray(p.hist) || p.hist.length !== n) return null;
    hist = [];
    for (const l of p.hist) {
      if (!Array.isArray(l) || l.length > MAX_HISTORY || !l.every((v) => Number.isInteger(v) && isCard(Math.floor(v / 2)))) return null;
      hist.push(l as number[]);
    }
  }
  let priv: OYPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    if (!isObj(x.priv) || !isCard(x.priv.card)) return null;
    priv = { card: x.priv.card };
  }
  return { pub: { n, pass: p.pass, turn: p.turn, turns: p.turns, phase: p.phase as Phase, guesser: p.guesser, next: p.next as Seat | null, deck: p.deck, timer, log, scores: p.scores, gone: p.gone, hist }, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const liveSeats = (s: { n: number; gone: boolean[] }): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i]);

const readyClock = (pass: boolean, n: number, now: number): Clock => (pass ? { n, limitMs: 0, endsAt: null } : { n, limitMs: READY_MS, endsAt: now + READY_MS });

export function init(players: PlayerInfo[], settings: OYSettings, seed: number, now: number, mode: PlayMode = 'online'): OYState {
  const n = players.length;
  const st = parseSettings(settings);
  const rng = makeRng(seed);
  const first = rng.int(n);
  const pool = buildPool(st, rng);
  const pass = mode === 'pass';
  return {
    n,
    pass,
    settings: st,
    rng: rng.state(),
    slot: 0,
    first,
    turn: 1,
    phase: 'ready',
    guesser: first,
    pool,
    pos: 0,
    card: null,
    log: [],
    hist: Array.from({ length: n }, () => []),
    clock: readyClock(pass, 1, now),
    scores: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
  };
}

/** Move this turn's cards into the guesser's history (a card nobody answered in time does not count as theirs). */
function file(s: OYState): OYState {
  const done = s.log.filter((e) => e.r !== 'time');
  return { ...s, log: [], hist: s.hist.map((l, i) => (i === s.guesser ? [...l, ...done] : l)) };
}

const finish = (s: OYState): OYState => ({ ...file(s), phase: 'over', card: null, clock: { ...s.clock, endsAt: null } });

/** On to the next seat of the rota that is still here, or the end. `counted`: this turn came up, so it has its number. */
function nextTurn(s: OYState, now: number, counted = true): OYState {
  const slot = nextSlot(s);
  if (slot === null || liveSeats(s).length < 2) return finish(s);
  return { ...file(s), phase: 'ready', slot, turn: s.turn + (counted ? 1 : 0), guesser: seatOf(s, slot), card: null, clock: readyClock(s.pass, s.clock.n + 1, now) };
}

function endTurn(s: OYState, now: number): OYState {
  const limit = s.pass ? 0 : RECAP_MS;
  return { ...s, phase: 'recap', card: null, clock: { n: s.clock.n + 1, limitMs: limit, endsAt: s.pass ? null : now + limit } };
}

/** The clock ran out or the guesser stopped: the card that was showing goes on the list as well. */
const withLastCard = (s: OYState): OYState => (s.card === null ? s : { ...s, log: [...s.log, { c: s.card, r: 'time' }] });

export function apply(s: OYState, seat: Seat, a: OYAction, now: number): OYState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'start':
      if (s.phase !== 'ready' || seat !== s.guesser) return null;
      return { ...s, phase: 'count', clock: { n: s.clock.n + 1, limitMs: COUNT_MS, endsAt: now + COUNT_MS } };
    case 'hit':
    case 'skip': {
      if (s.phase !== 'play' || seat !== s.guesser || s.card === null || a.k !== s.log.length) return null;
      const got = a.t === 'hit';
      const t: OYState = { ...s, log: [...s.log, { c: s.card, r: got ? 'got' : 'pass' }], scores: got ? s.scores.map((v, i) => (i === seat ? v + 1 : v)) : s.scores };
      return t.log.length >= MAX_LOG ? endTurn(t, now) : draw(t);
    }
    case 'stop':
      if (seat !== s.guesser) return null;
      // Nothing has been shown yet during the countdown: back to the start button.
      if (s.phase === 'count') return { ...s, phase: 'ready', clock: readyClock(s.pass, s.clock.n + 1, now) };
      return s.phase === 'play' ? endTurn(withLastCard(s), now) : null;
    case 'fix': {
      const e = s.log[a.i];
      if (s.phase !== 'recap' || seat !== s.guesser || !e || (e.r === 'got') === a.ok) return null;
      return {
        ...s,
        log: s.log.map((x, i) => (i === a.i ? { c: x.c, r: a.ok ? 'got' : 'pass' } : x)),
        scores: s.scores.map((v, i) => (i === seat ? v + (a.ok ? 1 : -1) : v)),
      };
    }
    case 'next':
      return s.phase === 'recap' ? nextTurn(s, now) : null;
  }
}

export function tick(s: OYState, now: number): OYState | null {
  if (s.clock.endsAt === null || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'ready':
      return nextTurn(s, now);
    case 'count': {
      const ms = s.settings.secs * 1000;
      return { ...draw(s), phase: 'play', log: [], clock: { n: s.clock.n + 1, limitMs: ms, endsAt: now + ms } };
    }
    case 'play':
      return endTurn(withLastCard(s), now);
    case 'recap':
      return nextTurn(s, now);
    default:
      return null;
  }
}

/** A player left for good. Their turns drop out of the rota; the others keep theirs. Fewer than two players: the end. */
export function leave(s: OYState, seat: Seat, now: number): OYState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const t: OYState = { ...s, gone: s.gone.map((g, i) => g || i === seat) };
  if (s.phase === 'over') return t;
  if (liveSeats(t).length < 2) return finish(t);
  if (seat !== s.guesser) return t;
  if (s.phase === 'play') return endTurn(t, now);
  if (s.phase === 'ready' || s.phase === 'count') return nextTurn(t, now, false);
  return t;
}

export function summary(p: OYPub): ViewSummary {
  const live = liveSeats(p);
  const own = p.phase === 'ready' || p.phase === 'count' || p.phase === 'play';
  return {
    toAct: own ? [p.guesser] : p.phase === 'recap' ? live : [],
    passTo: own ? p.guesser : null,
    quiet: p.phase !== 'ready',
    status: p.phase === 'over' ? 'Game over' : `Turn ${p.turn} of ${p.turns}`,
    scores: p.scores,
    endMs: 1600,
    outcome: p.phase === 'over' ? outcome(p) : null,
  };
}

/** The most cards win; equal scores share it. Whoever left before the end cannot win. */
function outcome(p: OYPub): Outcome {
  const live = liveSeats(p);
  const top = Math.max(0, ...live.map((i) => p.scores[i]!));
  const winners = top > 0 ? live.filter((i) => p.scores[i] === top) : [];
  const text = live.length < 2 ? 'Everybody else has left.' : top > 0 ? undefined : 'Nobody got a card this time.';
  return { winners, ...(text ? { text } : {}) };
}

export const engine: GameEngine<OYState, OYAction, OYPub, OYPriv, OYSettings> = {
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
