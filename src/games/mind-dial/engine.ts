/**
 * MIND DIAL engine.
 *
 * Each round one player is the READER. They see a spectrum card (two opposite ends, public) and a secret target
 * 0..100 on it, and give a short clue (<= 40 chars) that places something on the spectrum. Everybody else slides a
 * dial where they think the target is and locks it in. Then the target is revealed.
 * Points per guess by distance: <= 4 -> 4 (bullseye), <= 9 -> 3, <= 14 -> 2, else 0.
 *  - Free-for-all: guessers score their own points, the reader gets the rounded average of the guessers' points.
 *  - Teams (2 teams, 4+ players, online only): only the reader's team guesses; the team dial is the average of its
 *    needles and the team scores for it. The other team then sees the team dial and may bet "target is further left /
 *    right" for +1 (majority of bets right, and not a bullseye).
 *  - Pass & play: CO-OP. The reader sees the target privately; then the phone is shared and the guessers move ONE dial
 *    together. The whole table has one score, and the match ends with a rating instead of a winner.
 * A clue must not contain numbers (clue.ts). Positions travel privately ({t:'pos'} drafts): the public view only says who
 * has locked in, and a draft counts when the time runs out. A dial that was never touched is no guess (-1).
 * Pure and deterministic.
 */
import { pickDistinct } from '../../content/pick';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, cleanText, isInt, isIntArray, isObj, pick } from '../util';
import { clueProblem } from './clue';
import { FAMILY_COUNT, SPECTRA } from './spectra';

/** The two teams (index = team). */
export const TEAMS = [
  { name: 'Team AM', color: '#f0a63a' },
  { name: 'Team FM', color: '#6cc9ba' },
];

// ---- settings ---------------------------------------------------------------------------------

export interface MDSettings {
  mode: 'ffa' | 'teams';
  /** How many times each player is the Reader. */
  turns: 1 | 2;
  guessSec: 45 | 60;
  /** Teams: the other team may bet left / right. */
  bets: boolean;
  adult: boolean;
}

export const DEFAULT_SETTINGS: MDSettings = { mode: 'ffa', turns: 1, guessSec: 60, bets: true, adult: false };

export function parseSettings(x: unknown): MDSettings {
  const o = isObj(x) ? x : {};
  return {
    mode: pick(o.mode, ['ffa', 'teams'] as const, 'ffa'),
    turns: pick(o.turns, [1, 2] as const, 1),
    guessSec: pick(o.guessSec, [45, 60] as const, 60),
    bets: bool(o.bets, true),
    adult: bool(o.adult, false),
  };
}

// ---- timings / constants ----------------------------------------------------------------------

export const CLUE_MS = 60_000;
export const BET_MS = 20_000;
export const REVEAL_MS = 25_000;
export const MAX_ROUNDS = 24;
export const CLUE_MAX = 40;

/** Points for a needle `d` away from the target. */
export const pointsFor = (d: number): number => (d <= 4 ? 4 : d <= 9 ? 3 : d <= 14 ? 2 : 0);

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'clue' | 'guess' | 'bet' | 'reveal' | 'over';

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface MDResult {
  target: number;
  /** Needle per seat (-1 = none). In teams mode only the reader's team has needles. */
  needles: number[];
  /** Points per seat for its own needle (display). */
  pts: number[];
  /** Points gained this round per seat (the reader's average, team scores...). */
  delta: number[];
  /** Teams: the team dial (average needle) and its points. Pass & play: the shared dial. Else null. */
  teamAt: number | null;
  teamPts: number | null;
  /** Teams: bet per seat (0 none, 1 left, 2 right) or null when bets were off. */
  bets: number[] | null;
  /** Teams: did the bettors win a point? */
  betWon: boolean | null;
}

/** One finished round, for the results. */
export interface MDLog {
  reader: Seat;
  spec: number;
  clue: string;
  target: number;
  /** Average needle, -1 = nobody placed one. */
  at: number;
  /** Average points of the guessers, in tenths. */
  pts: number;
  /** Average miss of the placed needles, in tenths (-1 = none). */
  miss: number;
}

