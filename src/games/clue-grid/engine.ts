/**
 * CLUE GRID engine: two crews race to dig up their treasure on a 5x5 map of words.
 *
 * Each round deals 25 words and a secret key: the starting crew owns 9 tiles, the other crew 8, 7 are empty sand
 * and 1 is the WHIRLPOOL (dig it up and your crew loses the round). Each crew has one Navigator per round (rotating
 * or fixed) who sees the key. Turns alternate:
 *  - clue:  the Navigator of the crew on turn gives ONE word + a number (0-9 or unlimited). The word must not be a
 *           word on the map, contain one, or be contained in one.
 *  - guess: the crew's diggers point at tiles (pointers are public) and any digger can dig one up. Own tile -> keep
 *           going (up to number + 1 digs; 0 / unlimited = no limit); empty sand or the other crew's tile -> turn
 *           over; whirlpool -> round lost. After at least one dig the crew may end the turn.
 * A crew that digs up all its tiles wins the round (also when the OTHER crew uncovers them by mistake).
 * Match: best of 1 / 3 / 5 rounds. Turn timer (clue and guess phases): time up = turn over. 'auto' (the default) is
 * 3 minutes when everybody has their own phone, so an absent player cannot stall the match, and off on one device.
 *
 * After a dig that ends a turn there is a short `hold`: everybody sees what came up before the next Navigator is
 * called (on one shared phone the hold waits for a tap, because the hand-over curtain would cover the chart).
 *
 * People leaving: a crew needs a Navigator and a digger, and nobody who has seen the key may dig. If only one player
 * is left in a crew, a digger of the other crew changes sides (diggers never saw the key). If the other crew cannot
 * spare one (it has 2), the crew gives up the round and the match ends on the rounds won so far.
 *
 * Pure and deterministic (seeded rng in the state, `now` passed in). The key lives only in the state, in the two
 * Navigators' private views and, once a round is over, in the public view.
 */
import { pickDistinct } from '../../content/pick';
import { makeRng, shuffle } from '../rng';
import type { BotLevel, GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Rng, Seat, ViewSummary } from '../types';
import { bool, cleanText, isInt, isIntArray, isObj, isStr, normalizeWord, pick } from '../util';
import { botMove } from './bot';
import { ADULT_IDS, ENTRIES, FAMILY_IDS } from './words';

// ---- settings ---------------------------------------------------------------------------------

export interface CGSettings {
  /** Best of N rounds. */
  rounds: 1 | 3 | 5;
  /** Turn timer in seconds (0 = off, 'auto' = AUTO_TIMER_S when people play on their own phones, else off). */
  timer: 'auto' | 0 | 60 | 90 | 120 | 180;
  /** Navigator each round: rotate through the crew, or always the same player. */
  giver: 'rotate' | 'fixed';
  /** Crews: shuffled at the start of the match, or alternating by seat order (seat 1 Coral, 2 Tide, 3 Coral...). */
  teams: 'shuffle' | 'alternate';
  adult: boolean;
}

export const DEFAULT_SETTINGS: CGSettings = { rounds: 3, timer: 'auto', giver: 'rotate', teams: 'shuffle', adult: false };

export function parseSettings(x: unknown): CGSettings {
  const o = isObj(x) ? x : {};
  return {
    rounds: pick(o.rounds, [1, 3, 5] as const, DEFAULT_SETTINGS.rounds),
    timer: pick(o.timer, ['auto', 0, 60, 90, 120, 180] as const, DEFAULT_SETTINGS.timer),
    giver: pick(o.giver, ['rotate', 'fixed'] as const, DEFAULT_SETTINGS.giver),
    teams: pick(o.teams, ['shuffle', 'alternate'] as const, DEFAULT_SETTINGS.teams),
    adult: bool(o.adult, false),
  };
}

// ---- constants --------------------------------------------------------------------------------

