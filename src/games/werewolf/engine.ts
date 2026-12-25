/**
 * WEREWOLF engine. The app is the narrator.
 *
 * Roles (ids): 0 villager, 1 werewolf, 2 seer, 3 healer, 4 hunter. Wolves know each other.
 *  - ROLES: everyone looks at their role privately.
 *  - NIGHT: EVERY living player has a night screen and must pick something then tap "done", so nobody can tell who
 *    has a power from the table or from summary.toAct. Wolves point at a victim (re-pointing is allowed; pointers are
 *    visible to the pack only); the seer learns one player's side; the healer protects one player (never the same one
 *    two nights running); villagers (and the hunter) just name a hunch or sleep. The night ends when every living
 *    player is done and more than half of the living pack agrees (pass & play: as soon as everyone is done), or when
 *    the night timer runs out (then the most-pointed target wins, ties broken at random).
 *  - DAWN/DAY: the narrator announces the night's death (or a quiet night). Discussion with a timer; players may
 *    nominate suspects and say "ready to vote" (more than half ready starts the vote early).
 *  - VOTE: everyone living votes for a candidate (the nominated players, or everyone if nobody was nominated) or
 *    skips. Majority rule (default): more than half of the living must agree. Plurality rule: the most votes wins.
 *    Ties never eliminate. The eliminated player's role is revealed (setting).
 *  - HUNTER (optional): when the hunter dies they take one living player down with them.
 *  - WIN: village when no wolves are left; wolves when wolves >= everyone else.
 * Pure and deterministic: seeded rng in the state, `now` passed in.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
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
  dayMin: 2 | 3 | 5;
  rule: 'majority' | 'plurality';
  /** Reveal an eliminated player's role. */
  reveal: boolean;
  /** Dead players see everyone's role. */
  deadSee: boolean;
  /** Read the narrator lines aloud on the host's phone. */
  narrate: boolean;
}

export const DEFAULT_SETTINGS: WWSettings = { wolves: 'auto', seer: true, healer: true, hunter: false, nightSec: 60, dayMin: 3, rule: 'majority', reveal: true, deadSee: false, narrate: false };

