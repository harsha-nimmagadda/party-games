/**
 * ON YOUR HEAD engine.
 *
 * One player at a time is the GUESSER. They press start, hold the phone to their forehead (screen facing the room),
 * and a card appears. Everyone else shouts clues (no saying the card!). The guesser nods the phone down (or taps)
 * when they got it: +1 point and a new card; nods up (or taps) to pass. When the clock ends, a recap lists the
 * cards (got it / passed) for everybody, then the next player takes a turn. Each player guesses `turns` times.
 *
 * The card is NOT secret: the guesser's phone is on their forehead, so everyone else's phone shows it too (they give
 * the clues). Nothing is hidden in the views (privateView is always null).
 *
 * Pure and deterministic: seeded rng in the state, `now` passed in, no DOM.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, isStr, pick } from '../util';
import { DECK_IDS, DECKS, poolDecks } from './decks';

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

// ---- timings ----------------------------------------------------------------------------------

/** "Phone to forehead" + 3-2-1. */
export const COUNT_MS = 5000;
/** Online: how long the guesser may dawdle before the turn is skipped. */
export const READY_MS = 60_000;
/** Online: the recap moves on by itself after this long. */
export const RECAP_MS = 30_000;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'ready' | 'count' | 'play' | 'recap' | 'over';

interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface LogEntry {
  /** Pool code of the card: deck index * 1000 + card index. */
  c: number;
  ok: boolean;
}

export interface OYState {
  n: number;
  pass: boolean;
  settings: OYSettings;
  rng: number;
  /** 1-based turn number. */
  turn: number;
  totalTurns: number;
  phase: Phase;
  guesser: Seat;
  /** Shuffled card codes and the next index to draw. */
  pool: number[];
  pos: number;
  /** The card showing right now (play phase only). */
  card: number | null;
  log: LogEntry[];
  clock: Clock;
  scores: number[];
  gone: boolean[];
}

const cardText = (c: number): string => DECKS[Math.floor(c / 1000)]?.cards[c % 1000] ?? '?';
const cardDeck = (c: number): string => DECKS[Math.floor(c / 1000)]?.id ?? 'mix';

function buildPool(settings: OYSettings, rng: ReturnType<typeof makeRng>): number[] {
  const codes: number[] = [];
  for (const d of poolDecks(settings.deck, settings.adult)) DECKS[d]!.cards.forEach((_, i) => codes.push(d * 1000 + i));
  return shuffle(codes, rng);
}

/** Draw the next card code, reshuffling when the pool is used up. */
function draw(s: OYState): { s: OYState; card: number } {
  if (s.pos < s.pool.length) return { s: { ...s, pos: s.pos + 1 }, card: s.pool[s.pos]! };
  const rng = makeRng(s.rng);
  const pool = buildPool(s.settings, rng);
  return { s: { ...s, rng: rng.state(), pool, pos: 1 }, card: pool[0]! };
}

// ---- actions ----------------------------------------------------------------------------------

export type OYAction = { t: 'start' } | { t: 'hit' } | { t: 'skip' } | { t: 'next' };

export function parseAction(x: unknown): OYAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  return x.t === 'start' || x.t === 'hit' || x.t === 'skip' || x.t === 'next' ? { t: x.t } : null;
}

// ---- views ------------------------------------------------------------------------------------

export interface OYPub {
  n: number;
  turn: number;
  turns: number;
  phase: Phase;
  guesser: Seat;
  secs: number;
  /** The setting's deck id ('mix' or a deck id). */
  deck: string;
  timer: { n: number; limitMs: number } | null;
  /** Current card (play phase): text and the deck it came from. */
  card: { t: string; d: string } | null;
  /** Cards of this turn so far (play) or the whole turn (recap). */
  log: { t: string; ok: boolean }[];
  scores: number[];
  gone: boolean[];
}

export type OYPriv = never;
export type OYView = PartyView<OYPub, OYPriv>;

export function publicView(s: OYState): OYPub {
  return {
    n: s.n,
    turn: s.turn,
    turns: s.totalTurns,
    phase: s.phase,
    guesser: s.guesser,
    secs: s.settings.secs,
    deck: s.settings.deck,
    timer: s.phase !== 'over' && s.clock.endsAt !== null ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    card: s.card !== null && s.phase === 'play' ? { t: cardText(s.card), d: cardDeck(s.card) } : null,
    log: s.log.map((e) => ({ t: cardText(e.c), ok: e.ok })),
    scores: s.scores.slice(),
    gone: s.gone.slice(),
  };
}

export function privateView(_s: OYState, _seat: Seat): null {
  return null;
}