export interface MDState {
  n: number;
  mode: PlayMode;
  settings: MDSettings;
  teams: boolean;
  /** Team per seat (0/1) in teams mode, else all 0. */
  teamOf: number[];
  rng: number;
  order: Seat[];
  idx: number;
  phase: Phase;
  reader: Seat;
  spec: number;
  target: number;
  clue: string | null;
  /** Needle per seat, -1 = untouched. Secret until the reveal. */
  pos: number[];
  locked: boolean[];
  /** Teams bet per seat (0 none, 1 left, 2 right). Secret until the reveal. */
  bets: number[];
  /** Team dial once the guess phase is over (teams). */
  teamAt: number | null;
  clock: Clock;
  used: number[];
  skipped: Seat | null;
  result: MDResult | null;
  scores: number[];
  teamScores: number[];
  /** Pass & play: the table's shared score. */
  coop: number;
  log: MDLog[];
  /** Per seat: sum of misses and number of placed needles. */
  missSum: number[];
  missN: number[];
  gone: boolean[];
}

// ---- actions ----------------------------------------------------------------------------------

export type MDAction = { t: 'clue'; text: string } | { t: 'pos'; v: number } | { t: 'lock'; v?: number } | { t: 'bet'; side: 1 | 2 } | { t: 'next' };

export function parseAction(x: unknown): MDAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'clue': {
      const text = cleanText(x.text, CLUE_MAX);
      return text ? { t: 'clue', text } : null;
    }
    case 'pos':
      return isInt(x.v, 0, 100) ? { t: 'pos', v: x.v } : null;
    case 'lock':
      if (x.v === undefined) return { t: 'lock' };
      return isInt(x.v, 0, 100) ? { t: 'lock', v: x.v } : null;
    case 'bet':
      return x.side === 1 || x.side === 2 ? { t: 'bet', side: x.side } : null;
    case 'next':
      return { t: 'next' };
    default:
      return null;
  }
}

// ---- init -------------------------------------------------------------------------------------

function buildOrder(n: number, teams: boolean, turns: number, teamOf: number[], rng: ReturnType<typeof makeRng>): Seat[] {
  const seats = Array.from({ length: n }, (_, i) => i);
  let total = Math.min(n * turns, MAX_ROUNDS);
  if (!teams) {
    const out: Seat[] = [];
    for (let t = 0; t < turns; t++) out.push(...shuffle(seats, rng));
    return out.slice(0, total);
  }
  if (total % 2) total = total + 1 <= MAX_ROUNDS ? total + 1 : total - 1;
  const lists = [0, 1].map((tm) => shuffle(seats.filter((i) => teamOf[i] === tm), rng));
  const out: Seat[] = [];
  for (let i = 0; out.length < total; i++) out.push(lists[i % 2]![Math.floor(i / 2) % lists[i % 2]!.length]!);
  return out;
}

export function init(players: PlayerInfo[], settingsIn: MDSettings, seed: number, now: number, mode: PlayMode = 'online'): MDState {
  const settings = parseSettings(settingsIn);
  const n = players.length;
  const teams = settings.mode === 'teams' && n >= 4 && mode !== 'pass' && mode !== 'big';
  const rng = makeRng(seed);
  // Alternate teams by shuffled seats so teams are not just odd/even seats.
  const teamOf = Array<number>(n).fill(0);
  if (teams) shuffle(Array.from({ length: n }, (_, i) => i), rng).forEach((seat, i) => (teamOf[seat] = i % 2));
  const order = buildOrder(n, teams, settings.turns, teamOf, rng);
  const s: MDState = {
    n,
    mode,
    settings,
    teams,
    teamOf,
    rng: rng.state(),
    order,
    idx: -1,
    phase: 'clue',
    reader: order[0] ?? 0,
    spec: 0,
    target: 50,
    clue: null,
    pos: Array(n).fill(-1),
    locked: Array(n).fill(false),
    bets: Array(n).fill(0),
    teamAt: null,
    clock: { n: 0, limitMs: 0, endsAt: null },
    used: [],
    skipped: null,
    result: null,
    scores: Array(n).fill(0),
    teamScores: [0, 0],
    coop: 0,
    log: [],
    missSum: Array(n).fill(0),
    missN: Array(n).fill(0),
    gone: Array(n).fill(false),
  };
  return startRound(s, now)!;
}

const timed = (s: MDState) => s.mode !== 'pass';

function setClock(c: Clock, limitMs: number, now: number, on: boolean): Clock {
  return on ? { n: c.n + 1, limitMs, endsAt: now + limitMs } : { n: c.n + 1, limitMs: 0, endsAt: null };
}