export function parseSettings(x: unknown): WWSettings {
  const o = isObj(x) ? x : {};
  const d = DEFAULT_SETTINGS;
  return {
    wolves: pick(o.wolves, ['auto', 1, 2, 3, 4] as const, d.wolves),
    seer: bool(o.seer, d.seer),
    healer: bool(o.healer, d.healer),
    hunter: bool(o.hunter, d.hunter),
    nightSec: pick(o.nightSec, [45, 60, 90] as const, d.nightSec),
    dayMin: pick(o.dayMin, [2, 3, 5] as const, d.dayMin),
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
export const VOTE_MS = 60_000;
export const HUNTER_MS = 30_000;
export const VERDICT_MS = 12_000;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'roles' | 'night' | 'hunter' | 'day' | 'vote' | 'verdict' | 'over';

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
/** Night: "just sleep" / "hold back"; vote: "skip"; hunter: "lower the bow". */
export const SKIP = -1;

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
  /** Healer's protection last night (-1 none). */
  lastProtect: number;
  /** Seer's results: [seat, 1 = wolf / 0 = not]. */
  checks: [number, number][];
  /** Day: nomination per seat (-1 none). */
  nom: number[];
  ready: boolean[];
  /** Vote: choice per seat (NONE / SKIP / seat). */
  votes: number[];
  cands: Seat[];
  /** Votes of the last finished vote (shown in the verdict). */
  lastVotes: number[] | null;
  hunter: { seat: Seat; then: 'day' | 'night' } | null;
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
  /** Night: who is done (everyone living must act: reveals nothing about powers). */
  acted: boolean[];
  nom: number[];
  ready: boolean[];
  /** Vote: who has voted (not for whom). */
  voted: boolean[];
  cands: Seat[];
  /** Last finished vote, per seat (NONE / SKIP / seat). */
  lastVotes: number[] | null;
  hunter: Seat | null;
  news: Ev[];
  timer: { n: number; limitMs: number } | null;
  winner: 'village' | 'wolves' | null;
}

export interface WWPriv {
  /** My role id. */
  r: number;
  /** Wolves: the whole pack (seats). */
  pack?: Seat[];
  /** Wolves at night: each pack member's current pointer (NONE / SKIP / seat), same order as pack. */
  aims?: number[];
  /** Night: my own pick (NONE / SKIP / seat). */
  pick?: number;
  /** Seer: results so far, [seat, 1 wolf / 0 not]. */
  checks?: [number, number][];
  /** Healer: who I protected last night (-1 none; cannot repeat). */
  last?: number;
  /** Dead with "dead see all roles": every role. */
  all?: number[];
}

export type WWView = PartyView<WWPub, WWPriv>;

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export function publicView(s: WWState): WWPub {
  const over = s.phase === 'over';
  const setup = Array<number>(ROLE_COUNT).fill(0);
  for (const r of s.roles) setup[r]!++;
  return {
    n: s.n,
    phase: s.phase,
    day: s.day,
    setup,
    alive: s.alive.slice(),
    gone: s.gone.slice(),
    roles: s.roles.map((r, i) => (over || (!s.alive[i] && s.settings.reveal) || (s.hunter?.seat === i) ? r : -1)),
    seen: s.seen.slice(),
    acted: s.phase === 'night' ? s.acted.slice() : s.alive.map(() => false),
    nom: s.phase === 'day' ? s.nom.slice() : s.alive.map(() => -1),
    ready: s.phase === 'day' ? s.ready.slice() : s.alive.map(() => false),
    voted: s.phase === 'vote' ? s.votes.map((v) => v !== NONE) : s.alive.map(() => false),
    cands: s.phase === 'vote' ? s.cands.slice() : [],
    lastVotes: s.lastVotes ? s.lastVotes.slice() : null,
    hunter: s.phase === 'hunter' && s.hunter ? s.hunter.seat : null,
    news: s.news.slice(),
    timer: s.timer ? { n: s.timer.n, limitMs: s.timer.limitMs } : null,
    winner: s.winner,
  };
}

export function privateView(s: WWState, seat: Seat): WWPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over' || s.gone[seat]) return null;
  const r = s.roles[seat]!;
  if (!s.alive[seat]) return s.settings.deadSee ? { r, all: s.roles.slice() } : { r };
  const q: WWPriv = { r };
  if (r === WOLF) {
    q.pack = range(s.n).filter((i) => s.roles[i] === WOLF);
    if (s.phase === 'night') q.aims = q.pack.map((w) => (s.alive[w] ? s.picks[w]! : NONE));
  }
  if (s.phase === 'night') q.pick = s.picks[seat]!;
  if (r === SEER) q.checks = s.checks.map((c) => [c[0], c[1]]);
  if (r === HEALER) q.last = s.lastProtect;
  return q;
}

