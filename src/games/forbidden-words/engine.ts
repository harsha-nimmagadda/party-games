/**
 * FORBIDDEN WORDS engine.
 *
 * Two teams (auto-balanced, seeded shuffle) take turns. In a turn one player of the team (the DESCRIBER, rotating)
 * sees a card: a target word and five forbidden words. They get their teammates to say the target word without
 * using the target, any forbidden word, or gestures. The OPPOSING team also sees the card and watches for slips:
 * any of them can BUZZ (-1 for the describing team, next card). The describer's own teammates must not see the card.
 *  - Got it: +1 and next card.   Skip: depends on settings (free / -1 / 3 per turn) and next card.
 *  - Time up: the turn ends; the unfinished card scores nothing. A review screen lists the cards and results.
 * Win: first team to the target score after a full round (equal turns; a tie plays another round), or the leader
 * after a fixed number of rounds (a round = each team has had one turn).
 *
 * Privacy: the current card is NEVER in the public view (outside pass & play, where one phone is shared).
 * Only the describer's and the opposing team's private views carry `{ c: card id, k: card number }`.
 * Pure and deterministic: seeded rng in the state, `now` is passed in.
 */
import { teamName } from '../../party/colors';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, isInt, isObj, pick } from '../util';
import { ADULT_COUNT, CARDS, FAMILY_COUNT } from './cards';

// ---- settings ---------------------------------------------------------------------------------

export type Goal = 'p15' | 'p25' | 'p35' | 'r3' | 'r5' | 'r8';
export const GOALS: readonly Goal[] = ['p15', 'p25', 'p35', 'r3', 'r5', 'r8'];
export type SkipMode = 'free' | 'penalty' | 'limited';

export interface FWSettings {
  /** Turn length in seconds. */
  secs: 45 | 60 | 90;
  goal: Goal;
  skips: SkipMode;
  adult: boolean;
}

export const DEFAULT_SETTINGS: FWSettings = { secs: 60, goal: 'p25', skips: 'limited', adult: false };

export function parseSettings(x: unknown): FWSettings {
  const o = isObj(x) ? x : {};
  return {
    secs: pick(o.secs, [45, 60, 90] as const, DEFAULT_SETTINGS.secs),
    goal: pick(o.goal, GOALS, DEFAULT_SETTINGS.goal),
    skips: pick(o.skips, ['free', 'penalty', 'limited'] as const, DEFAULT_SETTINGS.skips),
    adult: bool(o.adult, false),
  };
}

export const goalTarget = (g: Goal): number | null => (g[0] === 'p' ? Number(g.slice(1)) : null);
export const goalRounds = (g: Goal): number | null => (g[0] === 'r' ? Number(g.slice(1)) : null);
export const LIMITED_SKIPS = 3;
export const READY_MS = 30_000;
export const REVIEW_MS = 25_000;
export const MAX_ROUNDS = 20;
const LOG_CAP = 60;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'ready' | 'turn' | 'review' | 'over';
/** Card result codes in the turn log: 0 got it, 1 skipped, 2 buzzed, 3 time ran out. */
export type Res = 0 | 1 | 2 | 3;
export type LogEntry = [card: number, res: Res];

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface FWState {
  n: number;
  pass: boolean;
  settings: FWSettings;
  rng: number;
  /** Team (0 or 1) per seat. */
  team: number[];
  gone: boolean[];
  scores: [number, number];
  /** Turns completed so far; the team on turn is `turn % 2`. */
  turn: number;
  /** Per team: how many turns it has started (picks the describer round-robin among live members). */
  rot: [number, number];
  phase: Phase;
  describer: Seat;
  deck: number[];
  di: number;
  /** Card number within the turn (increments when a card is resolved; guards stale / double taps). */
  k: number;
  got: number;
  skipped: number;
  buzzed: number;
  skipsLeft: number;
  /** Score change of the turn for the team on turn. */
  delta: number;
  log: LogEntry[];
  clock: Clock;
  clockN: number;
  buzzN: number;
  buzzBy: number;
  /** -1 none/tie yet, 0/1 winning team, 2 = draw. Set when phase = over. */
  winner: number;
}

