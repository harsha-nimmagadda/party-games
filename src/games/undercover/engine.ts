/**
 * UNDERCOVER engine (REFERENCE GAME: copy this structure).
 *
 * Everyone except the spy (or spies) learns the same secret location plus a personal role; spies only learn that
 * they are spies (and who their fellow spies are). Players chat / talk and question each other.
 *  - Any player may ACCUSE someone once per round: the clock pauses and everyone except the accused votes yes/no.
 *    Unanimous yes reveals the accused: a spy -> the town wins the round; not a spy -> the spies win.
 *    Any "no" (or the vote timing out) -> the vote fails and the clock resumes.
 *  - A spy may at any time (outside a vote) stop the round and GUESS the location: right -> spies win, wrong -> town.
 *  - When the clock runs out there is a FINAL VOTE: everyone picks a suspect; if the single most-voted player is a
 *    spy the town wins, otherwise the spies win.
 * Scores over N rounds: town win = +1 per town player (+1 extra for a successful accuser);
 * spies win = +2 per spy (+2 extra for a spy who guessed the location).
 *
 * Pure and deterministic: no DOM, no Math.random (seeded rng in the state), no Date.now (`now` is passed in).
 * Views: publicView (everyone) + privateView (your role) are split; after a round the result reveals the location
 * and the spies, so nothing secret is left in the public view once the match is over.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { isInt, isIntArray, isObj, pick } from '../util';
import { LOCATIONS } from './locations';

// ---- settings ---------------------------------------------------------------------------------

export interface UCSettings {
  /** Discussion clock per round. */
  minutes: 5 | 8 | 10;
  rounds: 3 | 5 | 7;
  /** Number of spies, or 'auto' (1 up to 10 players, 2 up to 20, else 3). Capped by player count. */
  spies: 'auto' | 1 | 2 | 3;
}

export const DEFAULT_SETTINGS: UCSettings = { minutes: 8, rounds: 5, spies: 'auto' };

export function parseSettings(x: unknown): UCSettings {
  const o = isObj(x) ? x : {};
  return {
    minutes: pick(o.minutes, [5, 8, 10] as const, DEFAULT_SETTINGS.minutes),
    rounds: pick(o.rounds, [3, 5, 7] as const, DEFAULT_SETTINGS.rounds),
    spies: pick(o.spies, ['auto', 1, 2, 3] as const, 'auto'),
  };
}

/** How many spies a round with `n` players gets. Never more than a third of the table (at least 1). */
export function spyCount(n: number, s: UCSettings['spies']): number {
  const want = s === 'auto' ? (n <= 10 ? 1 : n <= 20 ? 2 : 3) : s;
  return Math.max(1, Math.min(want, Math.floor(n / 3)));
}

// ---- timings ----------------------------------------------------------------------------------

export const VOTE_MS = 30_000;
export const FINAL_MS = 45_000;
export const RESULT_MS = 15_000;
/** Time to look at your role before the clock starts anyway (absent players must not stall the room). */
export const revealMs = (n: number): number => 20_000 + 8_000 * n;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'reveal' | 'talk' | 'vote' | 'final' | 'result' | 'over';

export type ResultKind = 'caught' | 'wrongAccuse' | 'spyGuessed' | 'spyMissed' | 'finalCaught' | 'finalMissed' | 'spiesLeft';

export interface RoundResult {
  kind: ResultKind;
  /** The location and the spies of the round (revealed). */
  loc: number;
  spies: Seat[];
  /** Accused / most-voted player, or the guessing spy. */
  who: Seat | null;
  /** The accuser (accusations only). */
  by: Seat | null;
  /** The spy's guess (guesses only). */
  guess: number | null;
  /** True if the town won the round. */
  townWins: boolean;
  /** Points gained this round per seat. */
  delta: number[];
}

/** Outcome of the last failed accusation (shown during talk). */
export interface FailedVote {
  by: Seat;
  target: Seat;
  yes: Seat[];
  no: Seat[];
}