const PHASES: Phase[] = ['roles', 'night', 'hunter', 'day', 'vote', 'verdict', 'over'];
const KINDS: EvKind[] = ['killed', 'peace', 'voted', 'novote', 'shot', 'noshot', 'left'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const choiceArr = (x: unknown, n: number, len: number | null): x is number[] => isIntArray(x, len, NONE, n - 1);

/** Validate an untrusted `{ pub, priv }`. */
export function parseView(x: unknown): WWView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100)) return null;
  const n = p.n;
  if (!PHASES.includes(p.phase as Phase) || !isInt(p.day, 0, 1000) || !isIntArray(p.setup, ROLE_COUNT, 0, n)) return null;
  if (!boolArr(p.alive, n) || !boolArr(p.gone, n) || !boolArr(p.seen, n) || !boolArr(p.acted, n) || !boolArr(p.ready, n) || !boolArr(p.voted, n)) return null;
  if (!isIntArray(p.roles, n, -1, ROLE_COUNT - 1) || !isIntArray(p.nom, n, -1, n - 1) || !isIntArray(p.cands, null, 0, n - 1) || p.cands.length > n) return null;
  if (!(p.lastVotes === null || choiceArr(p.lastVotes, n, n))) return null;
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
  const pub: WWPub = {
    n,
    phase: p.phase as Phase,
    day: p.day,
    setup: p.setup,
    alive: p.alive,
    gone: p.gone,
    roles: p.roles,
    seen: p.seen,
    acted: p.acted,
    nom: p.nom,
    ready: p.ready,
    voted: p.voted,
    cands: p.cands,
    lastVotes: p.lastVotes as number[] | null,
    hunter: p.hunter as Seat | null,
    news,
    timer,
    winner: p.winner as WWPub['winner'],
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
    if (q.pick !== undefined) {
      if (!isInt(q.pick, NONE, n - 1)) return null;
      priv.pick = q.pick;
    }
    if (q.checks !== undefined) {
      if (!Array.isArray(q.checks) || q.checks.length > 200 || !q.checks.every((c) => Array.isArray(c) && c.length === 2 && isInt(c[0], 0, n - 1) && isInt(c[1], 0, 1))) return null;
      priv.checks = (q.checks as [number, number][]).map((c) => [c[0], c[1]]);
    }
    if (q.last !== undefined) {
      if (!isInt(q.last, -1, n - 1)) return null;
      priv.last = q.last;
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

function flavor(s: WWState): { f: number; rng: number } {
  const r = makeRng(s.rng);
  return { f: r.int(FLAVORS), rng: r.state() };
}

function addNews(s: WWState, k: EvKind, seat: Seat, by: Seat = -1): WWState {
  const { f, rng } = flavor(s);
  return { ...s, rng, news: [...s.news, { k, s: seat, by, f }].slice(-8) };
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
    lastProtect: -1,
    checks: [],
    nom: Array<number>(n).fill(-1),
    ready: Array<boolean>(n).fill(false),
    votes: Array<number>(n).fill(NONE),
    cands: [],
    lastVotes: null,
    hunter: null,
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
  const t: WWState = { ...s, phase: 'night', day: s.day + 1, picks: Array<number>(s.n).fill(NONE), acted: s.alive.map((a) => !a), hunter: null };
  return { ...t, ...setTimer(t, s.pass ? null : s.settings.nightSec * 1000, now) };
}

function startDay(s: WWState, now: number): WWState {
  const t: WWState = { ...s, phase: 'day', nom: Array<number>(s.n).fill(-1), ready: Array<boolean>(s.n).fill(false), hunter: null };
  return { ...t, ...setTimer(t, s.settings.dayMin * 60_000, now) };
}

function startVote(s: WWState, now: number): WWState {
  const nominated = living(s).filter((i) => s.nom.some((v, j) => v === i && s.alive[j]));
  const t: WWState = { ...s, phase: 'vote', votes: Array<number>(s.n).fill(NONE), cands: nominated.length ? nominated : living(s) };
  return { ...t, ...setTimer(t, s.pass ? null : VOTE_MS, now) };
}

function kill(s: WWState, seat: Seat): WWState {
  const alive = s.alive.slice();
  alive[seat] = false;
  return { ...s, alive };
}

/** After deaths: the hunter shoots first, then a win check, then `then`. */
function afterDeath(s: WWState, dead: Seat | null, then: 'day' | 'night', now: number): WWState {
  if (dead !== null && s.roles[dead] === HUNTER && living(s).length > 0) {
    const t: WWState = { ...s, phase: 'hunter', hunter: { seat: dead, then } };
    return { ...t, ...setTimer(t, HUNTER_MS, now) };
  }
  return checkWin(s) ?? (then === 'day' ? startDay(s, now) : startNight(s, now));
}

/** The pack's agreed target: a choice (seat or SKIP) held by more than half of the living wolves, else undefined. */
function packAgreement(s: WWState): number | undefined {
  const wolves = livingWolves(s);
  const tally = new Map<number, number>();
  for (const w of wolves) {
    const p = s.picks[w]!;
    if (p !== NONE) tally.set(p, (tally.get(p) ?? 0) + 1);
  }
  for (const [c, k] of tally) if (k * 2 > wolves.length) return c;
  return undefined;
}

/** Dawn: resolve the wolves' choice and the healer's protection. */
function resolveNight(s: WWState, now: number): WWState {
  let t: WWState = { ...s, news: [], timer: null };
  let victim = packAgreement(t);
  if (victim === undefined) {
    const tally = new Map<number, number>();
    for (const w of livingWolves(t)) {
      const p = t.picks[w]!;
      if (p >= 0) tally.set(p, (tally.get(p) ?? 0) + 1);
    }
    const top = Math.max(0, ...tally.values());
    const leaders = [...tally].filter(([, k]) => k === top && top > 0).map(([c]) => c).sort((a, b) => a - b);
    if (leaders.length) {
      const r = makeRng(t.rng);
      victim = leaders[r.int(leaders.length)]!;
      t = { ...t, rng: r.state() };
    } else victim = SKIP;
  }
  const healer = range(t.n).find((i) => t.roles[i] === HEALER && t.alive[i]);
  const prot = healer !== undefined && t.picks[healer]! >= 0 ? t.picks[healer]! : -1;
  t = { ...t, lastProtect: prot };
  if (victim >= 0 && t.alive[victim] && victim !== prot) {
    t = addNews(kill(t, victim), 'killed', victim);
    return afterDeath(t, victim, 'day', now);
  }
  t = addNews(t, 'peace', -1);
  return checkWin(t) ?? startDay(t, now);
}

function maybeEndNight(s: WWState, now: number): WWState {
  if (s.phase !== 'night' || !living(s).every((i) => s.acted[i])) return s;
  if (!s.pass && packAgreement(s) === undefined) return s; // the pack is split: wait for agreement or the timer
  return resolveNight(s, now);
}

function resolveVote(s: WWState, now: number): WWState {
  const voters = living(s);
  const tally = Array<number>(s.n).fill(0);
  for (const v of voters) if (s.votes[v]! >= 0) tally[s.votes[v]!]!++;
  const top = Math.max(...tally);
  const leaders = range(s.n).filter((i) => tally[i] === top);
  const win = top > 0 && leaders.length === 1 && (s.settings.rule === 'plurality' || top * 2 > voters.length) ? leaders[0]! : null;
  let t: WWState = { ...s, news: [], lastVotes: s.votes.slice(), cands: [] };
  if (win === null) {
    t = addNews(t, 'novote', -1);
    return { ...t, phase: 'verdict', ...setTimer(t, VERDICT_MS, now) };
  }
  t = addNews(kill(t, win), 'voted', win);
  if (t.roles[win] !== HUNTER) {
    const over = checkWin(t);
    if (over) return over;
  }
  return { ...t, phase: 'verdict', ...setTimer(t, VERDICT_MS, now) };
}

function maybeEndVote(s: WWState, now: number): WWState {
  return s.phase === 'vote' && living(s).every((i) => s.votes[i] !== NONE) ? resolveVote(s, now) : s;
}

function afterVerdict(s: WWState, now: number): WWState {
  const v = s.news.find((e) => e.k === 'voted');
  return afterDeath(s, v ? v.s : null, 'night', now);
}

function shoot(s: WWState, target: number, now: number): WWState {
  const h = s.hunter!;
  let t = target >= 0 ? addNews(kill(s, target), 'shot', target, h.seat) : addNews(s, 'noshot', -1, h.seat);
  t = { ...t, hunter: null };
  return checkWin(t) ?? (h.then === 'day' ? startDay(t, now) : startNight(t, now));
}

function readyToVote(s: WWState): boolean {
  const lv = living(s);
  return lv.filter((i) => s.ready[i]).length * 2 > lv.length;
}

export function apply(s: WWState, seat: Seat, a: WWAction, now: number): WWState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const me = s.alive[seat];
  const role = s.roles[seat]!;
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
      if (s.phase !== 'night' || !me) return null;
      const cur = s.picks[seat]!;
      if (a.target !== SKIP && !validTarget(a.target)) return null;
      if (role === WOLF) {
        // Wolves may re-point all night (online); they never target the pack.
        if (a.target >= 0 && s.roles[a.target] === WOLF) return null;
        if (cur === a.target || (s.pass && s.acted[seat])) return null;
      } else {
        if (cur !== NONE) return null; // one choice per night
        if (a.target === seat && role !== HEALER) return null;
        if (role === HEALER && a.target >= 0 && a.target === s.lastProtect) return null;
      }
      const picks = s.picks.slice();
      picks[seat] = a.target;
      let t: WWState = { ...s, picks };
      if (role === SEER && a.target >= 0) t = { ...t, checks: [...s.checks, [a.target, s.roles[a.target] === WOLF ? 1 : 0]] };
      return maybeEndNight(t, now);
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
      if (s.phase !== 'verdict' || !me) return null;
      return afterVerdict(s, now);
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
      return startVote(s, now);
    case 'vote':
      return resolveVote(s, now);
    case 'verdict':
      return afterVerdict(s, now);
    case 'over':
      return null;
  }
}