export const SIZE = 25;
/** Key values: 0 / 1 = that crew's treasure, 2 = empty sand, 3 = whirlpool. */
export const SAND = 2;
export const TRAP = 3;
export const RESULT_MS = 30_000;
export const AUTO_TIMER_S = 180;
/** How long a turn-ending dig stays on show before the next Navigator is called. */
export const HOLD_MS = 2800;
export const MAX_CLUE = 24;
/** Clues kept in the round log (public). */
export const MAX_LOG = 40;
/** Adult words mixed into a board when 18+ is on. */
export const ADULT_PER_BOARD = 5;
/** Clues kept per finished round for the results (the newest ones). */
export const MAX_PAST_LOG = 24;

/** Crew names (index = team). `color` also tints the shell's player strip and score rows. */
export const CREWS = [
  { name: 'Coral crew', short: 'Coral', color: '#c5402e' },
  { name: 'Tide crew', short: 'Tide', color: '#17616d' },
] as const;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'clue' | 'guess' | 'result' | 'over';
export type Team = 0 | 1;
export type Hold = 0 | 1 | 2;

export interface Clue {
  team: Team;
  word: string;
  /** 0-9, or null = unlimited. */
  num: number | null;
  by: Seat;
  /** Own tiles dug up during this clue's turn. */
  got: number;
  /** Every tile dug up during this clue's turn, in order. */
  dug: number[];
}

export interface LastDig {
  card: number;
  by: Seat;
  /** What the tile was (key value). */
  kind: number;
}

export interface RoundResult {
  winner: Team;
  /** found = all tiles dug up; trap = the loser hit the whirlpool; forfeit = the loser has too few players left. */
  how: 'found' | 'trap' | 'forfeit';
  /** Who dug the deciding tile (null for forfeits). */
  by: Seat | null;
}

/** A finished round, for the results: the whole chart and every clue. */
export interface PastRound {
  words: string[];
  key: number[];
  /** Per tile: was it dug up? */
  dug: number[];
  log: Clue[];
  result: RoundResult;
}

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface CGState {
  n: number;
  /** One device for several people (pass & play, or vs computer with 2+ humans). */
  shared: boolean;
  /** Turn timer in ms, 0 = none ('auto' already resolved). */
  turnMs: number;
  settings: CGSettings;
  rng: number;
  /** Crew per seat. */
  team: Team[];
  /** Seats that were human at the start (bot diggers only point when their crew has humans). */
  human: boolean[];
  gone: boolean[];
  round: number;
  wins: [number, number];
  /** Crew that started this round (it owns 9 tiles). */
  starter: Team;
  /** Word ids (into ENTRIES) of the 25 tiles. */
  words: number[];
  key: number[];
  rev: boolean[];
  turn: Team;
  phase: Phase;
  /** Navigator of each crew this round. */
  givers: [Seat, Seat];
  clue: Clue | null;
  /** Digs made this turn. */
  made: number;
  log: Clue[];
  /** Tile each seat points at (-1 none). Only the crew on turn points; cleared every turn. */
  point: number[];
  last: LastDig | null;
  /** True when the previous turn ended because the timer ran out. */
  timeout: boolean;
  clock: Clock;
  result: RoundResult | null;
  /** 0 = none; 1 = a turn-ending dig is on show until holdUntil; 2 = the same, until somebody taps (shared device). */
  hold: Hold;
  holdUntil: number;
  /** Set when a digger changed sides this round because the other crew was down to one player. */
  moved: { seat: Seat; team: Team } | null;
  past: PastRound[];
  /** Word ids already used this match (no repeats). */
  used: number[];
}

// ---- actions ----------------------------------------------------------------------------------

export type CGAction =
  | { t: 'clue'; word: string; num: number | null }
  | { t: 'point'; card: number }
  | { t: 'reveal'; card: number }
  | { t: 'pass' }
  | { t: 'next' };