export interface Clock {
  /** Counter that changes whenever the countdown (re)starts (views carry no clock). */
  n: number;
  /** Length of the running countdown, ms. */
  limitMs: number;
  /** Host time when it ends (state only, never in views). null while paused. */
  endsAt: number | null;
  /** Talk clock left while an accusation pauses it. */
  leftMs: number | null;
}

export interface UCState {
  n: number;
  /** Pass & play: the role reveal has no timeout (the phone goes round). */
  pass: boolean;
  settings: UCSettings;
  rng: number;
  round: number;
  phase: Phase;
  loc: number;
  spies: Seat[];
  /** Role index per seat (-1 for spies). */
  roles: number[];
  /** Reveal phase: who confirmed seeing their role. */
  seen: boolean[];
  clock: Clock;
  /** Second clock for votes / final vote / result screen. */
  sub: Clock | null;
  /** Running accusation. votes: null = not yet, true/false. */
  accuse: { by: Seat; target: Seat; votes: (boolean | null)[] } | null;
  /** Who already used their accusation this round. */
  accused: boolean[];
  lastVote: FailedVote | null;
  /** Final vote: suspect per seat (-1 = not voted). */
  final: number[] | null;
  result: RoundResult | null;
  scores: number[];
  gone: boolean[];
  usedLocs: number[];
}

// ---- actions ----------------------------------------------------------------------------------

export type UCAction =
  | { t: 'seen' }
  | { t: 'accuse'; target: Seat }
  | { t: 'vote'; yes: boolean }
  | { t: 'guess'; loc: number }
  | { t: 'final'; target: Seat }
  | { t: 'next' };

export function parseAction(x: unknown): UCAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'seen':
    case 'next':
      return { t: x.t };
    case 'accuse':
    case 'final':
      return isInt(x.target, 0, 99) ? { t: x.t, target: x.target } : null;
    case 'vote':
      return typeof x.yes === 'boolean' ? { t: 'vote', yes: x.yes } : null;
    case 'guess':
      return isInt(x.loc, 0, LOCATIONS.length - 1) ? { t: 'guess', loc: x.loc } : null;
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

/** Public view: never contains the location, the roles or the spies until a round's result reveals them. */
export interface UCPub {
  n: number;
  round: number;
  rounds: number;
  phase: Phase;
  spyCount: number;
  seen: boolean[];
  /** Countdown of the current phase (reveal, talk, vote, final, result): counter + length (see src/party/countdown.ts). */
  timer: { n: number; limitMs: number } | null;
  /** During an accusation vote: ms left on the paused talk clock. */
  talkLeft: number | null;
  accuse: { by: Seat; target: Seat; voted: boolean[] } | null;
  accused: boolean[];
  lastVote: FailedVote | null;
  /** Final vote: who has voted (not for whom). */
  finalVoted: boolean[] | null;
  /** Revealed result of the round (result / over phases). */
  result: RoundResult | null;
  scores: number[];
  gone: boolean[];
}

/** Private view: tiny (big rooms seal it per player; budget 300 bytes). Indices into LOCATIONS / roles. */
export type UCPriv = { spy: true; fellow: Seat[] } | { spy: false; loc: number; role: number };

export type UCView = PartyView<UCPub, UCPriv>;

export function publicView(s: UCState): UCPub {
  const clk = s.phase === 'talk' || (s.phase === 'reveal' && !s.pass) ? s.clock : s.sub;
  return {
    n: s.n,
    round: s.round,
    rounds: s.settings.rounds,
    phase: s.phase,
    spyCount: s.spies.length,
    seen: s.seen.slice(),
    timer: clk ? { n: clk.n, limitMs: clk.limitMs } : null,
    talkLeft: s.phase === 'vote' ? s.clock.leftMs : null,
    accuse: s.accuse ? { by: s.accuse.by, target: s.accuse.target, voted: s.accuse.votes.map((v) => v !== null) } : null,
    accused: s.accused.slice(),
    lastVote: s.lastVote,
    finalVoted: s.final ? s.final.map((v) => v >= 0) : null,
    result: s.result,
    scores: s.scores.slice(),
    gone: s.gone.slice(),
  };
}

