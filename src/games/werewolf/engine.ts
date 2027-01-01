/**
 * WEREWOLF engine. The app is the narrator.
 *
 * Roles (ids): 0 villager, 1 werewolf, 2 seer, 3 healer, 4 hunter. Wolves know each other.
 *  - ROLES: everyone looks at their role privately.
 *  - NIGHT: every living player does the same: choose any living player's house (their own means "stay home"), read their
 *    card, go to sleep. The host accepts ANY choice from ANY role, so that a refusal can never give a role away; whether it
 *    counts is told on the player's own card only (a wolf choosing the pack holds back, the healer's second night at the same
 *    house guards nobody, the seer looks once a night). Everyone may change until they sleep.
 *    Who is still awake is not public, only how many sleep: a pack that takes its time does not show.
 *    The night ends when all are asleep, or with its timer. The most chosen victim is hunted; a tie is settled at random.
 *  - DAWN (pass & play only, when the hunter was killed): the news for the whole table before the phone goes to the hunter.
 *  - DAY: the narrator tells who died. Talk, accuse, "ready to vote" (more than half ready starts the vote early).
 *  - VOTE: everyone living votes for an accused player (or for anyone if nobody was accused) or skips. Majority rule
 *    (default): more than half of the living must agree. Otherwise the most votes win. Ties never banish.
 *    Whoever has only themselves to vote for is not asked.
 *  - HUNTER (optional): when the hunter dies they take one living player with them. Not if they left the match.
 *  - WIN: village when no wolves are left; wolves when wolves >= everyone else. The hunter shoots before this is checked.
 * The story of the match (log) stays in the state and goes out with the public view only when the match is over.
 * Pure and deterministic: seeded rng in the state, `now` passed in.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { tally } from '../_secret/count';
import { bool, isInt, isIntArray, isObj, pick } from '../util';

// ---- roles ------------------------------------------------------------------------------------

export const VILLAGER = 0;
export const WOLF = 1;
export const SEER = 2;
export const HEALER = 3;
export const HUNTER = 4;
export const ROLE_COUNT = 5;

// ---- settings ---------------------------------------------------------------------------------

export interface WWSettings {
  /** Number of werewolves, or 'auto' (a quarter of the table, at least 1). */
  wolves: 'auto' | 1 | 2 | 3 | 4;
  seer: boolean;
  healer: boolean;
  hunter: boolean;
  nightSec: 45 | 60 | 90;
  /** Minutes, or 'auto': by the number of living players (see dayMs). */
  dayMin: 'auto' | 2 | 3 | 5;
  rule: 'majority' | 'plurality';
  /** Reveal an eliminated player's role. */
  reveal: boolean;
  /** Dead players see everyone's role. */
  deadSee: boolean;
  /** Read the narrator lines aloud on the host's phone. */
  narrate: boolean;
}

export const DEFAULT_SETTINGS: WWSettings = { wolves: 'auto', seer: true, healer: true, hunter: false, nightSec: 60, dayMin: 'auto', rule: 'majority', reveal: true, deadSee: false, narrate: false };

export function parseSettings(x: unknown): WWSettings {
  const o = isObj(x) ? x : {};
  const d = DEFAULT_SETTINGS;
  return {
    wolves: pick(o.wolves, ['auto', 1, 2, 3, 4] as const, d.wolves),
    seer: bool(o.seer, d.seer),
    healer: bool(o.healer, d.healer),
    hunter: bool(o.hunter, d.hunter),
    nightSec: pick(o.nightSec, [45, 60, 90] as const, d.nightSec),
    dayMin: pick(o.dayMin, ['auto', 2, 3, 5] as const, d.dayMin),
    rule: pick(o.rule, ['majority', 'plurality'] as const, d.rule),
    reveal: bool(o.reveal, d.reveal),
    deadSee: bool(o.deadSee, d.deadSee),
    narrate: bool(o.narrate, d.narrate),
  };
}

/** Wolves for `n` players: auto = n/4 (at least 1); always fewer than the rest of the table. */
export function wolfCount(n: number, w: WWSettings['wolves']): number {
  const want = w === 'auto' ? Math.floor(n / 4) : w;
  return Math.max(1, Math.min(want, Math.floor((n - 1) / 2)));
}

// ---- timings ----------------------------------------------------------------------------------

export const rolesMs = (n: number): number => Math.min(120_000, 20_000 + 2_000 * n);
/** Time to talk. 'auto' gives a small table about 2 minutes and a large one up to 6. */
export const dayMs = (living: number, dayMin: WWSettings['dayMin']): number => (dayMin === 'auto' ? Math.min(360_000, 60_000 + 15_000 * living) : dayMin * 60_000);
export const VOTE_MS = 60_000;
export const HUNTER_MS = 30_000;
export const VERDICT_MS = 20_000;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'roles' | 'night' | 'dawn' | 'hunter' | 'day' | 'vote' | 'verdict' | 'over';