/** One word: letters / digits, optionally joined by ' or - (no spaces). */
const ONE_WORD = /^[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*$/u;

export function parseAction(x: unknown): CGAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'clue': {
      const word = cleanText(x.word, MAX_CLUE);
      if (!word || !ONE_WORD.test(word)) return null;
      if (!(x.num === null || isInt(x.num, 0, 9))) return null;
      return { t: 'clue', word, num: x.num as number | null };
    }
    case 'point':
      return isInt(x.card, -1, SIZE - 1) ? { t: 'point', card: x.card } : null;
    case 'reveal':
      return isInt(x.card, 0, SIZE - 1) ? { t: 'reveal', card: x.card } : null;
    case 'pass':
    case 'next':
      return { t: x.t };
    default:
      return null;
  }
}

/**
 * Why a clue is not allowed on this map (null = fine). Shared by the engine, the UI (live hint) and the bots.
 * Compares normalised forms (case, accents, plurals): the clue may not equal, contain or be contained in a map word.
 */
export function clueProblem(word: string, board: readonly string[]): string | null {
  const w = word.trim();
  if (!w) return 'Type a clue';
  if (!ONE_WORD.test(w)) return 'One word only';
  if (Array.from(w).length > MAX_CLUE) return 'Too long';
  const c = normalizeWord(w, { plural: true });
  if (!c) return 'Use letters';
  for (const b of board) {
    const nb = normalizeWord(b, { plural: true });
    if (!nb) continue;
    if (c === nb) return `${b} is on the map`;
    if (c.includes(nb) || nb.includes(c)) return `Too close to ${b}`;
  }
  return null;
}

// ---- views ------------------------------------------------------------------------------------

export interface CGPub {
  n: number;
  round: number;
  rounds: number;
  wins: [number, number];
  phase: Phase;
  team: Team[];
  gone: boolean[];
  starter: Team;
  words: string[];
  /** Per tile: -1 = still buried, else its key value (revealed). */
  rev: number[];
  /** Full key: only once the round is decided (result / over). */
  key: number[] | null;
  /** Tiles each crew still has to find. */
  left: [number, number];
  turn: Team;
  givers: [Seat, Seat];
  clue: Clue | null;
  made: number;
  /** Digs still allowed this turn (null = unlimited). */
  digs: number | null;
  log: Clue[];
  point: number[];
  last: LastDig | null;
  timeout: boolean;
  timer: { n: number; limitMs: number } | null;
  result: RoundResult | null;
  /** Which seats were human at the start (public: the player strip shows bots anyway). */
  human: boolean[];
  hold: Hold;
  moved: { seat: Seat; team: Team } | null;
  /** All finished rounds; only sent once the match is over. */
  past: PastRound[];
}

/** Navigators only: the key as 25 small ints. */
export interface CGPriv {
  key: number[];
}

export type CGView = PartyView<CGPub, CGPriv>;

const limitOf = (num: number | null): number | null => (num === null || num === 0 ? null : num + 1);

function leftOf(s: CGState): [number, number] {
  const l: [number, number] = [0, 0];
  for (let i = 0; i < SIZE; i++) if (!s.rev[i] && s.key[i]! < 2) l[s.key[i] as Team]++;
  return l;
}

export function publicView(s: CGState): CGPub {
  const done = s.phase === 'result' || s.phase === 'over';
  const lim = s.clue ? limitOf(s.clue.num) : null;
  return {
    n: s.n,
    round: s.round,
    rounds: s.settings.rounds,
    wins: [s.wins[0], s.wins[1]],
    phase: s.phase,
    team: s.team.slice(),
    gone: s.gone.slice(),
    starter: s.starter,
    words: s.words.map((id) => ENTRIES[id]!.word),
    rev: s.rev.map((r, i) => (r ? s.key[i]! : -1)),
    key: done ? s.key.slice() : null,
    left: leftOf(s),
    turn: s.turn,
    givers: [s.givers[0], s.givers[1]],
    clue: s.clue ? { ...s.clue } : null,
    made: s.made,
    digs: s.phase === 'guess' && lim !== null ? Math.max(0, lim - s.made) : null,
    log: s.log.map((c) => ({ ...c })),
    point: s.point.slice(),
    last: s.last ? { ...s.last } : null,
    timeout: s.timeout,
    timer: s.clock.limitMs > 0 && s.clock.endsAt !== null ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    result: s.result ? { ...s.result } : null,
    human: s.human.slice(),
    hold: s.hold,
    moved: s.moved ? { ...s.moved } : null,
    past: s.phase === 'over' ? s.past : [],
  };
}