const PHASES: Phase[] = ['ready', 'count', 'play', 'recap', 'over'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');

export function parseView(x: unknown): OYView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 2, 100)) return null;
  const n = p.n;
  if (!isInt(p.turn, 1, 400) || !isInt(p.turns, 1, 400) || !PHASES.includes(p.phase as Phase) || !isInt(p.guesser, 0, n - 1)) return null;
  if (!isInt(p.secs, 10, 600) || !isStr(p.deck, 24) || !(p.deck === 'mix' || DECK_IDS.includes(p.deck))) return null;
  if (!boolArr(p.gone, n) || !isIntArray(p.scores, n, 0, 10_000)) return null;
  let timer: OYPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  let card: OYPub['card'] = null;
  if (p.card !== null) {
    const c = p.card;
    if (!isObj(c) || !isStr(c.t, 80) || !isStr(c.d, 24)) return null;
    card = { t: c.t, d: c.d };
  }
  if (!Array.isArray(p.log) || p.log.length > 300) return null;
  const log: OYPub['log'] = [];
  for (const e of p.log) {
    if (!isObj(e) || !isStr(e.t, 80) || typeof e.ok !== 'boolean') return null;
    log.push({ t: e.t, ok: e.ok });
  }
  if (x.priv !== null && x.priv !== undefined) return null;
  return { pub: { n, turn: p.turn, turns: p.turns, phase: p.phase as Phase, guesser: p.guesser, secs: p.secs, deck: p.deck, timer, card, log, scores: p.scores, gone: p.gone }, priv: null };
}

// ---- rules ------------------------------------------------------------------------------------

const liveSeats = (s: OYState): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i]);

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
    turn: 1,
    totalTurns: n * st.turns,
    phase: 'ready',
    guesser: first,
    pool,
    pos: 0,
    card: null,
    log: [],
    clock: { n: 1, limitMs: pass ? 0 : READY_MS, endsAt: pass ? null : now + READY_MS },
    scores: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
  };
}

/** Next turn (or the end): the next live seat after the current guesser. */
function nextTurn(s: OYState, now: number): OYState {
  const live = liveSeats(s);
  if (s.turn >= s.totalTurns || live.length < 2) return { ...s, phase: 'over', card: null, clock: { ...s.clock, endsAt: null } };
  let g = s.guesser;
  for (let i = 0; i < s.n; i++) {
    g = (g + 1) % s.n;
    if (!s.gone[g]) break;
  }
  const limit = s.pass ? 0 : READY_MS;
  return { ...s, phase: 'ready', turn: s.turn + 1, guesser: g, card: null, log: [], clock: { n: s.clock.n + 1, limitMs: limit, endsAt: s.pass ? null : now + limit } };
}

function endTurn(s: OYState, now: number): OYState {
  const limit = s.pass ? 0 : RECAP_MS;
  return { ...s, phase: 'recap', card: null, clock: { n: s.clock.n + 1, limitMs: limit, endsAt: s.pass ? null : now + limit } };
}

export function apply(s: OYState, seat: Seat, a: OYAction, now: number): OYState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'start':
      if (s.phase !== 'ready' || seat !== s.guesser) return null;
      return { ...s, phase: 'count', clock: { n: s.clock.n + 1, limitMs: COUNT_MS, endsAt: now + COUNT_MS } };
    case 'hit':
    case 'skip': {
      if (s.phase !== 'play' || seat !== s.guesser || s.card === null) return null;
      const ok = a.t === 'hit';
      const d = draw({ ...s, log: [...s.log, { c: s.card, ok }], scores: ok ? s.scores.map((v, i) => (i === seat ? v + 1 : v)) : s.scores });
      return { ...d.s, card: d.card };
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
      const d = draw(s);
      return { ...d.s, phase: 'play', card: d.card, log: [], clock: { n: s.clock.n + 1, limitMs: ms, endsAt: now + ms } };
    }
    case 'play':
      return endTurn(s, now);
    case 'recap':
      return nextTurn(s, now);
    default:
      return null;
  }
}

/** A player left for good: their pending turn is skipped; fewer than two players ends the match. */
export function leave(s: OYState, seat: Seat, now: number): OYState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const t: OYState = { ...s, gone: s.gone.map((g, i) => g || i === seat) };
  if (s.phase === 'over') return t;
  if (liveSeats(t).length < 2) return { ...t, phase: 'over', card: null, clock: { ...t.clock, endsAt: null } };
  if (seat !== s.guesser) return t;
  if (s.phase === 'play') return endTurn(t, now);
  if (s.phase === 'ready' || s.phase === 'count') return nextTurn(t, now);
  return t;
}

export function summary(p: OYPub): ViewSummary {
  const live = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  let passTo: Seat | null = null;
  const status = p.phase === 'over' ? 'Game over' : `Turn ${p.turn} of ${p.turns}`;
  switch (p.phase) {
    case 'ready':
    case 'play':
      toAct = [p.guesser];
      passTo = p.guesser;
      break;
    case 'count':
      passTo = p.guesser;
      break;
    case 'recap':
      toAct = live;
      break;
    case 'over':
      break;
  }
  return { toAct, passTo, status, scores: p.scores, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: OYPub): Outcome {
  const top = Math.max(...p.scores);
  const winners = top > 0 ? p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0) : [];
  return { winners, text: top > 0 ? `Top score: ${top} card${top === 1 ? '' : 's'}` : 'Nobody got a card!' };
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