/** Narrator events. `f` picks a flavour line (same for everyone). */
export type EvKind = 'killed' | 'peace' | 'voted' | 'novote' | 'shot' | 'noshot' | 'left';
export interface Ev {
  k: EvKind;
  /** The player it is about (killed / voted / shot / left), else -1. */
  s: Seat;
  /** The hunter (shot / noshot), else -1. */
  by: Seat;
  f: number;
}
export const FLAVORS = 6;

/** No choice yet (night picks, votes). */
export const NONE = -2;
/** Night: stays home, holds back; vote: skips; hunter: lowers the bow. */
export const SKIP = -1;

/** One line of the story. Seats, or -1 for nobody. */
export type LogEntry =
  /** Night `d`: w = who the pack chose, g = who the healer guarded, c = who the seer looked at, x = who died; t = the pack was split. */
  | { k: 'n'; d: number; w: Seat; g: Seat; c: Seat; x: Seat; t: boolean }
  /** Vote of day `d`: each seat's vote (empty = left out to save space), how many were living, who was banished. */
  | { k: 'v'; d: number; v: number[]; of: number; x: Seat }
  /** The hunter `by` shot `x`. */
  | { k: 's'; d: number; by: Seat; x: Seat }
  /** `x` left the match, by night or not. */
  | { k: 'l'; d: number; x: Seat; n: boolean };

export interface Timer {
  n: number;
  limitMs: number;
  endsAt: number;
}

export interface WWState {
  n: number;
  pass: boolean;
  settings: WWSettings;
  rng: number;
  phase: Phase;
  /** Night/day number (night 1 comes first, then day 1...). */
  day: number;
  roles: number[];
  alive: boolean[];
  gone: boolean[];
  seen: boolean[];
  /** Night: each seat's choice (NONE / SKIP / seat). */
  picks: number[];
  /** Night: done (dead seats count as done). */
  acted: boolean[];
  /** Everybody's choice of the night before (NONE / SKIP / seat). */
  lastPicks: number[];
  /** Who the healer really guarded last night (-1 nobody): not the same player again tonight. */
  lastProtect: number;
  /** Who the seer looked at tonight (-1 nobody yet). */
  look: Seat;
  /** What the seer has found out, per seat: NONE unknown, 1 werewolf, 0 not. */
  checks: number[];
  /** Day: nomination per seat (-1 none). */
  nom: number[];
  ready: boolean[];
  /** Vote: choice per seat (NONE / SKIP / seat). */
  votes: number[];
  cands: Seat[];
  /** Votes of the last finished vote (shown in the verdict). */
  lastVotes: number[] | null;
  /** How many were living (and could vote) in the last finished vote. */
  lastOf: number;
  /** A hunter who has died and not shot yet (also while the verdict before the shot is on screen). */
  hunter: { seat: Seat; then: 'day' | 'night' } | null;
  /** Roles everybody knows although "reveal" is off: a hunter who took aim. */
  known: boolean[];
  /** Hunches of villagers and hunters per seat: right ones, and all. */
  noseHit: number[];
  noseAll: number[];
  log: LogEntry[];
  /** Picks the narrator's lines. Kept apart from `rng`, so that the public lines never depend on a secret tie. */
  tale: number;
  news: Ev[];
  tn: number;
  timer: Timer | null;
  winner: 'village' | 'wolves' | null;
}

// ---- actions ----------------------------------------------------------------------------------

export type WWAction =
  | { t: 'seen' }
  | { t: 'night'; target: number }
  | { t: 'done' }
  | { t: 'nominate'; target: number }
  | { t: 'ready'; on: boolean }
  | { t: 'vote'; target: number }
  | { t: 'shoot'; target: number }
  | { t: 'next' };

export function parseAction(x: unknown): WWAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'seen':
    case 'done':
    case 'next':
      return { t: x.t };
    case 'night':
    case 'vote':
    case 'shoot':
      return isInt(x.target, -1, 99) ? { t: x.t, target: x.target } : null;
    case 'nominate':
      return isInt(x.target, -1, 99) ? { t: 'nominate', target: x.target } : null;
    case 'ready':
      return typeof x.on === 'boolean' ? { t: 'ready', on: x.on } : null;
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

export interface WWPub {
  n: number;
  phase: Phase;
  day: number;
  /** How many of each role are in play (index = role id). Public setup knowledge. */
  setup: number[];
  alive: boolean[];
  gone: boolean[];
  /** Revealed roles (-1 = hidden). Everything is revealed once the match is over. */
  roles: number[];
  seen: boolean[];
  /** Night: how many sleep. Who is still awake stays secret (wolves who wait for each other would show). */
  asleep: number;
  /** Pass & play at night: whose turn with the phone. */
  turn: Seat | null;
  nom: number[];
  ready: boolean[];
  /** Vote: who has voted (not for whom). */
  voted: boolean[];
  cands: Seat[];
  /** Last finished vote, per seat (NONE / SKIP / seat). */
  lastVotes: number[] | null;
  lastOf: number;
  /** More than half of the living must agree (else: most votes). */
  majority: boolean;
  hunter: Seat | null;
  news: Ev[];
  timer: { n: number; limitMs: number } | null;
  winner: 'village' | 'wolves' | null;
  /** Only when the match is over. */
  log: LogEntry[] | null;
  /** Only when the match is over: right hunches and all hunches per seat. */
  nose: [number[], number[]] | null;
}