export function privateView(s: CGState, seat: Seat): CGPriv | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || s.phase === 'over' || s.phase === 'result') return null;
  if (s.givers[0] !== seat && s.givers[1] !== seat) return null;
  return { key: s.key.slice() };
}

const PHASES: Phase[] = ['clue', 'guess', 'result', 'over'];
const HOWS: RoundResult['how'][] = ['found', 'trap', 'forfeit'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
/** A list of different tiles. */
const isCards = (x: unknown): x is number[] => Array.isArray(x) && x.length <= SIZE && x.every((c) => isInt(c, 0, SIZE - 1)) && new Set(x).size === x.length;
const isTeam = (x: unknown): x is Team => x === 0 || x === 1;
const pair = (x: unknown, min: number, max: number): x is [number, number] => isIntArray(x, 2, min, max);

function parseClue(x: unknown, n: number): Clue | null {
  if (!isObj(x) || !isTeam(x.team) || !isStr(x.word, MAX_CLUE * 2) || !x.word || !(x.num === null || isInt(x.num, 0, 9)) || !isInt(x.by, 0, n - 1) || !isInt(x.got, 0, SIZE)) return null;
  if (!isCards(x.dug)) return null;
  return { team: x.team, word: x.word, num: x.num as number | null, by: x.by, got: x.got, dug: x.dug };
}

function parseLog(x: unknown, n: number, max: number): Clue[] | null {
  if (!Array.isArray(x) || x.length > max) return null;
  const log: Clue[] = [];
  for (const c of x) {
    const v = parseClue(c, n);
    if (!v) return null;
    log.push(v);
  }
  return log;
}

function parseResult(r: unknown, n: number): RoundResult | null {
  if (!isObj(r) || !isTeam(r.winner) || !HOWS.includes(r.how as RoundResult['how']) || !(r.by === null || isInt(r.by, 0, n - 1))) return null;
  return { winner: r.winner, how: r.how as RoundResult['how'], by: r.by as Seat | null };
}

const isBoard = (x: unknown): x is string[] => Array.isArray(x) && x.length === SIZE && x.every((w) => isStr(w, 16) && w.length > 0);

function parsePast(x: unknown, n: number): PastRound | null {
  if (!isObj(x) || !isBoard(x.words) || !isIntArray(x.key, SIZE, 0, 3) || !isCards(x.dug)) return null;
  const log = parseLog(x.log, n, MAX_PAST_LOG);
  const result = parseResult(x.result, n);
  return log && result ? { words: x.words, key: x.key, dug: x.dug, log, result } : null;
}

/** Validate an untrusted `{ pub, priv }`. */
export function parseView(x: unknown): CGView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 2, 100)) return null;
  const n = p.n;
  if (!isInt(p.round, 1, 9) || !isInt(p.rounds, 1, 5) || !pair(p.wins, 0, 5) || !PHASES.includes(p.phase as Phase)) return null;
  if (!isIntArray(p.team, n, 0, 1) || !boolArr(p.gone, n) || !boolArr(p.human, n) || !isTeam(p.starter) || !isTeam(p.turn)) return null;
  if (!isBoard(p.words)) return null;
  if (!isIntArray(p.rev, SIZE, -1, 3)) return null;
  if (!(p.key === null || isIntArray(p.key, SIZE, 0, 3))) return null;
  if (!pair(p.left, 0, 9) || !pair(p.givers, 0, n - 1) || !isInt(p.made, 0, SIZE) || !(p.digs === null || isInt(p.digs, 0, 10))) return null;
  let clue: Clue | null = null;
  if (p.clue !== null) {
    clue = parseClue(p.clue, n);
    if (!clue) return null;
  }
  const log = parseLog(p.log, n, MAX_LOG);
  if (!log) return null;
  if (!isIntArray(p.point, n, -1, SIZE - 1)) return null;
  let last: LastDig | null = null;
  if (p.last !== null) {
    const l = p.last;
    if (!isObj(l) || !isInt(l.card, 0, SIZE - 1) || !isInt(l.by, 0, n - 1) || !isInt(l.kind, 0, 3)) return null;
    last = { card: l.card, by: l.by, kind: l.kind };
  }
  if (typeof p.timeout !== 'boolean') return null;
  let timer: CGPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 1, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  let result: RoundResult | null = null;
  if (p.result !== null) {
    result = parseResult(p.result, n);
    if (!result) return null;
  }
  if (!isInt(p.hold, 0, 2)) return null;
  let moved: CGPub['moved'] = null;
  if (p.moved !== null) {
    if (!isObj(p.moved) || !isInt(p.moved.seat, 0, n - 1) || !isTeam(p.moved.team)) return null;
    moved = { seat: p.moved.seat, team: p.moved.team };
  }
  if (!Array.isArray(p.past) || p.past.length > 9) return null;
  const past: PastRound[] = [];
  for (const r of p.past) {
    const v = parsePast(r, n);
    if (!v) return null;
    past.push(v);
  }
  const pub: CGPub = {
    n,
    round: p.round,
    rounds: p.rounds,
    wins: p.wins,
    phase: p.phase as Phase,
    team: p.team as Team[],
    gone: p.gone,
    starter: p.starter,
    words: p.words as string[],
    rev: p.rev,
    key: p.key as number[] | null,
    left: p.left,
    turn: p.turn,
    givers: p.givers,
    clue,
    made: p.made,
    digs: p.digs as number | null,
    log,
    point: p.point,
    last,
    timeout: p.timeout,
    timer,
    result,
    human: p.human,
    hold: p.hold as Hold,
    moved,
    past,
  };
  let priv: CGPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || !isIntArray(q.key, SIZE, 0, 3)) return null;
    priv = { key: q.key };
  }
  return { pub, priv };
}