/** The readers who can still read: alive and (teams) with a live teammate. */
function canRead(s: MDState, seat: Seat): boolean {
  if (s.gone[seat]) return false;
  if (!s.teams) return s.gone.some((g, i) => !g && i !== seat);
  return guessersOf(s, seat).length > 0;
}

function guessersOf(s: Pick<MDState, 'n' | 'gone' | 'teams' | 'teamOf'>, reader: Seat): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < s.n; i++) if (i !== reader && !s.gone[i] && (!s.teams || s.teamOf[i] === s.teamOf[reader])) out.push(i);
  return out;
}

/** Start the next round (advancing `idx` by `step` and past unusable readers) or end the match. */
function startRound(s: MDState, now: number, step = 1): MDState | null {
  let idx = s.idx + step;
  while (idx < s.order.length && !canRead(s, s.order[idx]!)) idx++;
  if (idx >= s.order.length) return finish(s);
  const rng = makeRng(s.rng);
  const adult = s.settings.adult;
  const pool = Array.from({ length: adult ? SPECTRA.length : FAMILY_COUNT }, (_, i) => i);
  const spec = pickDistinct(rng, pool, 1, s.used)[0] ?? rng.int(pool.length);
  const target = 6 + rng.int(89); // 6..94: never glued to an edge
  return {
    ...s,
    idx,
    phase: 'clue',
    reader: s.order[idx]!,
    spec,
    target,
    clue: null,
    pos: Array(s.n).fill(-1),
    locked: Array(s.n).fill(false),
    bets: Array(s.n).fill(0),
    teamAt: null,
    result: null,
    used: [...s.used, spec],
    rng: rng.state(),
    clock: setClock(s.clock, CLUE_MS, now, timed(s)),
  };
}

function finish(s: MDState): MDState {
  return { ...s, phase: 'over', clock: { ...s.clock, endsAt: null } };
}

// ---- apply ------------------------------------------------------------------------------------

function avg(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function apply(s: MDState, seat: Seat, a: MDAction, now: number): MDState | null {
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'clue': {
      if (s.phase !== 'clue' || seat !== s.reader) return null;
      const text = cleanText(a.text, CLUE_MAX);
      if (!text || clueProblem(text)) return null;
      return { ...s, phase: 'guess', clue: text, skipped: null, clock: setClock(s.clock, s.settings.guessSec * 1000, now, timed(s)) };
    }
    case 'pos': {
      if (s.phase !== 'guess' || !guessersOf(s, s.reader).includes(seat) || s.locked[seat]) return null;
      if (s.mode === 'pass') return { ...s, pos: s.pos.map((p, i) => (guessersOf(s, s.reader).includes(i) ? a.v : p)) };
      const pos = s.pos.slice();
      pos[seat] = a.v;
      return { ...s, pos };
    }
    case 'lock': {
      if (s.phase !== 'guess' || !guessersOf(s, s.reader).includes(seat) || s.locked[seat]) return null;
      const gs = guessersOf(s, s.reader);
      const v = a.v ?? s.pos[seat]!;
      if (v < 0) return null; // lock needs a position (the UI always sends one)
      let t: MDState;
      if (s.mode === 'pass') {
        // Group consensus: one shared dial.
        const pos = s.pos.slice();
        const locked = s.locked.slice();
        for (const i of gs) {
          pos[i] = v;
          locked[i] = true;
        }
        t = { ...s, pos, locked };
      } else {
        const pos = s.pos.slice();
        const locked = s.locked.slice();
        pos[seat] = v;
        locked[seat] = true;
        t = { ...s, pos, locked };
      }
      return gs.every((i) => t.locked[i]) ? endGuess(t, now) : t;
    }
    case 'bet': {
      if (s.phase !== 'bet' || s.teamOf[seat] === s.teamOf[s.reader]) return null;
      const bets = s.bets.slice();
      bets[seat] = a.side;
      const t = { ...s, bets };
      return bettors(t).every((i) => bets[i] !== 0) ? reveal(t, now) : t;
    }
    case 'next':
      if (s.phase !== 'reveal') return null;
      return startRound(s, now);
  }
}

function bettors(s: MDState): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < s.n; i++) if (!s.gone[i] && s.teamOf[i] !== s.teamOf[s.reader]) out.push(i);
  return out;
}