export function privateView(s: UCState, seat: Seat): UCPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over') return null;
  if (s.spies.includes(seat)) return { spy: true, fellow: s.spies.filter((x) => x !== seat) };
  return { spy: false, loc: s.loc, role: s.roles[seat] ?? 0 };
}

const PHASES: Phase[] = ['reveal', 'talk', 'vote', 'final', 'result', 'over'];
const KINDS: ResultKind[] = ['caught', 'wrongAccuse', 'spyGuessed', 'spyMissed', 'finalCaught', 'finalMissed', 'spiesLeft'];

const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const seatOrNull = (x: unknown, n: number): x is Seat | null => x === null || isInt(x, 0, n - 1);

function parseResult(x: unknown, n: number): RoundResult | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || !KINDS.includes(x.kind as ResultKind) || !isInt(x.loc, 0, LOCATIONS.length - 1) || !isIntArray(x.spies, null, 0, n - 1) || x.spies.length > 3) return undefined;
  if (!seatOrNull(x.who, n) || !seatOrNull(x.by, n) || !(x.guess === null || isInt(x.guess, 0, LOCATIONS.length - 1)) || typeof x.townWins !== 'boolean') return undefined;
  if (!isIntArray(x.delta, n, -100, 100)) return undefined;
  return { kind: x.kind as ResultKind, loc: x.loc, spies: x.spies, who: x.who, by: x.by, guess: x.guess as number | null, townWins: x.townWins, delta: x.delta };
}

/** Validate an untrusted `{ pub, priv }`. Every field is checked; anything off -> null. */
export function parseView(x: unknown): UCView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100)) return null;
  const n = p.n;
  if (!isInt(p.round, 1, 7) || !isInt(p.rounds, 1, 7) || !PHASES.includes(p.phase as Phase) || !isInt(p.spyCount, 1, 3)) return null;
  if (!boolArr(p.seen, n) || !boolArr(p.accused, n) || !boolArr(p.gone, n) || !isIntArray(p.scores, n, -1000, 1000)) return null;
  let timer: UCPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!(p.talkLeft === null || isInt(p.talkLeft, 0, 3_600_000))) return null;
  let accuse: UCPub['accuse'] = null;
  if (p.accuse !== null) {
    const a = p.accuse;
    if (!isObj(a) || !isInt(a.by, 0, n - 1) || !isInt(a.target, 0, n - 1) || !boolArr(a.voted, n)) return null;
    accuse = { by: a.by, target: a.target, voted: a.voted };
  }
  let lastVote: FailedVote | null = null;
  if (p.lastVote !== null) {
    const v = p.lastVote;
    if (!isObj(v) || !isInt(v.by, 0, n - 1) || !isInt(v.target, 0, n - 1) || !isIntArray(v.yes, null, 0, n - 1) || !isIntArray(v.no, null, 0, n - 1)) return null;
    lastVote = { by: v.by, target: v.target, yes: v.yes, no: v.no };
  }
  if (!(p.finalVoted === null || boolArr(p.finalVoted, n))) return null;
  const result = parseResult(p.result, n);
  if (result === undefined) return null;
  const pub: UCPub = {
    n,
    round: p.round,
    rounds: p.rounds,
    phase: p.phase as Phase,
    spyCount: p.spyCount,
    seen: p.seen,
    timer,
    talkLeft: p.talkLeft as number | null,
    accuse,
    accused: p.accused,
    lastVote,
    finalVoted: p.finalVoted as boolean[] | null,
    result,
    scores: p.scores,
    gone: p.gone,
  };
  let priv: UCPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || typeof q.spy !== 'boolean') return null;
    if (q.spy) {
      if (!isIntArray(q.fellow, null, 0, n - 1) || q.fellow.length > 2) return null;
      priv = { spy: true, fellow: q.fellow };
    } else {
      if (!isInt(q.loc, 0, LOCATIONS.length - 1) || !isInt(q.role, 0, 5)) return null;
      priv = { spy: false, loc: q.loc, role: q.role };
    }
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const live = (s: UCState): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i]);