// ---- actions ----------------------------------------------------------------------------------

export type FWAction = { t: 'start' } | { t: 'got'; k: number } | { t: 'skip'; k: number } | { t: 'buzz'; k: number } | { t: 'next' };

export function parseAction(x: unknown): FWAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'start':
    case 'next':
      return { t: x.t };
    case 'got':
    case 'skip':
    case 'buzz':
      return isInt(x.k, 0, 9999) ? { t: x.t, k: x.k } : null;
    default:
      return null;
  }
}

// ---- helpers ----------------------------------------------------------------------------------

const teamOnTurn = (s: FWState): number => s.turn % 2;
const liveMembers = (s: FWState, team: number): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => s.team[i] === team && !s.gone[i]);
const card = (s: FWState): number => s.deck[s.di]!;
const isOpponent = (s: FWState, seat: Seat): boolean => !s.gone[seat] && s.team[seat] !== teamOnTurn(s);

function makeDeck(adult: boolean, rng: ReturnType<typeof makeRng>): number[] {
  const ids = Array.from({ length: FAMILY_COUNT + (adult ? ADULT_COUNT : 0) }, (_, i) => i);
  return shuffle(ids, rng);
}

function startClock(s: FWState, ms: number, now: number): Clock {
  return { n: s.clockN + 1, limitMs: ms, endsAt: now + ms };
}

// ---- engine -----------------------------------------------------------------------------------

export function init(players: PlayerInfo[], settings: FWSettings, seed: number, now: number, mode: PlayMode = 'online'): FWState {
  const rng = makeRng(seed);
  const n = players.length;
  const order = shuffle(Array.from({ length: n }, (_, i) => i), rng);
  const first = rng.int(2);
  const team = Array<number>(n).fill(0);
  order.forEach((seat, i) => (team[seat] = (i + first) % 2));
  const deck = makeDeck(settings.adult, rng);
  const s: FWState = {
    n,
    pass: mode === 'pass',
    settings,
    rng: rng.state(),
    team,
    gone: Array<boolean>(n).fill(false),
    scores: [0, 0],
    turn: 0,
    rot: [0, 0],
    phase: 'ready',
    describer: 0,
    deck,
    di: 0,
    k: 0,
    got: 0,
    skipped: 0,
    buzzed: 0,
    skipsLeft: 0,
    delta: 0,
    log: [],
    clock: { n: 0, limitMs: 0, endsAt: null },
    clockN: 0,
    buzzN: 0,
    buzzBy: -1,
    winner: -1,
  };
  return beginTurn(s, now);
}

/** Set up the READY phase of turn `s.turn`. Ends the match if a team has nobody left. */
function beginTurn(s: FWState, now: number): FWState {
  const a = liveMembers(s, 0).length;
  const b = liveMembers(s, 1).length;
  if (a === 0 || b === 0) return finish(s, a === 0 && b === 0 ? 2 : a === 0 ? 1 : 0);
  const team = teamOnTurn(s);
  const m = liveMembers(s, team);
  const describer = m[s.rot[team] % m.length]!;
  const rot: [number, number] = [s.rot[0], s.rot[1]];
  rot[team]++;
  const limit = s.pass ? 0 : READY_MS;
  const clock: Clock = s.pass ? { n: s.clockN + 1, limitMs: 0, endsAt: null } : startClock(s, limit, now);
  return {
    ...s,
    rot,
    phase: 'ready',
    describer,
    k: 0,
    got: 0,
    skipped: 0,
    buzzed: 0,
    skipsLeft: s.settings.skips === 'limited' ? LIMITED_SKIPS : 0,
    delta: 0,
    log: [],
    clock,
    clockN: clock.n,
  };
}

function startTurn(s: FWState, now: number): FWState {
  const clock = startClock(s, s.settings.secs * 1000, now);
  return { ...s, phase: 'turn', clock, clockN: clock.n };
}

function finish(s: FWState, winner: number): FWState {
  return { ...s, phase: 'over', winner, clock: { n: s.clockN + 1, limitMs: 0, endsAt: null }, clockN: s.clockN + 1 };
}