export interface WWPriv {
  /** My role id. */
  r: number;
  /** Wolves: the whole pack (seats). */
  pack?: Seat[];
  /** Wolves at night: each pack member's current pointer (NONE / SKIP / seat), same order as pack. */
  aims?: number[];
  /** Night: my own choice (NONE / seat), whether I sleep, and what I chose the night before (all roles alike). */
  pick?: number;
  done?: boolean;
  last?: number;
  /** Vote: my own vote (NONE / SKIP / seat). */
  vote?: number;
  /** Seer: what I know, one letter per seat: w = werewolf, v = not, - = unknown. */
  checks?: string;
  /** Seer at night: who I looked at tonight (-1 nobody yet). */
  look?: Seat;
  /** Healer at night: who I may not guard tonight (-1 nobody). */
  bar?: Seat;
  /** Dead with "dead see all roles": every role. Not for a hunter who still has to shoot. */
  all?: number[];
}

export type WWView = PartyView<WWPub, WWPriv>;

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export function publicView(s: WWState): WWPub {
  const over = s.phase === 'over';
  const night = s.phase === 'night';
  const setup = Array<number>(ROLE_COUNT).fill(0);
  for (const r of s.roles) setup[r]!++;
  return {
    n: s.n,
    phase: s.phase,
    day: s.day,
    setup,
    alive: s.alive.slice(),
    gone: s.gone.slice(),
    roles: s.roles.map((r, i) => (over || (!s.alive[i] && s.settings.reveal) || s.known[i] ? r : -1)),
    seen: s.seen.slice(),
    asleep: night ? living(s).filter((i) => s.acted[i]).length : 0,
    turn: night && s.pass ? (living(s).find((i) => !s.acted[i]) ?? null) : null,
    nom: s.phase === 'day' ? s.nom.slice() : s.alive.map(() => -1),
    ready: s.phase === 'day' ? s.ready.slice() : s.alive.map(() => false),
    voted: s.phase === 'vote' ? s.votes.map((v) => v !== NONE) : s.alive.map(() => false),
    cands: s.phase === 'vote' ? s.cands.slice() : [],
    lastVotes: s.lastVotes ? s.lastVotes.slice() : null,
    lastOf: s.lastOf,
    majority: s.settings.rule === 'majority',
    hunter: s.phase === 'hunter' && s.hunter ? s.hunter.seat : null,
    news: s.news.slice(),
    timer: s.timer ? { n: s.timer.n, limitMs: s.timer.limitMs } : null,
    winner: s.winner,
    log: over ? trimLog(s.log) : null,
    nose: over ? [s.noseHit.slice(), s.noseAll.slice()] : null,
  };
}

/** Room for the story in the public view (24 KB in all). */
const LOG_MAX = 15_000;

/** Very long matches: older votes lose their details (who voted for whom), and the very oldest lines go. */
export function trimLog(log: LogEntry[]): LogEntry[] {
  const size = (x: unknown): number => JSON.stringify(x).length + 1;
  if (size(log) <= LOG_MAX) return log.slice();
  const out: LogEntry[] = [];
  let used = 2;
  for (let i = log.length - 1; i >= 0; i--) {
    let e = log[i]!;
    if (e.k === 'v' && used + size(e) > LOG_MAX * 0.7) e = { ...e, v: [] };
    used += size(e);
    if (used > LOG_MAX) break;
    out.unshift(e);
  }
  return out;
}

/** What a wolf's choice means for the hunt: the pack and their own house count as holding back. */
function aim(s: WWState, w: Seat): number {
  const p = s.picks[w]!;
  return p >= 0 && s.roles[p] === WOLF ? SKIP : p;
}

export function privateView(s: WWState, seat: Seat): WWPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over' || s.gone[seat]) return null;
  const r = s.roles[seat]!;
  // A hunter who has not shot yet must not see the roles first.
  if (!s.alive[seat]) return s.settings.deadSee && s.hunter?.seat !== seat ? { r, all: s.roles.slice() } : { r };
  const q: WWPriv = { r };
  const night = s.phase === 'night';
  if (night) {
    q.pick = s.picks[seat]!;
    q.done = s.acted[seat]!;
    q.last = s.lastPicks[seat]!;
  }
  if (s.phase === 'vote') q.vote = s.votes[seat]!;
  if (r === WOLF) {
    q.pack = range(s.n).filter((i) => s.roles[i] === WOLF);
    if (night) q.aims = q.pack.map((w) => (s.alive[w] ? aim(s, w) : NONE));
  }
  if (r === SEER) {
    q.checks = s.checks.map((c) => (c === NONE ? '-' : c === 1 ? 'w' : 'v')).join('');
    if (night) q.look = s.look;
  }
  if (r === HEALER && night) q.bar = s.lastProtect;
  return q;
}