/** Guessing is over: teams go on to the bet phase (if there is anyone to bet), otherwise reveal. */
function endGuess(s: MDState, now: number): MDState {
  if (s.teams) {
    const placed = guessersOf(s, s.reader).filter((i) => s.pos[i]! >= 0);
    const teamAt = placed.length ? Math.round(avg(placed.map((i) => s.pos[i]!))) : null;
    const t = { ...s, teamAt };
    if (s.settings.bets && teamAt !== null && bettors(t).length > 0) return { ...t, phase: 'bet', clock: setClock(s.clock, BET_MS, now, true) };
    return reveal(t, now);
  }
  return reveal(s, now);
}

function reveal(s: MDState, now: number): MDState {
  const gs = guessersOf(s, s.reader);
  const needles = Array<number>(s.n).fill(-1);
  const pts = Array<number>(s.n).fill(0);
  const delta = Array<number>(s.n).fill(0);
  for (const i of gs) {
    needles[i] = s.pos[i]!;
    pts[i] = s.pos[i]! >= 0 ? pointsFor(Math.abs(s.pos[i]! - s.target)) : 0;
  }
  const scores = s.scores.slice();
  const teamScores = s.teamScores.slice();
  let teamPts: number | null = null;
  let bets: number[] | null = null;
  let betWon: boolean | null = null;
  let teamAt = s.teams ? s.teamAt : null;
  let coop = s.coop;
  if (s.mode === 'pass') {
    // One shared dial, one shared score: no points for single players.
    teamAt = gs.length && needles[gs[0]!]! >= 0 ? needles[gs[0]!]! : null;
    teamPts = teamAt === null ? 0 : pointsFor(Math.abs(teamAt - s.target));
    coop += teamPts;
  } else if (!s.teams) {
    for (const i of gs) delta[i] = pts[i]!;
    delta[s.reader] = gs.length ? Math.round(avg(gs.map((i) => pts[i]!))) : 0;
    for (let i = 0; i < s.n; i++) scores[i]! += delta[i]!;
  } else {
    const tm = s.teamOf[s.reader]!;
    teamPts = s.teamAt === null ? 0 : pointsFor(Math.abs(s.teamAt - s.target));
    teamScores[tm]! += teamPts;
    let teamDelta = [0, 0];
    teamDelta[tm] = teamPts;
    if (s.settings.bets && s.teamAt !== null) {
      bets = s.bets.slice();
      const side = s.target < s.teamAt ? 1 : s.target > s.teamAt ? 2 : 0;
      const bs = bettors(s).filter((i) => s.bets[i] !== 0);
      const right = bs.filter((i) => s.bets[i] === side).length;
      betWon = teamPts < 4 && side !== 0 && right > bs.length - right;
      if (betWon) {
        teamScores[1 - tm]! += 1;
        teamDelta[1 - tm] = 1;
      }
    }
    for (let i = 0; i < s.n; i++) {
      scores[i] = teamScores[s.teamOf[i]!]!;
      delta[i] = teamDelta[s.teamOf[i]!]!;
    }
  }
  const result: MDResult = { target: s.target, needles, pts, delta, teamAt, teamPts, bets, betWon };
  const placed = gs.filter((i) => needles[i]! >= 0);
  const missSum = s.missSum.slice();
  const missN = s.missN.slice();
  for (const i of placed) {
    missSum[i]! += Math.abs(needles[i]! - s.target);
    missN[i]! += 1;
  }
  const entry: MDLog = {
    reader: s.reader,
    spec: s.spec,
    clue: s.clue ?? '',
    target: s.target,
    at: placed.length ? Math.round(avg(placed.map((i) => needles[i]!))) : -1,
    pts: gs.length ? Math.round(10 * avg(gs.map((i) => pts[i]!))) : 0,
    miss: placed.length ? Math.round(10 * avg(placed.map((i) => Math.abs(needles[i]! - s.target)))) : -1,
  };
  return { ...s, phase: 'reveal', result, scores, teamScores, coop, log: [...s.log, entry], missSum, missN, clock: setClock(s.clock, REVEAL_MS, now, timed(s)) };
}

// ---- tick / leave -----------------------------------------------------------------------------