function pushLog(log: LogEntry[], e: LogEntry): LogEntry[] {
  const out = [...log, e];
  return out.length > LOG_CAP ? out.slice(out.length - LOG_CAP) : out;
}

/** Resolve the current card with result `r`, move to the next card. */
function resolve(s: FWState, r: Res, dScore: number, extra: Partial<FWState> = {}): FWState {
  const team = teamOnTurn(s);
  const scores: [number, number] = [s.scores[0], s.scores[1]];
  scores[team] += dScore;
  let t: FWState = { ...s, ...extra, scores, delta: s.delta + dScore, log: pushLog(s.log, [card(s), r]), k: s.k + 1 };
  if (t.di + 1 >= t.deck.length) {
    const rng = makeRng(t.rng);
    t = { ...t, deck: makeDeck(t.settings.adult, rng), di: 0, rng: rng.state() };
  } else t = { ...t, di: t.di + 1 };
  return t;
}

function endTurn(s: FWState, now: number): FWState {
  const t: FWState = { ...s, log: pushLog(s.log, [card(s), 3]), phase: 'review' };
  const clock: Clock = s.pass ? { n: s.clockN + 1, limitMs: 0, endsAt: null } : startClock(s, REVIEW_MS, now);
  return { ...t, clock, clockN: clock.n, k: s.k + 1 };
}

function leader(s: FWState): number {
  return s.scores[0] === s.scores[1] ? -1 : s.scores[0] > s.scores[1] ? 0 : 1;
}

/** After the review: next turn, or the end of the match once a round is complete. */
function advance(s: FWState, now: number): FWState {
  const t: FWState = { ...s, turn: s.turn + 1 };
  if (t.turn % 2 === 0) {
    const rounds = t.turn / 2;
    const target = goalTarget(t.settings.goal);
    const fixed = goalRounds(t.settings.goal);
    const lead = leader(t);
    if (target !== null) {
      if (Math.max(t.scores[0], t.scores[1]) >= target && lead >= 0) return finish(t, lead);
      if (rounds >= MAX_ROUNDS) return finish(t, lead >= 0 ? lead : 2);
    } else if (fixed !== null) {
      if (rounds >= fixed && lead >= 0) return finish(t, lead);
      if (rounds >= fixed + 3) return finish(t, lead >= 0 ? lead : 2);
    }
  }
  return beginTurn(t, now);
}

export function apply(s: FWState, seat: Seat, a: FWAction, now: number): FWState | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  switch (s.phase) {
    case 'ready':
      return a.t === 'start' && seat === s.describer ? startTurn(s, now) : null;
    case 'turn': {
      if (a.t === 'got' || a.t === 'skip') {
        if (seat !== s.describer || a.k !== s.k) return null;
        if (a.t === 'got') return resolve(s, 0, 1, { got: s.got + 1 });
        if (s.settings.skips === 'limited' && s.skipsLeft <= 0) return null;
        const pen = s.settings.skips === 'penalty' ? -1 : 0;
        return resolve(s, 1, pen, { skipped: s.skipped + 1, skipsLeft: s.settings.skips === 'limited' ? s.skipsLeft - 1 : 0 });
      }
      if (a.t === 'buzz') {
        if (!isOpponent(s, seat) || a.k !== s.k) return null;
        return resolve(s, 2, -1, { buzzed: s.buzzed + 1, buzzN: s.buzzN + 1, buzzBy: seat });
      }
      return null;
    }
    case 'review':
      return a.t === 'next' ? advance(s, now) : null;
    default:
      return null;
  }
}

export function tick(s: FWState, now: number): FWState | null {
  const end = s.clock.endsAt;
  if (end === null || now < end) return null;
  if (s.phase === 'ready') return startTurn(s, now);
  if (s.phase === 'turn') return endTurn(s, now);
  if (s.phase === 'review') return advance(s, now);
  return null;
}