/** Deal a new round: pick location (no repeats until all are used), spies and roles. */
function deal(s: UCState, round: number, now: number): UCState {
  const rng = makeRng(s.rng);
  let used = s.usedLocs.length >= LOCATIONS.length ? [] : s.usedLocs;
  const free = LOCATIONS.map((_, i) => i).filter((i) => !used.includes(i));
  const loc = free[rng.int(free.length)]!;
  used = [...used, loc];
  const seats = live(s);
  const k = Math.min(spyCount(s.n, s.settings.spies), Math.max(1, Math.floor(seats.length / 3)));
  const spies = shuffle(seats, rng).slice(0, k).sort((a, b) => a - b);
  // Roles: shuffle the location's roles and hand them out round-robin (duplicates only with > 6 players).
  const order = shuffle([0, 1, 2, 3, 4, 5], rng);
  let r = 0;
  const roles = Array.from({ length: s.n }, (_, i) => (spies.includes(i) ? -1 : order[r++ % order.length]!));
  const limit = s.pass ? 0 : revealMs(seats.length);
  return {
    ...s,
    rng: rng.state(),
    round,
    phase: 'reveal',
    loc,
    spies,
    roles,
    seen: s.gone.slice(),
    clock: { n: s.clock.n + 1, limitMs: limit, endsAt: s.pass ? null : now + limit, leftMs: null },
    sub: null,
    accuse: null,
    accused: Array<boolean>(s.n).fill(false),
    lastVote: null,
    final: null,
    result: null,
    usedLocs: used,
  };
}

export function init(players: PlayerInfo[], settings: UCSettings, seed: number, now: number, mode: PlayMode = 'online'): UCState {
  const n = players.length;
  const base: UCState = {
    n,
    pass: mode === 'pass',
    settings: parseSettings(settings),
    rng: seed >>> 0,
    round: 0,
    phase: 'reveal',
    loc: 0,
    spies: [],
    roles: [],
    seen: [],
    clock: { n: 0, limitMs: 0, endsAt: null, leftMs: null },
    sub: null,
    accuse: null,
    accused: [],
    lastVote: null,
    final: null,
    result: null,
    scores: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
    usedLocs: [],
  };
  return deal(base, 1, now);
}

function startTalk(s: UCState, now: number): UCState {
  const ms = s.settings.minutes * 60_000;
  return { ...s, phase: 'talk', clock: { n: s.clock.n + 1, limitMs: ms, endsAt: now + ms, leftMs: null }, sub: null };
}

/** End the round with a result and show it. */
function finishRound(s: UCState, kind: ResultKind, now: number, who: Seat | null, by: Seat | null, guess: number | null): UCState {
  const townWins = kind === 'caught' || kind === 'spyMissed' || kind === 'finalCaught';
  const delta = Array<number>(s.n).fill(0);
  if (kind !== 'spiesLeft') {
    for (let i = 0; i < s.n; i++) {
      if (s.gone[i]) continue;
      const spy = s.spies.includes(i);
      if (townWins && !spy) delta[i] = 1 + (kind === 'caught' && i === by ? 1 : 0);
      if (!townWins && spy) delta[i] = 2 + (kind === 'spyGuessed' && i === who ? 2 : 0);
    }
  }
  const result: RoundResult = { kind, loc: s.loc, spies: s.spies.slice(), who, by, guess, townWins, delta };
  const n = s.clock.n + 1;
  return {
    ...s,
    phase: 'result',
    result,
    accuse: null,
    final: null,
    scores: s.scores.map((v, i) => v + delta[i]!),
    clock: { ...s.clock, n, endsAt: null, leftMs: null },
    sub: { n, limitMs: RESULT_MS, endsAt: now + RESULT_MS, leftMs: null },
  };
}