const PHASES: Phase[] = ['roles', 'night', 'dawn', 'hunter', 'day', 'vote', 'verdict', 'over'];
const KINDS: EvKind[] = ['killed', 'peace', 'voted', 'novote', 'shot', 'noshot', 'left'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const isSeat = (x: unknown, n: number): x is Seat => isInt(x, -1, n - 1);

function parseLog(x: unknown, n: number): LogEntry[] | null {
  if (!Array.isArray(x) || x.length > 2000) return null;
  const out: LogEntry[] = [];
  for (const e of x) {
    if (!isObj(e) || !isInt(e.d, 0, 1000) || !isSeat(e.x, n)) return null;
    const { d, x: who } = e;
    if (e.k === 'n') {
      if (!isSeat(e.w, n) || !isSeat(e.g, n) || !isSeat(e.c, n) || typeof e.t !== 'boolean') return null;
      out.push({ k: 'n', d, w: e.w, g: e.g, c: e.c, x: who, t: e.t });
    } else if (e.k === 'v') {
      if (!choiceArr(e.v, n, null) || (e.v.length !== 0 && e.v.length !== n) || !isInt(e.of, 0, n)) return null;
      out.push({ k: 'v', d, v: e.v, of: e.of, x: who });
    } else if (e.k === 's') {
      if (!isInt(e.by, 0, n - 1)) return null;
      out.push({ k: 's', d, by: e.by, x: who });
    } else if (e.k === 'l' && typeof e.n === 'boolean') out.push({ k: 'l', d, x: who, n: e.n });
    else return null;
  }
  return out;
}
const choiceArr = (x: unknown, n: number, len: number | null): x is number[] => isIntArray(x, len, NONE, n - 1);

/** Validate an untrusted `{ pub, priv }`. */
export function parseView(x: unknown): WWView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100)) return null;
  const n = p.n;
  if (!PHASES.includes(p.phase as Phase) || !isInt(p.day, 0, 1000) || !isIntArray(p.setup, ROLE_COUNT, 0, n)) return null;
  if (!boolArr(p.alive, n) || !boolArr(p.gone, n) || !boolArr(p.seen, n) || !boolArr(p.ready, n) || !boolArr(p.voted, n)) return null;
  if (!isIntArray(p.roles, n, -1, ROLE_COUNT - 1) || !isIntArray(p.nom, n, -1, n - 1) || !isIntArray(p.cands, null, 0, n - 1) || p.cands.length > n) return null;
  if (!(p.lastVotes === null || choiceArr(p.lastVotes, n, n))) return null;
  if (!isInt(p.asleep, 0, n) || !(p.turn === null || isInt(p.turn, 0, n - 1)) || !isInt(p.lastOf, 0, n) || typeof p.majority !== 'boolean') return null;
  if (!(p.hunter === null || isInt(p.hunter, 0, n - 1))) return null;
  if (!Array.isArray(p.news) || p.news.length > 8) return null;
  const news: Ev[] = [];
  for (const e of p.news) {
    if (!isObj(e) || !KINDS.includes(e.k as EvKind) || !isInt(e.s, -1, n - 1) || !isInt(e.by, -1, n - 1) || !isInt(e.f, 0, FLAVORS - 1)) return null;
    news.push({ k: e.k as EvKind, s: e.s, by: e.by, f: e.f });
  }
  let timer: WWPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!(p.winner === null || p.winner === 'village' || p.winner === 'wolves')) return null;
  const log = p.log === null ? null : parseLog(p.log, n);
  if (p.log !== null && !log) return null;
  let nose: WWPub['nose'] = null;
  if (p.nose !== null) {
    if (!Array.isArray(p.nose) || p.nose.length !== 2 || !isIntArray(p.nose[0], n, 0, 1000) || !isIntArray(p.nose[1], n, 0, 1000)) return null;
    nose = [p.nose[0], p.nose[1]];
  }
  const pub: WWPub = {
    n,
    phase: p.phase as Phase,
    day: p.day,
    setup: p.setup,
    alive: p.alive,
    gone: p.gone,
    roles: p.roles,
    seen: p.seen,
    asleep: p.asleep,
    turn: p.turn as Seat | null,
    nom: p.nom,
    ready: p.ready,
    voted: p.voted,
    cands: p.cands,
    lastVotes: p.lastVotes as number[] | null,
    lastOf: p.lastOf,
    majority: p.majority,
    hunter: p.hunter as Seat | null,
    news,
    timer,
    winner: p.winner as WWPub['winner'],
    log,
    nose,
  };
  let priv: WWPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || !isInt(q.r, 0, ROLE_COUNT - 1)) return null;
    priv = { r: q.r };
    if (q.pack !== undefined) {
      if (!isIntArray(q.pack, null, 0, n - 1) || q.pack.length > n) return null;
      priv.pack = q.pack;
    }
    if (q.aims !== undefined) {
      if (!priv.pack || !choiceArr(q.aims, n, priv.pack.length)) return null;
      priv.aims = q.aims;
    }
    for (const k of ['pick', 'last', 'vote'] as const) {
      const v = q[k];
      if (v === undefined) continue;
      if (!isInt(v, NONE, n - 1)) return null;
      priv[k] = v;
    }
    if (q.done !== undefined) {
      if (typeof q.done !== 'boolean') return null;
      priv.done = q.done;
    }
    for (const k of ['look', 'bar'] as const) {
      const v = q[k];
      if (v === undefined) continue;
      if (!isSeat(v, n)) return null;
      priv[k] = v;
    }
    if (q.checks !== undefined) {
      if (typeof q.checks !== 'string' || q.checks.length !== n || !/^[-wv]*$/.test(q.checks)) return null;
      priv.checks = q.checks;
    }
    if (q.all !== undefined) {
      if (!isIntArray(q.all, n, 0, ROLE_COUNT - 1)) return null;
      priv.all = q.all;
    }
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const living = (s: WWState): Seat[] => range(s.n).filter((i) => s.alive[i]);
const livingWolves = (s: WWState): Seat[] => living(s).filter((i) => s.roles[i] === WOLF);