export function tick(s: MDState, now: number): MDState | null {
  if (s.clock.endsAt === null || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'clue':
      // The reader never gave a clue: skip the turn.
      return startRound({ ...s, skipped: s.reader }, now) ?? null;
    case 'guess': {
      const gs = guessersOf(s, s.reader);
      const locked = s.locked.slice();
      for (const i of gs) locked[i] = true;
      return endGuess({ ...s, locked }, now);
    }
    case 'bet':
      return reveal(s, now);
    case 'reveal':
      return startRound(s, now);
    default:
      return null;
  }
}

export function leave(s: MDState, seat: Seat, now: number): MDState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: MDState = { ...s, gone };
  if (s.phase === 'over') return t;
  if (gone.filter((g) => !g).length < 2) return finish(t);
  switch (t.phase) {
    case 'clue':
      return seat === t.reader ? (startRound({ ...t, skipped: t.reader }, now) ?? null) : t;
    case 'guess': {
      const gs = guessersOf(t, t.reader);
      if (gs.length === 0) return startRound({ ...t, skipped: t.reader }, now);
      return gs.every((i) => t.locked[i]) ? endGuess(t, now) : t;
    }
    case 'bet':
      return bettors(t).filter((i) => t.bets[i] === 0).length === 0 ? reveal(t, now) : t;
    default:
      return t;
  }
}

// ---- views ------------------------------------------------------------------------------------

export interface MDPub {
  n: number;
  round: number;
  rounds: number;
  phase: Phase;
  teams: boolean;
  /** Team per seat (0/1) when teams, else null. */
  team: number[] | null;
  pass: boolean;
  reader: Seat;
  /** Index into SPECTRA (ends are public). */
  spec: number;
  clue: string | null;
  /** n chars of 0/1: guess phase = locked in, bet phase = has bet. */
  done: string;
  /** n chars of 0/1: seat left the game. */
  gone: string;
  timer: { n: number; limitMs: number } | null;
  /** Team dial position once all guessed (teams, bet phase onwards). */
  teamAt: number | null;
  skipped: Seat | null;
  result: MDResult | null;
  scores: number[];
  teamScores: number[] | null;
  /** Pass & play: the shared score, and the most it could have been so far. */
  coop: { score: number; max: number } | null;
  /** Once the match is over: average miss per seat in tenths (-1 = never placed a needle). */
  miss: number[] | null;
  /** Once the match is over: every finished round. */
  log: MDLog[] | null;
}

/** Private view: the reader's target, or a guesser's own needle (so a reconnecting phone restores it). */
export type MDPriv = { target: number } | { pos: number };
export type MDView = PartyView<MDPub, MDPriv>;

const bits = (xs: boolean[]): string => xs.map((v) => (v ? '1' : '0')).join('');

export function publicView(s: MDState): MDPub {
  const flags = s.phase === 'guess' ? s.locked : s.phase === 'bet' ? s.bets.map((b) => b !== 0) : s.locked.map(() => false);
  return {
    n: s.n,
    round: s.idx + 1,
    rounds: s.order.length,
    phase: s.phase,
    teams: s.teams,
    team: s.teams ? s.teamOf.slice() : null,
    pass: s.mode === 'pass',
    reader: s.reader,
    spec: s.spec,
    clue: s.clue,
    done: bits(flags),
    gone: bits(s.gone),
    timer: s.clock.endsAt !== null && s.phase !== 'over' ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    teamAt: s.phase === 'bet' || s.phase === 'reveal' || s.phase === 'over' ? s.teamAt : null,
    skipped: s.skipped,
    result: s.phase === 'reveal' || s.phase === 'over' ? s.result : null,
    scores: s.scores.slice(),
    teamScores: s.teams ? s.teamScores.slice() : null,
    coop: s.mode === 'pass' ? { score: s.coop, max: 4 * s.log.length } : null,
    miss: s.phase === 'over' ? s.missSum.map((m, i) => (s.missN[i]! ? Math.round((10 * m) / s.missN[i]!) : -1)) : null,
    log: s.phase === 'over' ? s.log : null,
  };
}

export function privateView(s: MDState, seat: Seat): MDPriv | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  if (s.phase === 'clue' || s.phase === 'guess' || s.phase === 'bet') {
    if (seat === s.reader) return { target: s.target };
    if (s.phase === 'guess' && s.pos[seat]! >= 0) return { pos: s.pos[seat]! };
  }
  return null;
}

const PHASES: Phase[] = ['clue', 'guess', 'bet', 'reveal', 'over'];
const bitStr = (x: unknown, n: number): x is string => typeof x === 'string' && x.length === n && /^[01]*$/.test(x);