// ---- helpers (shared with the UI and the bots) ------------------------------------------------

/** Live members of a crew, by seat order. */
export const members = (p: { team: Team[]; gone: boolean[] }, t: Team): Seat[] => p.team.map((x, i) => (x === t && !p.gone[i] ? i : -1)).filter((i) => i >= 0);

/** Diggers of a crew: everyone but the Navigator, who has seen the key and never digs. */
export function diggers(p: { team: Team[]; gone: boolean[]; givers: [Seat, Seat] }, t: Team): Seat[] {
  return members(p, t).filter((i) => i !== p.givers[t]);
}

const other = (t: Team): Team => (t === 0 ? 1 : 0);
const needWins = (rounds: number): number => Math.floor(rounds / 2) + 1;

// ---- rules ------------------------------------------------------------------------------------

function restartClock(s: CGState, now: number): Clock {
  return { n: s.clock.n + 1, limitMs: s.turnMs, endsAt: s.turnMs > 0 ? now + s.turnMs : null };
}

function pickGiver(s: CGState, t: Team, round: number): Seat {
  const m = members(s, t);
  if (!m.length) return s.givers[t] ?? 0;
  return s.settings.giver === 'fixed' ? m[0]! : m[(round - 1) % m.length]!;
}

/** Deal a fresh map for `round`. Round 1's starting crew is random, then it alternates. */
function deal(s: CGState, round: number, now: number): CGState {
  const rng = makeRng(s.rng);
  const starter: Team = round === 1 ? (rng.int(2) as Team) : other(s.starter);
  const fam = FAMILY_IDS.length - s.used.length < SIZE * 2 ? [] : s.used;
  const nAdult = s.settings.adult ? Math.min(ADULT_PER_BOARD, ADULT_IDS.length) : 0;
  const adult = pickDistinct(rng, ADULT_IDS, nAdult, s.used);
  const words = shuffle([...adult, ...pickDistinct(rng, FAMILY_IDS, SIZE - adult.length, fam)], rng);
  const key = shuffle(
    Array.from({ length: SIZE }, (_, i) => (i < 9 ? starter : i < 17 ? other(starter) : i < 24 ? SAND : TRAP)),
    rng,
  );
  const t: CGState = {
    ...s,
    rng: rng.state(),
    round,
    starter,
    words,
    key,
    rev: Array<boolean>(SIZE).fill(false),
    turn: starter,
    phase: 'clue',
    clue: null,
    made: 0,
    log: [],
    point: Array<number>(s.n).fill(-1),
    last: null,
    timeout: false,
    result: null,
    hold: 0,
    moved: null,
    used: [...fam, ...words],
  };
  t.givers = [pickGiver(t, 0, round), pickGiver(t, 1, round)];
  t.clock = restartClock(t, now);
  return t;
}