function setTimer(s: WWState, ms: number | null, now: number): Pick<WWState, 'tn' | 'timer'> {
  const tn = s.tn + 1;
  return { tn, timer: ms === null ? null : { n: tn, limitMs: ms, endsAt: now + ms } };
}

const NEWS_MAX = 8;

function addNews(s: WWState, k: EvKind, seat: Seat, by: Seat = -1): WWState {
  const news = [...s.news, { k, s: seat, by, f: s.tale % FLAVORS }];
  // Many people leaving must not push out what the narrator has to tell.
  while (news.length > NEWS_MAX) news.splice(Math.max(0, news.findIndex((e) => e.k === 'left')), 1);
  return { ...s, tale: s.tale + 1, news };
}

export function init(players: PlayerInfo[], settings: WWSettings, seed: number, now: number, mode: PlayMode = 'online'): WWState {
  const n = players.length;
  const st = parseSettings(settings);
  const rng = makeRng(seed >>> 0);
  const order = shuffle(range(n), rng);
  const roles = Array<number>(n).fill(VILLAGER);
  let k = 0;
  for (let w = wolfCount(n, st.wolves); w > 0; w--) roles[order[k++]!] = WOLF;
  for (const [on, role] of [[st.seer, SEER], [st.healer, HEALER], [st.hunter, HUNTER]] as const) if (on && k < n) roles[order[k++]!] = role;
  const pass = mode === 'pass';
  const tale = rng.int(FLAVORS);
  const base: WWState = {
    n,
    pass,
    settings: st,
    rng: rng.state(),
    phase: 'roles',
    day: 0,
    roles,
    alive: Array<boolean>(n).fill(true),
    gone: Array<boolean>(n).fill(false),
    seen: Array<boolean>(n).fill(false),
    picks: Array<number>(n).fill(NONE),
    acted: Array<boolean>(n).fill(false),
    lastPicks: Array<number>(n).fill(NONE),
    lastProtect: -1,
    look: -1,
    checks: Array<number>(n).fill(NONE),
    nom: Array<number>(n).fill(-1),
    ready: Array<boolean>(n).fill(false),
    votes: Array<number>(n).fill(NONE),
    cands: [],
    lastVotes: null,
    lastOf: 0,
    hunter: null,
    known: Array<boolean>(n).fill(false),
    noseHit: Array<number>(n).fill(0),
    noseAll: Array<number>(n).fill(0),
    log: [],
    tale,
    news: [],
    tn: 0,
    timer: null,
    winner: null,
  };
  return { ...base, ...setTimer(base, pass ? null : rolesMs(n), now) };
}

function winnerOf(s: WWState): WWState['winner'] {
  const wolves = livingWolves(s).length;
  const others = living(s).length - wolves;
  if (wolves === 0) return 'village';
  if (wolves >= others) return 'wolves';
  return null;
}

/** End the match if a side has won. */
function checkWin(s: WWState): WWState | null {
  const w = winnerOf(s);
  return w ? { ...s, phase: 'over', winner: w, timer: null, hunter: null } : null;
}

function startNight(s: WWState, now: number): WWState {
  const t: WWState = {
    ...s,
    phase: 'night',
    day: s.day + 1,
    picks: Array<number>(s.n).fill(NONE),
    lastPicks: s.picks,
    look: -1,
    acted: s.alive.map((a) => !a),
    hunter: null,
    // Whoever left before the first night is told at dawn.
    news: s.phase === 'roles' ? s.news : [],
  };
  return { ...t, ...setTimer(t, s.pass ? null : s.settings.nightSec * 1000, now) };
}

function startDay(s: WWState, now: number): WWState {
  const t: WWState = { ...s, phase: 'day', nom: Array<number>(s.n).fill(-1), ready: Array<boolean>(s.n).fill(false), hunter: null };
  return { ...t, ...setTimer(t, dayMs(living(s).length, s.settings.dayMin), now) };
}

/** Nobody can vote for themselves: whoever has no other candidate is not asked. */
function skipLonely(s: WWState): WWState {
  return { ...s, votes: s.votes.map((v, i) => (v === NONE && s.alive[i] && !s.cands.some((c) => c !== i) ? SKIP : v)) };
}