/** A player left for good: they die quietly (role revealed per setting) and nothing waits on them. */
export function leave(s: WWState, seat: Seat, now: number): WWState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || s.phase === 'over') return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const wasAlive = s.alive[seat];
  let t: WWState = { ...kill(s, seat), gone, seen: s.seen.map((v, i) => v || i === seat) };
  if (wasAlive) t = addNews(t, 'left', seat);
  if (t.phase === 'hunter' && t.hunter) {
    if (t.hunter.seat === seat) return shoot(t, SKIP, now);
    return t; // win check after the shot
  }
  if (t.phase === 'verdict') return t;
  const over = checkWin(t);
  if (over) return over;
  switch (t.phase) {
    case 'roles':
      return t.seen.every(Boolean) ? startNight(t, now) : t;
    case 'night':
      return maybeEndNight({ ...t, acted: t.acted.map((v, i) => v || i === seat) }, now);
    case 'day':
      return readyToVote(t) ? startVote(t, now) : t;
    case 'vote': {
      const cands = t.cands.filter((c) => c !== seat);
      const votes = t.votes.map((v, i) => (v === seat && i !== seat ? NONE : v));
      if (!cands.length) return startVote({ ...t, nom: t.nom.map(() => -1) }, now);
      return maybeEndVote({ ...t, cands, votes }, now);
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
  switch (p.phase) {
    case 'roles':
      toAct = range(p.n).filter((i) => !p.seen[i] && !p.gone[i]);
      passTo = toAct[0] ?? null;
      status = 'Check your role';
      break;
    case 'night':
      toAct = all.filter((i) => !p.acted[i]);
      passTo = toAct[0] ?? null;
      status = `Night ${p.day} · the village sleeps`;
      break;
    case 'hunter':
      toAct = p.hunter !== null ? [p.hunter] : [];
      status = 'The hunter takes aim';
      break;
    case 'day':
      toAct = all;
      status = `Day ${p.day} · discuss`;
      break;
    case 'vote':
      toAct = all.filter((i) => !p.voted[i]);
      passTo = toAct[0] ?? null;
      status = `Day ${p.day} · vote`;
      break;
    case 'verdict':
      toAct = all;
      status = `Day ${p.day} · verdict`;
      break;
    case 'over':
      status = p.winner === 'village' ? 'The village wins' : 'The werewolves win';
      break;
  }
  const scores = p.alive.map((a, i) => (p.gone[i] ? 'left' : a ? '' : '💀'));
  return { toAct, passTo, status, scores, endMs: 6000, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: WWPub): Outcome {
  const wolves = p.winner === 'wolves';
  const winners = range(p.n).filter((i) => (p.roles[i] === WOLF) === wolves);
  return { winners, title: wolves ? 'The werewolves win' : 'The village wins', noRanking: true, text: wolves ? 'The werewolves outnumber the village.' : 'Every werewolf has been found.' };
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