function nextRound(s: UCState, now: number): UCState {
  if (s.round >= s.settings.rounds) return { ...s, phase: 'over', sub: null };
  return deal(s, s.round + 1, now);
}

/** Resolve the accusation if every eligible voter has voted (or `force` on timeout: missing votes count as no). */
function resolveVote(s: UCState, now: number, force: boolean): UCState | null {
  const a = s.accuse;
  if (!a) return null;
  const voters = live(s).filter((i) => i !== a.target);
  const missing = voters.filter((i) => a.votes[i] === null);
  if (missing.length && !force) return s;
  const yes = voters.filter((i) => a.votes[i] === true);
  if (yes.length === voters.length && voters.length > 0) return finishRound(s, s.spies.includes(a.target) ? 'caught' : 'wrongAccuse', now, a.target, a.by, null);
  // Failed: back to talk, resume the clock with what was left.
  const left = s.clock.leftMs ?? 0;
  const no = voters.filter((i) => a.votes[i] !== true);
  return { ...s, phase: 'talk', accuse: null, sub: null, lastVote: { by: a.by, target: a.target, yes, no }, clock: { n: s.clock.n + 1, limitMs: left, endsAt: now + left, leftMs: null } };
}

function resolveFinal(s: UCState, now: number, force: boolean): UCState | null {
  const f = s.final;
  if (!f) return null;
  const voters = live(s);
  if (!force && voters.some((i) => f[i]! < 0)) return s;
  const tally = Array<number>(s.n).fill(0);
  for (const i of voters) if (f[i]! >= 0) tally[f[i]!]!++;
  const top = Math.max(...tally);
  const leaders = tally.map((c, i) => (c === top ? i : -1)).filter((i) => i >= 0);
  const who = top > 0 && leaders.length === 1 ? leaders[0]! : null;
  return finishRound(s, who !== null && s.spies.includes(who) ? 'finalCaught' : 'finalMissed', now, who, null, null);
}

export function apply(s: UCState, seat: Seat, a: UCAction, now: number): UCState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'seen': {
      if (s.phase !== 'reveal' || s.seen[seat]) return null;
      const seen = s.seen.slice();
      seen[seat] = true;
      const t = { ...s, seen };
      return seen.every(Boolean) ? startTalk(t, now) : t;
    }
    case 'accuse': {
      if (s.phase !== 'talk' || s.accused[seat] || a.target === seat || a.target >= s.n || s.gone[a.target]) return null;
      const accused = s.accused.slice();
      accused[seat] = true;
      const votes: (boolean | null)[] = Array(s.n).fill(null);
      votes[seat] = true; // the accuser votes yes
      const left = Math.max(0, (s.clock.endsAt ?? now) - now);
      const n = s.clock.n + 1;
      const t: UCState = {
        ...s,
        phase: 'vote',
        accused,
        accuse: { by: seat, target: a.target, votes },
        lastVote: null,
        clock: { ...s.clock, n, endsAt: null, leftMs: left },
        sub: { n, limitMs: VOTE_MS, endsAt: now + VOTE_MS, leftMs: null },
      };
      return resolveVote(t, now, false);
    }
    case 'vote': {
      const acc = s.accuse;
      if (s.phase !== 'vote' || !acc || seat === acc.target || acc.votes[seat] !== null) return null;
      const votes = acc.votes.slice();
      votes[seat] = a.yes;
      return resolveVote({ ...s, accuse: { ...acc, votes } }, now, false);
    }
    case 'guess': {
      if ((s.phase !== 'talk' && s.phase !== 'final') || !s.spies.includes(seat)) return null;
      return finishRound(s, a.loc === s.loc ? 'spyGuessed' : 'spyMissed', now, seat, null, a.loc);
    }
    case 'final': {
      if (s.phase !== 'final' || !s.final || s.final[seat]! >= 0 || a.target === seat || a.target >= s.n || s.gone[a.target]) return null;
      const final = s.final.slice();
      final[seat] = a.target;
      return resolveFinal({ ...s, final }, now, false);
    }
    case 'next':
      return s.phase === 'result' ? nextRound(s, now) : null;
  }
}