function startVote(s: WWState, now: number): WWState {
  const nominated = living(s).filter((i) => s.nom.some((v, j) => v === i && s.alive[j]));
  const t = skipLonely({ ...s, phase: 'vote', votes: Array<number>(s.n).fill(NONE), cands: nominated.length ? nominated : living(s) });
  return maybeEndVote({ ...t, ...setTimer(t, s.pass ? null : VOTE_MS, now) }, now);
}

function kill(s: WWState, seat: Seat): WWState {
  const alive = s.alive.slice();
  alive[seat] = false;
  return { ...s, alive };
}

/** A screen for everybody to read. With one shared phone nobody is hurried: it waits for a tap. */
function show(s: WWState, phase: 'dawn' | 'verdict', now: number): WWState {
  return { ...s, phase, ...setTimer(s, s.pass ? null : VERDICT_MS, now) };
}

function startHunter(s: WWState, now: number): WWState {
  const known = s.known.slice();
  known[s.hunter!.seat] = true;
  return { ...s, known, phase: 'hunter', ...setTimer(s, s.pass ? null : HUNTER_MS, now) };
}

/** Only a hunter who is still at the table can shoot, and only if there is somebody to shoot. */
const canShoot = (s: WWState, dead: Seat): boolean => s.roles[dead] === HUNTER && !s.gone[dead] && living(s).length > 0;

/** Who the pack hunts: the most chosen house. Holding back counts like a house; a tie is settled by chance, for a victim. */
function hunted(s: WWState): { victim: Seat; split: boolean; rng: number } {
  const wolves = livingWolves(s);
  const aims = range(s.n).map((i) => (wolves.includes(i) ? aim(s, i) : NONE));
  const t = tally(s.n, aims, wolves);
  const back = wolves.filter((w) => aims[w] === SKIP).length;
  const split = new Set(wolves.map((w) => aims[w]).filter((a) => a !== NONE)).size > 1;
  if (!t.leaders.length || back * 2 > wolves.length) return { victim: -1, split, rng: s.rng };
  if (t.leaders.length === 1) return { victim: t.leaders[0]!, split, rng: s.rng };
  const r = makeRng(s.rng);
  return { victim: t.leaders[r.int(t.leaders.length)]!, split, rng: r.state() };
}

/** Dawn: resolve the wolves' choice and the healer's protection. */
function resolveNight(s: WWState, now: number): WWState {
  const { victim, split, rng } = hunted(s);
  const healer = range(s.n).find((i) => s.roles[i] === HEALER && s.alive[i]);
  const p = healer === undefined ? NONE : s.picks[healer]!;
  const guard = p >= 0 && p !== s.lastProtect ? p : -1;
  const dies = victim >= 0 && s.alive[victim] === true && victim !== guard;
  const hunch = range(s.n).filter((i) => s.alive[i] && (s.roles[i] === VILLAGER || s.roles[i] === HUNTER) && s.picks[i]! >= 0 && s.picks[i] !== i);
  let t: WWState = {
    ...s,
    rng,
    timer: null,
    lastProtect: guard,
    noseAll: s.noseAll.map((v, i) => v + (hunch.includes(i) ? 1 : 0)),
    noseHit: s.noseHit.map((v, i) => v + (hunch.includes(i) && s.roles[s.picks[i]!] === WOLF ? 1 : 0)),
    log: [...s.log, { k: 'n', d: s.day, w: victim, g: guard, c: s.look, x: dies ? victim : -1, t: split }],
  };
  if (!dies) {
    t = addNews(t, 'peace', -1);
    return checkWin(t) ?? startDay(t, now);
  }
  t = addNews(kill(t, victim), 'killed', victim);
  if (canShoot(t, victim)) {
    t = { ...t, hunter: { seat: victim, then: 'day' } };
    return t.pass ? show(t, 'dawn', now) : startHunter(t, now);
  }
  return checkWin(t) ?? startDay(t, now);
}

function maybeEndNight(s: WWState, now: number): WWState {
  return s.phase === 'night' && living(s).every((i) => s.acted[i]) ? resolveNight(s, now) : s;
}

function resolveVote(s: WWState, now: number): WWState {
  const voters = living(s);
  const { top, leaders } = tally(s.n, s.votes, voters);
  const win = leaders.length === 1 && (s.settings.rule === 'plurality' || top * 2 > voters.length) ? leaders[0]! : -1;
  let t: WWState = { ...s, news: [], lastVotes: s.votes.slice(), lastOf: voters.length, cands: [], log: [...s.log, { k: 'v', d: s.day, v: s.votes.slice(), of: voters.length, x: win }] };
  if (win < 0) return show(addNews(t, 'novote', -1), 'verdict', now);
  t = addNews(kill(t, win), 'voted', win);
  if (canShoot(t, win)) t = { ...t, hunter: { seat: win, then: 'night' } };
  return (t.hunter ? null : checkWin(t)) ?? show(t, 'verdict', now);
}

function maybeEndVote(s: WWState, now: number): WWState {
  return s.phase === 'vote' && living(s).every((i) => s.votes[i] !== NONE) ? resolveVote(s, now) : s;
}