function parseResult(x: unknown, n: number): MDResult | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isInt(x.target, 0, 100) || !isIntArray(x.needles, n, -1, 100) || !isIntArray(x.pts, n, 0, 4) || !isIntArray(x.delta, n, -100, 100)) return undefined;
  if (!(x.teamAt === null || isInt(x.teamAt, 0, 100)) || !(x.teamPts === null || isInt(x.teamPts, 0, 4))) return undefined;
  if (!(x.bets === null || isIntArray(x.bets, n, 0, 2)) || !(x.betWon === null || typeof x.betWon === 'boolean')) return undefined;
  return { target: x.target, needles: x.needles, pts: x.pts, delta: x.delta, teamAt: x.teamAt as number | null, teamPts: x.teamPts as number | null, bets: x.bets as number[] | null, betWon: x.betWon as boolean | null };
}

function parseLog(x: unknown, n: number): MDLog[] | null {
  if (!Array.isArray(x) || x.length > MAX_ROUNDS) return null;
  const out: MDLog[] = [];
  for (const e of x) {
    if (!isObj(e) || !isInt(e.reader, 0, n - 1) || !isInt(e.spec, 0, SPECTRA.length - 1) || typeof e.clue !== 'string' || e.clue.length > CLUE_MAX * 2) return null;
    if (!isInt(e.target, 0, 100) || !isInt(e.at, -1, 100) || !isInt(e.pts, 0, 40) || !isInt(e.miss, -1, 1000)) return null;
    out.push({ reader: e.reader, spec: e.spec, clue: e.clue, target: e.target, at: e.at, pts: e.pts, miss: e.miss });
  }
  return out;
}

export function parseView(x: unknown): MDView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 2, 100)) return null;
  const n = p.n;
  if (!isInt(p.round, 0, 200) || !isInt(p.rounds, 0, MAX_ROUNDS) || !PHASES.includes(p.phase as Phase)) return null;
  if (typeof p.teams !== 'boolean' || typeof p.pass !== 'boolean') return null;
  if (!(p.team === null || isIntArray(p.team, n, 0, 1)) || (p.teams && p.team === null)) return null;
  if (!isInt(p.reader, 0, n - 1) || !isInt(p.spec, 0, SPECTRA.length - 1)) return null;
  if (!(p.clue === null || (typeof p.clue === 'string' && p.clue.length <= CLUE_MAX * 2))) return null;
  if (!bitStr(p.done, n) || !bitStr(p.gone, n)) return null;
  let timer: MDPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!(p.teamAt === null || isInt(p.teamAt, 0, 100)) || !(p.skipped === null || isInt(p.skipped, 0, n - 1))) return null;
  const result = parseResult(p.result, n);
  if (result === undefined || !isIntArray(p.scores, n, -1000, 1000)) return null;
  if (!(p.teamScores === null || isIntArray(p.teamScores, 2, -1000, 1000))) return null;
  let coop: MDPub['coop'] = null;
  if (p.coop !== null) {
    const c = p.coop;
    if (!isObj(c) || !isInt(c.score, 0, 4 * MAX_ROUNDS) || !isInt(c.max, 0, 4 * MAX_ROUNDS)) return null;
    coop = { score: c.score, max: c.max };
  }
  if (p.pass !== (coop !== null)) return null;
  if (!(p.miss === null || isIntArray(p.miss, n, -1, 1000))) return null;
  const log = p.log === null ? null : parseLog(p.log, n);
  if (p.log !== null && log === null) return null;
  const pub: MDPub = {
    n,
    round: p.round,
    rounds: p.rounds,
    phase: p.phase as Phase,
    teams: p.teams,
    team: p.team as number[] | null,
    pass: p.pass,
    reader: p.reader,
    spec: p.spec,
    clue: p.clue as string | null,
    done: p.done,
    gone: p.gone,
    timer,
    teamAt: p.teamAt as number | null,
    skipped: p.skipped as number | null,
    result,
    scores: p.scores,
    teamScores: p.teamScores as number[] | null,
    coop,
    miss: p.miss as number[] | null,
    log,
  };
  let priv: MDPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q)) return null;
    if (q.target !== undefined) {
      if (!isInt(q.target, 0, 100)) return null;
      priv = { target: q.target };
    } else if (q.pos !== undefined) {
      if (!isInt(q.pos, 0, 100)) return null;
      priv = { pos: q.pos };
    } else return null;
  }
  return { pub, priv };
}