export function init(players: PlayerInfo[], settings: CGSettings, seed: number, now: number, mode: PlayMode = 'online'): CGState {
  const n = players.length;
  const st = parseSettings(settings);
  const rng = makeRng(seed >>> 0);
  // Balanced crews: shuffle (or keep seat order), then alternate.
  const order = st.teams === 'shuffle' ? shuffle(Array.from({ length: n }, (_, i) => i), rng) : Array.from({ length: n }, (_, i) => i);
  const team = Array<Team>(n).fill(0);
  order.forEach((seat, i) => (team[seat] = (i % 2) as Team));
  const base: CGState = {
    n,
    shared: mode === 'pass' || (mode === 'bots' && players.filter((p) => p.kind !== 'bot').length > 1),
    turnMs: (st.timer === 'auto' ? (mode === 'online' || mode === 'big' ? AUTO_TIMER_S : 0) : st.timer) * 1000,
    settings: st,
    rng: rng.state(),
    team,
    human: players.map((p) => p.kind !== 'bot'),
    gone: Array<boolean>(n).fill(false),
    round: 0,
    wins: [0, 0],
    starter: 1,
    words: [],
    key: [],
    rev: [],
    turn: 0,
    phase: 'clue',
    givers: [0, 0],
    clue: null,
    made: 0,
    log: [],
    point: Array<number>(n).fill(-1),
    last: null,
    timeout: false,
    clock: { n: 0, limitMs: 0, endsAt: null },
    result: null,
    hold: 0,
    holdUntil: 0,
    moved: null,
    past: [],
    used: [],
  };
  return deal(base, 1, now);
}

function endTurn(s: CGState, now: number, timeout = false): CGState {
  const t: CGState = { ...s, phase: 'clue', turn: other(s.turn), clue: null, made: 0, point: Array<number>(s.n).fill(-1), timeout };
  t.clock = restartClock(t, now);
  return t;
}

/** A dig ended the turn: leave it on show for a moment before the next Navigator is called. */
function endTurnAfterDig(s: CGState, now: number): CGState {
  const t = endTurn(s, now);
  const wait: Hold = t.shared && t.human[t.givers[t.turn]] ? 2 : 1;
  return { ...t, hold: wait, holdUntil: now + HOLD_MS, clock: { n: t.clock.n, limitMs: 0, endsAt: null } };
}

/** The dig has been seen: the next Navigator's time starts now. */
function release(s: CGState, now: number): CGState {
  const t: CGState = { ...s, hold: 0 };
  t.clock = restartClock(t, now);
  return t;
}

function finishRound(s: CGState, winner: Team, how: RoundResult['how'], by: Seat | null, now: number): CGState {
  const wins: [number, number] = [s.wins[0], s.wins[1]];
  wins[winner]++;
  const result: RoundResult = { winner, how, by };
  const dug = s.rev.map((r, i) => (r ? i : -1)).filter((i) => i >= 0);
  const past: PastRound = { words: s.words.map((id) => ENTRIES[id]!.word), key: s.key, dug, log: s.log.slice(-MAX_PAST_LOG), result };
  return {
    ...s,
    phase: 'result',
    hold: 0,
    wins,
    result,
    past: [...s.past, past],
    point: Array<number>(s.n).fill(-1),
    // People around one device go on when they are ready.
    clock: s.shared ? { n: s.clock.n + 1, limitMs: 0, endsAt: null } : { n: s.clock.n + 1, limitMs: RESULT_MS, endsAt: now + RESULT_MS },
  };
}