/** Leave the dawn or verdict screen. */
function goOn(s: WWState, now: number): WWState {
  if (s.hunter) return startHunter(s, now);
  return checkWin(s) ?? (s.phase === 'dawn' ? startDay(s, now) : startNight(s, now));
}

/** After the last shot (or a hunter who left): by night straight into the day, by day one more look at what happened. */
function afterShot(s: WWState, then: 'day' | 'night', now: number): WWState {
  const t: WWState = { ...s, hunter: null };
  return checkWin(t) ?? (then === 'day' ? startDay(t, now) : show(t, 'verdict', now));
}

function shoot(s: WWState, target: number, now: number): WWState {
  const h = s.hunter!;
  const t = target >= 0 ? addNews(kill(s, target), 'shot', target, h.seat) : addNews(s, 'noshot', -1, h.seat);
  return afterShot({ ...t, log: [...t.log, { k: 's', d: t.day, by: h.seat, x: target >= 0 ? target : -1 }] }, h.then, now);
}

function readyToVote(s: WWState): boolean {
  const lv = living(s);
  return lv.filter((i) => s.ready[i]).length * 2 > lv.length;
}

export function apply(s: WWState, seat: Seat, a: WWAction, now: number): WWState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const me = s.alive[seat];
  const validTarget = (x: number) => x >= 0 && x < s.n && s.alive[x]!;
  switch (a.t) {
    case 'seen': {
      if (s.phase !== 'roles' || s.seen[seat]) return null;
      const seen = s.seen.slice();
      seen[seat] = true;
      const t = { ...s, seen };
      return seen.every(Boolean) ? startNight(t, now) : t;
    }
    case 'night': {
      // No refusals that depend on the role (see the top of this file).
      if (s.phase !== 'night' || !me || s.acted[seat] || s.picks[seat] === a.target) return null;
      if (a.target !== SKIP && !validTarget(a.target)) return null;
      const picks = s.picks.slice();
      picks[seat] = a.target;
      const t: WWState = { ...s, picks };
      if (s.roles[seat] !== SEER || s.look >= 0 || a.target < 0 || a.target === seat) return t;
      const checks = s.checks.slice();
      checks[a.target] = s.roles[a.target] === WOLF ? 1 : 0;
      return { ...t, look: a.target, checks };
    }
    case 'done': {
      if (s.phase !== 'night' || !me || s.acted[seat] || s.picks[seat] === NONE) return null;
      const acted = s.acted.slice();
      acted[seat] = true;
      return maybeEndNight({ ...s, acted }, now);
    }
    case 'nominate': {
      if (s.phase !== 'day' || !me || a.target === seat || s.nom[seat] === a.target) return null;
      if (a.target !== -1 && !validTarget(a.target)) return null;
      const nom = s.nom.slice();
      nom[seat] = a.target;
      return { ...s, nom };
    }
    case 'ready': {
      if (s.phase !== 'day' || !me || s.ready[seat] === a.on) return null;
      // Pass & play: one phone, so "ready" from anyone starts the vote.
      if (s.pass && a.on) return startVote(s, now);
      const ready = s.ready.slice();
      ready[seat] = a.on;
      const t = { ...s, ready };
      return readyToVote(t) ? startVote(t, now) : t;
    }
    case 'vote': {
      if (s.phase !== 'vote' || !me || s.votes[seat] !== NONE) return null;
      if (a.target !== SKIP && (a.target === seat || !s.cands.includes(a.target) || !validTarget(a.target))) return null;
      const votes = s.votes.slice();
      votes[seat] = a.target;
      return maybeEndVote({ ...s, votes }, now);
    }
    case 'shoot': {
      if (s.phase !== 'hunter' || !s.hunter || s.hunter.seat !== seat) return null;
      if (a.target !== SKIP && (a.target === seat || !validTarget(a.target))) return null;
      return shoot(s, a.target, now);
    }
    case 'next':
      if ((s.phase !== 'verdict' && s.phase !== 'dawn') || !me) return null;
      return goOn(s, now);
  }
}

export function tick(s: WWState, now: number): WWState | null {
  if (!s.timer || now < s.timer.endsAt) return null;
  switch (s.phase) {
    case 'roles':
      return startNight({ ...s, seen: s.seen.map(() => true) }, now);
    case 'night':
      return resolveNight(s, now);
    case 'hunter':
      return shoot(s, SKIP, now);
    case 'day':
      // One shared phone: the bell rings, but the table starts the vote itself (it begins with handing the phone over).
      return s.pass ? { ...s, timer: null } : startVote(s, now);
    case 'vote':
      return resolveVote(s, now);
    case 'dawn':
    case 'verdict':
      return goOn(s, now);
    case 'over':
      return null;
  }
}