// ---- summary ----------------------------------------------------------------------------------

/** Seats that guess this round (public info). */
export function guessersOfPub(p: MDPub): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < p.n; i++) if (i !== p.reader && p.gone[i] === '0' && (!p.team || p.team[i] === p.team[p.reader])) out.push(i);
  return out;
}

export function summary(p: MDPub): ViewSummary {
  const live = Array.from({ length: p.n }, (_, i) => i).filter((i) => p.gone[i] === '0');
  let toAct: Seat[] = [];
  let passTo: Seat | null = null;
  let status = `Round ${p.round} of ${p.rounds}`;
  switch (p.phase) {
    case 'clue':
      toAct = [p.reader];
      passTo = p.pass ? p.reader : null;
      status += ' · writing a clue';
      break;
    case 'guess':
      toAct = guessersOfPub(p).filter((i) => p.done[i] === '0');
      status += ' · tuning in';
      break;
    case 'bet':
      toAct = live.filter((i) => p.team![i] !== p.team![p.reader] && p.done[i] === '0');
      status += ' · bets';
      break;
    case 'reveal':
      toAct = live;
      status += ' · reveal';
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return {
    toAct,
    passTo,
    status,
    // One phone: one shared score, so nothing beside the names.
    scores: p.coop ? undefined : p.scores,
    teams: p.team ?? undefined,
    turnText: p.phase === 'guess' ? 'Tune in!' : p.phase === 'bet' ? 'Place your bet!' : undefined,
    quiet: p.phase === 'reveal',
    endMs: 3200,
    outcome: p.phase === 'over' ? outcome(p) : null,
  };
}

export const points = (n: number): string => `${n} point${n === 1 ? '' : 's'}`;

/** Rank per entry, best score first: equal scores share a rank (1, 1, 3). */
export const ranksOf = (scores: readonly number[]): number[] => scores.map((v) => 1 + scores.filter((o) => o > v).length);

/** The round whose clue worked best: most points on average, then the smallest miss, then the earlier one. */
export function bestClue(log: readonly MDLog[]): MDLog | null {
  let best: MDLog | null = null;
  for (const e of log) if (e.pts > 0 && (!best || e.pts > best.pts || (e.pts === best.pts && e.miss < best.miss))) best = e;
  return best;
}

/** Co-op rating, level 1..5. */
export function rating(score: number, max: number): { level: number; name: string; line: string } {
  const f = max > 0 ? score / max : 0;
  if (f >= 0.85) return { level: 5, name: 'Crystal clear', line: 'You barely needed the radio.' };
  if (f >= 0.65) return { level: 4, name: 'Strong signal', line: 'You are clearly tuned in to each other.' };
  if (f >= 0.45) return { level: 3, name: 'Good reception', line: 'You found the station more often than not.' };
  if (f >= 0.2) return { level: 2, name: 'A bit of static', line: 'Some good moments between the crackles.' };
  return { level: 1, name: 'Dead air', line: 'Adjust the aerial and try again.' };
}

function outcome(p: MDPub): Outcome {
  if (p.coop) {
    const r = rating(p.coop.score, p.coop.max);
    return { winners: r.level >= 3 ? p.scores.map((_, i) => i) : [], title: `${r.name}!`, text: `${p.coop.score} of ${points(p.coop.max)} together. ${r.line}`, noRanking: true };
  }
  if (p.teams && p.teamScores && p.team) {
    const top = Math.max(...p.teamScores);
    if (top === 0) return { winners: [], title: 'Nothing but static', text: 'Neither team scored a point.' };
    const winners = p.team.map((t, i) => (p.teamScores![t] === top ? i : -1)).filter((i) => i >= 0);
    const tied = p.teamScores[0] === p.teamScores[1];
    return { winners, text: tied ? `Both teams have ${points(top)}` : `${TEAMS[p.teamScores[0]! > p.teamScores[1]! ? 0 : 1]!.name} has ${points(top)}` };
  }
  const top = Math.max(...p.scores);
  if (top === 0) return { winners: [], title: 'Nothing but static', text: 'Nobody scored a point.' };
  const winners = p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
  return { winners, text: `Top score: ${points(top)}` };
}

export const engine: GameEngine<MDState, MDAction, MDPub, MDPriv, MDSettings> = {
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