export function leave(s: FWState, seat: Seat, now: number): FWState | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: FWState = { ...s, gone };
  if (t.phase === 'over') return t;
  const a = liveMembers(t, 0).length;
  const b = liveMembers(t, 1).length;
  if (a === 0 || b === 0) return finish(t, a === 0 && b === 0 ? 2 : a === 0 ? 1 : 0);
  if (seat === t.describer) {
    if (t.phase === 'turn') return endTurn(t, now);
    if (t.phase === 'ready') return advance({ ...t, phase: 'review' }, now);
  }
  return t;
}

// ---- views ------------------------------------------------------------------------------------

export interface FWPub {
  n: number;
  teams: number[];
  gone: boolean[];
  scores: [number, number];
  phase: Phase;
  /** Index of the current turn (0-based). */
  turn: number;
  round: number;
  /** Fixed number of rounds, or null in score mode. */
  rounds: number | null;
  target: number | null;
  team: number;
  describer: Seat;
  secs: number;
  skipMode: SkipMode;
  /** Skips left this turn (limited mode), else null. */
  skipsLeft: number | null;
  timer: { n: number; limitMs: number } | null;
  /** Card number in the turn (stale-tap guard). */
  k: number;
  got: number;
  skipped: number;
  buzzed: number;
  delta: number;
  /** Last buzz: counter (monotonic) and who pressed. */
  buzz: { n: number; by: number };
  /** Cards of the finished turn with results (review / over only). */
  log: LogEntry[] | null;
  /** Pass & play only: the current card, because the phone is shared. */
  pc: { c: number; k: number } | null;
  /** over: 0 / 1 winning team, 2 draw. */
  winner: number | null;
}

/** Private view: the describer and the opposing team see the current card (id + card number). */
export interface FWPriv {
  c: number;
  k: number;
}

export type FWView = PartyView<FWPub, FWPriv>;

export function publicView(s: FWState): FWPub {
  const showLog = s.phase === 'review' || s.phase === 'over';
  const timerOn = s.clock.limitMs > 0 && s.phase !== 'over';
  return {
    n: s.n,
    teams: s.team.slice(),
    gone: s.gone.slice(),
    scores: [s.scores[0], s.scores[1]],
    phase: s.phase,
    turn: s.turn,
    round: Math.floor(s.turn / 2) + 1,
    rounds: goalRounds(s.settings.goal),
    target: goalTarget(s.settings.goal),
    team: teamOnTurn(s),
    describer: s.describer,
    secs: s.settings.secs,
    skipMode: s.settings.skips,
    skipsLeft: s.settings.skips === 'limited' ? s.skipsLeft : null,
    timer: timerOn ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    k: s.k,
    got: s.got,
    skipped: s.skipped,
    buzzed: s.buzzed,
    delta: s.delta,
    buzz: { n: s.buzzN, by: s.buzzBy },
    log: showLog ? s.log.map((e) => [e[0], e[1]] as LogEntry) : null,
    pc: s.pass && s.phase === 'turn' ? { c: card(s), k: s.k } : null,
    winner: s.phase === 'over' ? s.winner : null,
  };
}