/** A player left for good: they die quietly (role revealed per setting), cannot shoot any more, and nothing waits for them. */
export function leave(s: WWState, seat: Seat, now: number): WWState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || s.phase === 'over') return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const wasAlive = s.alive[seat];
  let t: WWState = { ...kill(s, seat), gone, seen: s.seen.map((v, i) => v || i === seat) };
  if (wasAlive) t = { ...addNews(t, 'left', seat), log: [...t.log, { k: 'l', d: t.day, x: seat, n: t.phase === 'roles' || t.phase === 'night' }] };
  if (t.hunter?.seat === seat) {
    // The hunter is gone before the shot: on the verdict or dawn screen it just will not come, later the match goes on at once.
    return t.phase === 'hunter' ? afterShot(addNews(t, 'noshot', -1, seat), t.hunter.then, now) : { ...t, hunter: null };
  }
  if (t.hunter && livingWolves(t).length > 0 && living(t).length > 0) return t; // the shot may still change who wins
  if (t.hunter) t = { ...t, hunter: null };
  const over = checkWin(t);
  if (over) return over;
  switch (t.phase) {
    case 'roles':
      return t.seen.every(Boolean) ? startNight(t, now) : t;
    case 'night': {
      // Everybody who had chosen this player chooses again, whatever their role: only the pack's second choice would show.
      const again = t.picks.map((p, i) => p === seat && i !== seat);
      return maybeEndNight(
        {
          ...t,
          picks: t.picks.map((p, i) => (again[i] || i === seat ? NONE : p)),
          acted: t.acted.map((v, i) => i === seat || (v && !again[i])),
          look: t.look === seat ? -1 : t.look,
        },
        now,
      );
    }
    case 'day': {
      t = { ...t, nom: t.nom.map((v, i) => (v === seat || i === seat ? -1 : v)), ready: t.ready.map((v, i) => v && i !== seat) };
      return readyToVote(t) ? startVote(t, now) : t;
    }
    case 'vote': {
      const cands = t.cands.filter((c) => c !== seat);
      if (!cands.length) return startVote({ ...t, nom: t.nom.map(() => -1) }, now);
      const votes = t.votes.map((v, i) => (v === seat || i === seat ? NONE : v));
      return maybeEndVote(skipLonely({ ...t, cands, votes }), now);
    }
    default:
      return t;
  }
}

export function summary(p: WWPub): ViewSummary {
  const all = range(p.n).filter((i) => p.alive[i] && !p.gone[i]);
  let toAct: Seat[] = [];
  let passTo: Seat | null = null;
  let status = '';
  let turnText: string | undefined;
  switch (p.phase) {
    case 'roles':
      toAct = range(p.n).filter((i) => !p.seen[i] && !p.gone[i]);
      passTo = toAct[0] ?? null;
      status = 'Check your role';
      break;
    case 'night':
      // Everybody living, asleep or not: who is still busy is nobody's business.
      toAct = p.turn !== null ? [p.turn] : all;
      passTo = p.turn;
      status = `Night ${p.day}, ${p.asleep} of ${all.length} asleep`;
      break;
    case 'dawn':
      toAct = all;
      status = `Day ${p.day}, dawn`;
      break;
    case 'hunter':
      toAct = p.hunter !== null ? [p.hunter] : [];
      passTo = p.hunter;
      turnText = 'Your last shot!';
      status = 'The hunter takes aim';
      break;
    case 'day':
      toAct = all;
      status = `Day ${p.day}, time to talk`;
      break;
    case 'vote':
      toAct = all.filter((i) => !p.voted[i]);
      passTo = toAct[0] ?? null;
      status = `Day ${p.day}, the vote`;
      break;
    case 'verdict':
      toAct = all;
      status = `Day ${p.day}, the verdict`;
      break;
    case 'over':
      status = p.winner === 'village' ? 'The village wins' : 'The werewolves win';
      break;
  }
  const scores = p.alive.map((a, i) => (p.gone[i] ? 'left' : a ? '' : 'out'));
  return { toAct, passTo, status, scores, turnText, endMs: 7000, outcome: p.phase === 'over' ? outcome(p) : null };
}

const count = (k: number, one: string, many: string): string => `${k} ${k === 1 ? one : many}`;

/** Why it ended, in one line. */
function ending(p: WWPub): string {
  const last = p.news[p.news.length - 1]?.k;
  if (p.winner === 'village') {
    const how = last === 'shot' ? 'fell to the hunter\'s last arrow' : last === 'left' || last === 'noshot' ? 'left the village' : 'was banished';
    return `The last werewolf ${how}.`;
  }
  const living = range(p.n).filter((i) => p.alive[i]);
  const wolves = living.filter((i) => p.roles[i] === WOLF).length;
  const rest = living.length - wolves;
  if (rest === 0) return 'Only werewolves are left.';
  return `${count(wolves, 'werewolf', 'werewolves')} against ${count(rest, 'other', 'others')}: the village can no longer outvote the pack.`;
}

function outcome(p: WWPub): Outcome {
  const wolves = p.winner === 'wolves';
  const winners = range(p.n).filter((i) => !p.gone[i] && (p.roles[i] === WOLF) === wolves);
  return { winners, title: wolves ? 'The werewolves win' : 'The village wins', noRanking: true, text: ending(p) };
}

export const engine: GameEngine<WWState, WWAction, WWPub, WWPriv, WWSettings> = {
  init,
  parseAction,
  apply,
  tick,
  publicView,
  privateView,
  parseView,
  summary,
  leave,
  // No bots: social deduction is about reading people.
};