function nextRound(s: CGState, now: number): CGState {
  const need = needWins(s.settings.rounds);
  const full = staff(s);
  if (s.wins[0] >= need || s.wins[1] >= need || !full || s.round >= 9) return { ...s, phase: 'over', clock: { n: s.clock.n + 1, limitMs: 0, endsAt: null } };
  return { ...deal(full, s.round + 1, now), moved: full.moved };
}

/**
 * Give a crew of one a digger from the other crew (bots first, then the last seat). Navigators stay where they are:
 * they know the key. Null = a crew cannot play any more.
 */
function staff(s: CGState): CGState | null {
  for (const t of [0, 1] as Team[]) {
    const here = members(s, t);
    if (here.length === 0) return null;
    if (here.length > 1) continue;
    const from = other(t);
    if (members(s, from).length < 3) return null;
    const spare = diggers(s, from);
    const seat = spare.find((i) => !s.human[i]) ?? spare[spare.length - 1]!;
    const team = s.team.slice();
    team[seat] = t;
    const point = s.point.slice();
    point[seat] = -1;
    return { ...s, team, point, moved: { seat, team: t } };
  }
  return { ...s, moved: null };
}

/** Write a dig into the current clue (and its copy at the end of the log). */
function logDig(s: CGState, card: number, own: boolean): Pick<CGState, 'clue' | 'log'> {
  if (!s.clue) return { clue: s.clue, log: s.log };
  const clue: Clue = { ...s.clue, got: s.clue.got + (own ? 1 : 0), dug: [...s.clue.dug, card] };
  return { clue, log: [...s.log.slice(0, -1), clue] };
}

export function apply(s: CGState, seat: Seat, a: CGAction, now: number): CGState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'clue': {
      if (s.phase !== 'clue' || s.givers[s.turn] !== seat) return null;
      if (clueProblem(a.word, s.words.map((id) => ENTRIES[id]!.word))) return null;
      const clue: Clue = { team: s.turn, word: a.word, num: a.num, by: seat, got: 0, dug: [] };
      const log = [...s.log, clue].slice(-MAX_LOG);
      const t: CGState = { ...s, phase: 'guess', clue, log, made: 0, hold: 0, point: Array<number>(s.n).fill(-1), timeout: false };
      t.clock = restartClock(t, now);
      return t;
    }
    case 'point': {
      if (s.phase !== 'guess' || !diggers(s, s.turn).includes(seat)) return null;
      if (a.card >= 0 && s.rev[a.card]) return null;
      if (s.point[seat] === a.card) return null;
      const point = s.point.slice();
      point[seat] = a.card;
      return { ...s, point };
    }
    case 'reveal': {
      if (s.phase !== 'guess' || !diggers(s, s.turn).includes(seat) || s.rev[a.card]) return null;
      const rev = s.rev.slice();
      rev[a.card] = true;
      const kind = s.key[a.card]!;
      const t: CGState = { ...s, ...logDig(s, a.card, kind === s.turn), rev, made: s.made + 1, last: { card: a.card, by: seat, kind }, point: s.point.map((p) => (p === a.card ? -1 : p)) };
      if (kind === TRAP) return finishRound(t, other(s.turn), 'trap', seat, now);
      const left = leftOf(t);
      if (kind === s.turn) {
        if (left[s.turn] === 0) return finishRound(t, s.turn, 'found', seat, now);
        const lim = limitOf(s.clue?.num ?? null);
        return lim !== null && t.made >= lim ? endTurnAfterDig(t, now) : t;
      }
      if (kind < 2 && left[kind as Team] === 0) return finishRound(t, kind as Team, 'found', seat, now);
      return endTurnAfterDig(t, now);
    }
    case 'pass':
      if (s.phase !== 'guess' || s.made < 1 || !diggers(s, s.turn).includes(seat)) return null;
      return endTurn(s, now);
    case 'next':
      if (s.hold === 2) return release(s, now);
      return s.phase === 'result' ? nextRound(s, now) : null;
  }
}