export function privateView(s: FWState, seat: Seat): FWPriv | null {
  if (s.phase !== 'turn' || !isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  if (seat === s.describer || isOpponent(s, seat)) return { c: card(s), k: s.k };
  return null;
}

const PHASES: Phase[] = ['ready', 'turn', 'review', 'over'];

export function parseView(x: unknown): FWView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 2, 100)) return null;
  const n = p.n;
  if (!Array.isArray(p.teams) || p.teams.length !== n || !p.teams.every((v) => v === 0 || v === 1)) return null;
  if (!Array.isArray(p.gone) || p.gone.length !== n || !p.gone.every((v) => typeof v === 'boolean')) return null;
  if (!Array.isArray(p.scores) || p.scores.length !== 2 || !p.scores.every((v) => isInt(v, -5000, 5000))) return null;
  if (!PHASES.includes(p.phase as Phase) || !isInt(p.turn, 0, 1000) || !isInt(p.round, 1, 1000)) return null;
  if (!(p.rounds === null || isInt(p.rounds, 1, 100)) || !(p.target === null || isInt(p.target, 1, 1000))) return null;
  if (!(p.team === 0 || p.team === 1) || !isInt(p.describer, 0, n - 1) || !isInt(p.secs, 10, 600)) return null;
  if (!['free', 'penalty', 'limited'].includes(p.skipMode as string)) return null;
  if (!(p.skipsLeft === null || isInt(p.skipsLeft, 0, 99))) return null;
  let timer: FWPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!isInt(p.k, 0, 9999) || !isInt(p.got, 0, 9999) || !isInt(p.skipped, 0, 9999) || !isInt(p.buzzed, 0, 9999) || !isInt(p.delta, -9999, 9999)) return null;
  if (!isObj(p.buzz) || !isInt(p.buzz.n, 0, 1e6) || !isInt(p.buzz.by, -1, n - 1)) return null;
  let log: LogEntry[] | null = null;
  if (p.log !== null) {
    if (!Array.isArray(p.log) || p.log.length > LOG_CAP) return null;
    log = [];
    for (const e of p.log) {
      if (!Array.isArray(e) || e.length !== 2 || !isInt(e[0], 0, CARDS.length - 1) || !isInt(e[1], 0, 3)) return null;
      log.push([e[0], e[1] as Res]);
    }
  }
  let pc: FWPub['pc'] = null;
  if (p.pc !== null) {
    if (!isObj(p.pc) || !isInt(p.pc.c, 0, CARDS.length - 1) || !isInt(p.pc.k, 0, 9999)) return null;
    pc = { c: p.pc.c, k: p.pc.k };
  }
  if (!(p.winner === null || isInt(p.winner, 0, 2))) return null;
  const pub: FWPub = {
    n,
    teams: p.teams as number[],
    gone: p.gone as boolean[],
    scores: [p.scores[0] as number, p.scores[1] as number],
    phase: p.phase as Phase,
    turn: p.turn,
    round: p.round,
    rounds: p.rounds as number | null,
    target: p.target as number | null,
    team: p.team,
    describer: p.describer,
    secs: p.secs,
    skipMode: p.skipMode as SkipMode,
    skipsLeft: p.skipsLeft as number | null,
    timer,
    k: p.k,
    got: p.got,
    skipped: p.skipped,
    buzzed: p.buzzed,
    delta: p.delta,
    buzz: { n: p.buzz.n, by: p.buzz.by },
    log,
    pc,
    winner: p.winner as number | null,
  };
  let priv: FWPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || !isInt(q.c, 0, CARDS.length - 1) || !isInt(q.k, 0, 9999)) return null;
    priv = { c: q.c, k: q.k };
  }
  return { pub, priv };
}

export function summary(p: FWPub): ViewSummary {
  const live = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  switch (p.phase) {
    case 'ready':
      toAct = [p.describer];
      break;
    case 'turn':
      toAct = live.filter((i) => i === p.describer || p.teams[i] !== p.team);
      break;
    case 'review':
      toAct = live;
      break;
  }
  const tn = teamName(p.team);
  const roundText = p.rounds ? `Round ${p.round} of ${p.rounds}` : `Round ${p.round}`;
  const status = p.phase === 'over' ? 'Game over' : `${roundText} · ${tn} team ${p.phase === 'review' ? 'finished' : 'on turn'}`;
  const outcome =
    p.phase === 'over' && p.winner !== null
      ? {
          winners: p.winner === 2 ? [] : Array.from({ length: p.n }, (_, i) => i).filter((i) => p.teams[i] === p.winner),
          text: p.winner === 2 ? `A tie, ${p.scores[0]} to ${p.scores[1]}` : `${teamName(p.winner)} team wins, ${Math.max(p.scores[0], p.scores[1])} to ${Math.min(p.scores[0], p.scores[1])}`,
        }
      : null;
  return { toAct, scores: p.teams.map((t) => p.scores[t]!), teams: p.teams.slice(), status, outcome, passTo: null };
}

export const engine: GameEngine<FWState, FWAction, FWPub, FWPriv, FWSettings> = {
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