export function tick(s: UCState, now: number): UCState | null {
  switch (s.phase) {
    case 'reveal':
      return s.clock.endsAt !== null && now >= s.clock.endsAt ? startTalk({ ...s, seen: s.seen.map(() => true) }, now) : null;
    case 'talk':
      if (s.clock.endsAt !== null && now >= s.clock.endsAt) {
        const n = s.clock.n + 1;
        return { ...s, phase: 'final', final: Array<number>(s.n).fill(-1), clock: { ...s.clock, n, endsAt: null, leftMs: 0 }, sub: { n, limitMs: FINAL_MS, endsAt: now + FINAL_MS, leftMs: null } };
      }
      return null;
    case 'vote':
      return s.sub?.endsAt != null && now >= s.sub.endsAt ? resolveVote(s, now, true) : null;
    case 'final':
      return s.sub?.endsAt != null && now >= s.sub.endsAt ? resolveFinal(s, now, true) : null;
    case 'result':
      return s.sub?.endsAt != null && now >= s.sub.endsAt ? nextRound(s, now) : null;
    case 'over':
      return null;
  }
}

/** A player left for good: drop them from everything that waits on them. */
export function leave(s: UCState, seat: Seat, now: number): UCState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  let t: UCState = { ...s, gone, seen: s.seen.map((v, i) => v || i === seat) };
  if (s.phase === 'over' || s.phase === 'result') return t;
  // All spies gone: nobody can win this round.
  if (t.spies.every((sp) => gone[sp])) return finishRound(t, 'spiesLeft', now, null, null, null);
  if (t.phase === 'reveal') return t.seen.every(Boolean) ? startTalk(t, now) : t;
  if (t.phase === 'vote' && t.accuse) {
    if (t.accuse.target === seat || t.accuse.by === seat) {
      // The accusation is void: resume talking.
      const left = t.clock.leftMs ?? 0;
      return { ...t, phase: 'talk', accuse: null, sub: null, clock: { n: t.clock.n + 1, limitMs: left, endsAt: now + left, leftMs: null } };
    }
    return resolveVote(t, now, false);
  }
  if (t.phase === 'final' && t.final) {
    const final = t.final.map((v) => (v === seat ? -1 : v));
    t = { ...t, final };
    return resolveFinal(t, now, false);
  }
  return t;
}

export function summary(p: UCPub): ViewSummary {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  let passTo: Seat | null = null;
  let status = `Round ${p.round} of ${p.rounds}`;
  switch (p.phase) {
    case 'reveal':
      toAct = all.filter((i) => !p.seen[i]);
      passTo = toAct[0] ?? null;
      status += ' · check your role';
      break;
    case 'talk':
      toAct = all;
      status += ' · find the spy!';
      break;
    case 'vote':
      toAct = p.accuse ? all.filter((i) => i !== p.accuse!.target && !p.accuse!.voted[i]) : [];
      status += ' · vote!';
      break;
    case 'final':
      toAct = all.filter((i) => !p.finalVoted?.[i]);
      status += ' · final vote';
      break;
    case 'result':
      toAct = all;
      status += p.result ? (p.result.townWins ? ' · town wins' : p.result.kind === 'spiesLeft' ? ' · no contest' : ' · spies win') : '';
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return { toAct, passTo, status, scores: p.scores, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: UCPub): Outcome {
  const top = Math.max(...p.scores);
  const winners = p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
  return { winners, text: `Top score: ${top} point${top === 1 ? '' : 's'} after ${p.rounds} rounds` };
}

export const engine: GameEngine<UCState, UCAction, UCPub, UCPriv, UCSettings> = {
  init,
  parseAction,
  apply,
  tick,
  publicView,
  privateView,
  parseView,
  summary,
  leave,
  // No bots: party games are about people. (Shell hides "vs computer" and bot slots.)
};

/** Spies' allowed guess options (all locations). Exposed for the UI. */
export const locationCount = LOCATIONS.length;