export function tick(s: CGState, now: number): CGState | null {
  if (s.hold === 1 && now >= s.holdUntil) return release(s, now);
  if (s.clock.endsAt === null || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'clue':
    case 'guess':
      return endTurn(s, now, true);
    case 'result':
      return nextRound(s, now);
    case 'over':
      return null;
  }
}

/** A player left for good: hand the Navigator job on, and see that both crews can still play. */
export function leave(s: CGState, seat: Seat, now: number): CGState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const point = s.point.slice();
  point[seat] = -1;
  let t: CGState = { ...s, gone, point };
  if (s.phase === 'over' || s.phase === 'result') return t;
  const tm = s.team[seat]!;
  if (members(t, tm).length > 0 && t.givers[tm] === seat) {
    const givers: [Seat, Seat] = [t.givers[0], t.givers[1]];
    const m = members(t, tm);
    givers[tm] = m.find((i) => i > seat) ?? m[0]!;
    // The new Navigator sees the key from now on: no more pointing.
    const pt = t.point.slice();
    pt[givers[tm]] = -1;
    t = { ...t, givers, point: pt };
  }
  const full = staff(t);
  if (!full) return finishRound(t, other(tm), 'forfeit', null, now);
  // The hand-over tap may have been waiting for the person who just left.
  return { ...full, moved: full.moved ?? s.moved };
}

export function summary(p: CGPub): ViewSummary {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  let passTo: Seat | null = null;
  let turnText: string | undefined;
  let status = `Round ${p.round} · ${CREWS[0].short} ${p.left[0]} left · ${CREWS[1].short} ${p.left[1]} left`;
  switch (p.phase) {
    case 'clue':
      // While a dig is on show nobody is called yet.
      if (p.hold) break;
      toAct = p.gone[p.givers[p.turn]] ? [] : [p.givers[p.turn]];
      passTo = toAct[0] ?? null;
      turnText = 'Give a clue!';
      break;
    case 'guess':
      toAct = diggers(p, p.turn);
      turnText = 'Your crew digs!';
      break;
    case 'result':
      toAct = all;
      status = p.result ? `Round ${p.round} · ${CREWS[p.result.winner].name} wins it` : status;
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return {
    toAct,
    passTo,
    status,
    turnText,
    quiet: p.phase === 'result',
    teams: p.team.slice(),
    scores: p.team.map((t) => p.wins[t]),
    outcome: p.phase === 'over' ? outcome(p) : null,
    endMs: 1200,
  };
}

function outcome(p: CGPub): Outcome {
  const [a, b] = p.wins;
  // Stopped between rounds because somebody left: the last round's ending is not the reason.
  const early = Math.max(a, b) < needWins(p.rounds) && p.result?.how !== 'forfeit';
  // How the last round ended is told by the results panel (with names).
  const why = early ? ' Too few players left to go on.' : '';
  // A crew that is gone altogether cannot win, whatever the score was.
  const empty = [0, 1].map((t) => members(p, t as Team).length === 0);
  if (a === b && empty[0] === empty[1]) return { winners: [], title: "It's a draw", text: `${a} to ${b} in rounds.${why}` };
  const w: Team = empty[0] !== empty[1] ? (empty[0] ? 1 : 0) : a > b ? 0 : 1;
  const winners = p.team.map((t, i) => (t === w ? i : -1)).filter((i) => i >= 0);
  const score = p.rounds > 1 ? `${p.wins[w]} to ${p.wins[other(w)]} in rounds.` : '';
  const text = `${score}${why}`.trim();
  return { winners, title: `${CREWS[w].name} wins!`, ...(text ? { text } : {}) };
}

export const engine: GameEngine<CGState, CGAction, CGPub, CGPriv, CGSettings> = {
  init,
  parseAction,
  apply,
  tick,
  publicView,
  privateView,
  parseView,
  summary,
  leave,
  bot: (s: CGState, seat: Seat, level: BotLevel, rng: Rng) => botMove(s, seat, level, rng),
  botDelayMs: 1500,
};
