/**
 * UNDERCOVER engine.
 *
 * Everybody holds a ticket to the same place, with a role there, except the spy (or spies): their ticket is blank. Spies only
 * know that they are spies, and who the other spies are. Players question each other while the station clock runs.
 *  - reveal  everybody looks at their ticket. Pass & play: one by one, then `set` (phone in the middle) before the clock starts.
 *  - talk    `ask` says whose turn it is to ask. Whoever is asked asks next (never straight back, with 4 or more players).
 *            A spy may name the place at any moment the clock runs: right = the spies win, wrong = the others win.
 *            Each player may accuse somebody once.
 *  - vote    the clock stops. Everybody but the accused votes. It passes with more than two thirds "yes" (so a second spy
 *            cannot block it alone). After VOTE_MS the missing votes are left out, as long as at least half have voted.
 *            Passed: the ticket is turned over, which ends the round. Failed: the clock goes on, with LAST_CALL_MS at least.
 *  - final   the clock has run out: everybody picks one suspect in secret. One single player with the most votes is turned
 *            over; a tie, or nobody voting, lets the spies get away.
 *  - result  place, spies and points of the round; then the next round or `over`.
 * Points: spy caught (or a wrong guess): +1 for everybody else, and +1 more for the accuser. Spies get away: +2 for each spy,
 * and +2 more for the spy who named the place. People who left get nothing.
 * Fewer than MIN_LIVE players left: the match ends at once, the running round does not count.
 *
 * Pure and deterministic: no DOM, no Math.random (seeded rng in the state), no Date.now (`now` is passed in).
 * The place, the roles and the spies are only in privateView until the round's result is public.
 */
import { needed, tally } from '../_secret/count';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { isInt, isIntArray, isObj, isStr, pick } from '../util';
import { LOCATIONS, PER_PLATFORM, ROLE_CARDS } from './locations';

// ---- settings ---------------------------------------------------------------------------------

export interface UCSettings {
  /** Talking time per round; 'auto' follows the number of players (see autoMinutes). */
  minutes: 'auto' | 3 | 5 | 8;
  rounds: 2 | 3 | 5;
  /** Number of spies, or 'auto' (1 up to 10 players, 2 up to 20, else 3). Never more than a third of the table. */
  spies: 'auto' | 1 | 2 | 3;
}

export const DEFAULT_SETTINGS: UCSettings = { minutes: 'auto', rounds: 3, spies: 'auto' };

export function parseSettings(x: unknown): UCSettings {
  const o = isObj(x) ? x : {};
  return {
    minutes: pick(o.minutes, ['auto', 3, 5, 8] as const, DEFAULT_SETTINGS.minutes),
    rounds: pick(o.rounds, [2, 3, 5] as const, DEFAULT_SETTINGS.rounds),
    spies: pick(o.spies, ['auto', 1, 2, 3] as const, 'auto'),
  };
}

/** How many spies a round with `n` players gets. Never more than a third of the table (at least 1). */
export function spyCount(n: number, s: UCSettings['spies']): number {
  const want = s === 'auto' ? (n <= 10 ? 1 : n <= 20 ? 2 : 3) : s;
  return Math.max(1, Math.min(want, Math.floor(n / 3)));
}

/** Everybody should get to ask and answer about twice: 3 minutes for 3 players, 7 for 12, 9 at most. */
export const autoMinutes = (n: number): number => Math.min(9, Math.max(3, Math.round(1.5 + n * 0.45)));
export const roundMinutes = (n: number, s: UCSettings): number => (s.minutes === 'auto' ? autoMinutes(n) : s.minutes);
/** Longest likely match in minutes: full clocks, plus tickets, votes and results (about 1.5 minutes a round). */
export const matchMinutes = (n: number, s: UCSettings): number => Math.round(s.rounds * (roundMinutes(n, s) + 1.5));

// ---- timings ----------------------------------------------------------------------------------

export const MIN_LIVE = 3;
export const VOTE_MS = 40_000;
export const FINAL_MS = 45_000;
export const RESULT_MS = 25_000;
/** After a failed vote the clock has at least this much left, so that a spy can still name the place. */
export const LAST_CALL_MS = 20_000;
/** Nobody has asked for this long: anybody may take the turn to ask. */
export const IDLE_MS = 20_000;
/** Somebody left during the last vote: those who must choose again get at least this long. */
const REVOTE_MS = 15_000;
/** Time to look at your ticket before the clock starts anyway. The first round also has the rules to read. */
export const revealMs = (round: number): number => (round === 1 ? 45_000 : 25_000);
const YES_SHARE = 2 / 3;

/** "Yes" votes needed when `voters` people vote. */
export const yesNeeded = (voters: number): number => needed(voters, YES_SHARE);

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'reveal' | 'set' | 'talk' | 'vote' | 'final' | 'result' | 'over';

export type ResultKind = 'caught' | 'wrongAccuse' | 'spyGuessed' | 'spyMissed' | 'finalCaught' | 'finalMissed' | 'spiesLeft' | 'tooFew';

/** An open vote on one player. */
export interface VoteCount {
  by: Seat;
  target: Seat;
  yes: Seat[];
  no: Seat[];
  /** "Yes" votes it needed. */
  need: number;
}

export interface RoundResult {
  kind: ResultKind;
  /** The place and the spies of the round (revealed). */
  loc: number;
  spies: Seat[];
  /** Accused / most-voted player, or the spy who named a place. */
  who: Seat | null;
  /** The place the spy named. */
  guess: number | null;
  /** The vote that ended the round (accusations only). */
  vote: VoteCount | null;
  /** Last vote: suspect per seat, -1 = did not vote. */
  picks: number[] | null;
  /** Points gained this round per seat. */
  delta: number[];
}

export interface Clock {
  /** Counter that changes whenever the countdown (re)starts (views carry no clock). */
  n: number;
  limitMs: number;
  /** Host time when it ends (state only, never in views). null while stopped. */
  endsAt: number | null;
  /** Time left on the talk clock while a vote stops it. */
  leftMs: number | null;
}

/** Whose turn it is to ask, and who asked them (so they cannot ask straight back). */
export interface Ask {
  n: number;
  by: Seat;
  prev: Seat | null;
}

export interface UCState {
  /** Names the match (start time), so that a phone can keep its crossed-off places through a reload. */
  id: string;
  n: number;
  /** Pass & play: one phone goes round, so only the talk clock runs. */
  pass: boolean;
  settings: UCSettings;
  rng: number;
  round: number;
  phase: Phase;
  loc: number;
  spies: Seat[];
  /** Role card per seat (see roleText), -1 for spies. */
  roles: number[];
  seen: boolean[];
  /** Pass & play: somebody looks at their ticket again during the talk. */
  look: Seat | null;
  ask: Ask;
  askAt: number;
  clock: Clock;
  /** Second clock for votes and the result screen. */
  sub: Clock | null;
  accuse: { by: Seat; target: Seat; votes: (boolean | null)[] } | null;
  /** Who already used their accusation this round. */
  accused: boolean[];
  lastVote: VoteCount | null;
  /** Last vote: suspect per seat (-1 = not voted). */
  final: number[] | null;
  result: RoundResult | null;
  hist: RoundResult[];
  scores: number[];
  gone: boolean[];
  usedLocs: number[];
}

// ---- actions ----------------------------------------------------------------------------------

export type UCAction =
  | { t: 'seen' }
  | { t: 'go' }
  | { t: 'look' }
  | { t: 'ask'; target: Seat }
  | { t: 'take' }
  | { t: 'accuse'; target: Seat }
  | { t: 'vote'; yes: boolean }
  | { t: 'guess'; loc: number }
  | { t: 'final'; target: Seat }
  | { t: 'next' };

export function parseAction(x: unknown): UCAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'seen':
    case 'go':
    case 'look':
    case 'take':
    case 'next':
      return { t: x.t };
    case 'ask':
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

/** Public view: never contains the place, the roles or the spies until a round's result reveals them. */
export interface UCPub {
  id: string;
  n: number;
  round: number;
  rounds: number;
  phase: Phase;
  spyCount: number;
  seen: boolean[];
  look: Seat | null;
  ask: Ask;
  /** Countdown of the current phase: counter + length (see src/party/countdown.ts). */
  timer: { n: number; limitMs: number } | null;
  /** During a vote: ms left on the stopped talk clock. */
  talkLeft: number | null;
  accuse: { by: Seat; target: Seat; voted: boolean[]; need: number } | null;
  accused: boolean[];
  lastVote: VoteCount | null;
  /** Last vote: who has voted (not for whom). */
  finalVoted: boolean[] | null;
  /** Result of the round that just ended (result / over phases). */
  result: RoundResult | null;
  /** Every finished round so far. */
  hist: RoundResult[];
  scores: number[];
  gone: boolean[];
}

/** Private view: tiny (big rooms seal it per player; budget 300 bytes). Indices into LOCATIONS / role cards. */
export type UCPriv = { spy: true; fellow: Seat[] } | { spy: false; loc: number; role: number };

export type UCView = PartyView<UCPub, UCPriv>;

const showsResult = (p: Phase): boolean => p === 'result' || p === 'over';

export function publicView(s: UCState): UCPub {
  const clk = s.phase === 'talk' || s.phase === 'reveal' ? s.clock : s.sub;
  return {
    id: s.id,
    n: s.n,
    round: s.round,
    rounds: s.settings.rounds,
    phase: s.phase,
    spyCount: s.spies.length,
    seen: s.seen.slice(),
    look: s.look,
    ask: { ...s.ask },
    timer: clk && clk.endsAt !== null ? { n: clk.n, limitMs: clk.limitMs } : null,
    talkLeft: s.phase === 'vote' ? s.clock.leftMs : null,
    accuse: s.accuse ? { by: s.accuse.by, target: s.accuse.target, voted: s.accuse.votes.map((v) => v !== null), need: yesNeeded(votersOf(s, s.accuse.target).length) } : null,
    accused: s.accused.slice(),
    lastVote: s.lastVote,
    finalVoted: s.final ? s.final.map((v) => v >= 0) : null,
    result: showsResult(s.phase) ? s.result : null,
    hist: s.hist,
    scores: s.scores.slice(),
    gone: s.gone.slice(),
  };
}

/** Nothing for people who left, and nothing once the round's result has shown it all. */
export function privateView(s: UCState, seat: Seat): UCPriv | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || showsResult(s.phase)) return null;
  if (s.spies.includes(seat)) return { spy: true, fellow: s.spies.filter((x) => x !== seat) };
  return { spy: false, loc: s.loc, role: s.roles[seat] ?? 0 };
}

const PHASES: Phase[] = ['reveal', 'set', 'talk', 'vote', 'final', 'result', 'over'];
const KINDS: ResultKind[] = ['caught', 'wrongAccuse', 'spyGuessed', 'spyMissed', 'finalCaught', 'finalMissed', 'spiesLeft', 'tooFew'];
const MAX_LOC = LOCATIONS.length - 1;

const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const seatOrNull = (x: unknown, n: number): x is Seat | null => x === null || isInt(x, 0, n - 1);
const seats = (x: unknown, n: number): x is Seat[] => isIntArray(x, null, 0, n - 1) && x.length <= n;

function parseVote(x: unknown, n: number): VoteCount | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isInt(x.by, 0, n - 1) || !isInt(x.target, 0, n - 1) || !seats(x.yes, n) || !seats(x.no, n) || !isInt(x.need, 1, n)) return undefined;
  return { by: x.by, target: x.target, yes: x.yes, no: x.no, need: x.need };
}

function parseResult(x: unknown, n: number): RoundResult | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || !KINDS.includes(x.kind as ResultKind) || !isInt(x.loc, 0, MAX_LOC) || !seats(x.spies, n) || x.spies.length < 1 || x.spies.length > 3) return undefined;
  if (!seatOrNull(x.who, n) || !(x.guess === null || isInt(x.guess, 0, MAX_LOC)) || !isIntArray(x.delta, n, 0, 100)) return undefined;
  const vote = parseVote(x.vote, n);
  if (vote === undefined || !(x.picks === null || isIntArray(x.picks, n, -1, n - 1))) return undefined;
  return { kind: x.kind as ResultKind, loc: x.loc, spies: x.spies, who: x.who, guess: x.guess as number | null, vote, picks: x.picks as number[] | null, delta: x.delta };
}

/** Validate an untrusted `{ pub, priv }`. Every field is checked; anything off -> null. */
export function parseView(x: unknown): UCView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100) || !isStr(p.id, 16)) return null;
  const n = p.n;
  if (!isInt(p.round, 1, 5) || !isInt(p.rounds, 1, 5) || !PHASES.includes(p.phase as Phase) || !isInt(p.spyCount, 1, 3)) return null;
  if (!boolArr(p.seen, n) || !boolArr(p.accused, n) || !boolArr(p.gone, n) || !isIntArray(p.scores, n, 0, 1000) || !seatOrNull(p.look, n)) return null;
  const k = p.ask;
  if (!isObj(k) || !isInt(k.n, 0, 1e9) || !isInt(k.by, 0, n - 1) || !seatOrNull(k.prev, n)) return null;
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
    if (!isObj(a) || !isInt(a.by, 0, n - 1) || !isInt(a.target, 0, n - 1) || !boolArr(a.voted, n) || !isInt(a.need, 1, n)) return null;
    accuse = { by: a.by, target: a.target, voted: a.voted, need: a.need };
  }
  if ((p.phase === 'vote') !== (accuse !== null)) return null;
  const lastVote = parseVote(p.lastVote, n);
  if (lastVote === undefined || !(p.finalVoted === null || boolArr(p.finalVoted, n))) return null;
  const result = parseResult(p.result, n);
  if (result === undefined || showsResult(p.phase as Phase) !== (result !== null)) return null;
  if (!Array.isArray(p.hist) || p.hist.length > 5) return null;
  const hist: RoundResult[] = [];
  for (const r of p.hist) {
    const q = parseResult(r, n);
    if (!q) return null;
    hist.push(q);
  }
  const pub: UCPub = {
    id: p.id,
    n,
    round: p.round,
    rounds: p.rounds,
    phase: p.phase as Phase,
    spyCount: p.spyCount,
    seen: p.seen,
    look: p.look,
    ask: { n: k.n, by: k.by, prev: k.prev },
    timer,
    talkLeft: p.talkLeft as number | null,
    accuse,
    accused: p.accused,
    lastVote,
    finalVoted: p.finalVoted as boolean[] | null,
    result,
    hist,
    scores: p.scores,
    gone: p.gone,
  };
  let priv: UCPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || typeof q.spy !== 'boolean') return null;
    if (q.spy) {
      if (!seats(q.fellow, n) || q.fellow.length > 2) return null;
      priv = { spy: true, fellow: q.fellow };
    } else {
      if (!isInt(q.loc, 0, MAX_LOC) || !isInt(q.role, 0, ROLE_CARDS - 1)) return null;
      priv = { spy: false, loc: q.loc, role: q.role };
    }
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const live = (s: UCState): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i]);
const votersOf = (s: UCState, target: Seat): Seat[] => live(s).filter((i) => i !== target);

/** Who `by` may ask: anybody present but themselves, and not the one who just asked them (with 4 or more players). */
export function askable(p: { n: number; gone: boolean[]; ask: Ask }): Seat[] {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i] && i !== p.ask.by);
  return all.length >= 3 ? all.filter((i) => i !== p.ask.prev) : all;
}

const stopped = (c: Clock, leftMs: number | null = null): Clock => ({ n: c.n + 1, limitMs: c.limitMs, endsAt: null, leftMs });
/** A second clock. On one shared phone nothing but the talk clock runs. */
const subClock = (s: UCState, n: number, ms: number, now: number): Clock | null => (s.pass ? null : { n, limitMs: ms, endsAt: now + ms, leftMs: null });

/** Deal a new round: pick the place (no repeats until all are used), spies, roles and who asks first. */
function deal(s: UCState, round: number, now: number): UCState {
  const rng = makeRng(s.rng);
  const used = s.usedLocs.length >= LOCATIONS.length ? [] : s.usedLocs;
  const free = LOCATIONS.map((_, i) => i).filter((i) => !used.includes(i));
  const loc = free[rng.int(free.length)]!;
  const here = live(s);
  const spies = shuffle(here, rng).slice(0, spyCount(here.length, s.settings.spies)).sort((a, b) => a - b);
  // The twelve roles first, then the same twelve with a twist: nobody shares a ticket, even in the biggest room.
  const cards: number[] = [];
  for (let base = 0; base < ROLE_CARDS; base += PER_PLATFORM) cards.push(...shuffle(Array.from({ length: PER_PLATFORM }, (_, i) => base + i), rng));
  let r = 0;
  const roles = Array.from({ length: s.n }, (_, i) => (s.gone[i] || spies.includes(i) ? -1 : cards[r++ % cards.length]!));
  const first = here[rng.int(here.length)]!;
  const limit = revealMs(round);
  return {
    ...s,
    rng: rng.state(),
    round,
    phase: 'reveal',
    loc,
    spies,
    roles,
    seen: s.gone.slice(),
    look: null,
    ask: { n: s.ask.n + 1, by: first, prev: null },
    askAt: now,
    clock: { n: s.clock.n + 1, limitMs: limit, endsAt: s.pass ? null : now + limit, leftMs: null },
    sub: null,
    accuse: null,
    accused: Array<boolean>(s.n).fill(false),
    lastVote: null,
    final: null,
    result: null,
    usedLocs: [...used, loc],
  };
}

export function init(players: PlayerInfo[], settings: UCSettings, seed: number, now: number, mode: PlayMode = 'online'): UCState {
  const n = players.length;
  const base: UCState = {
    id: Math.floor(now).toString(36).slice(0, 16),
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
    look: null,
    ask: { n: 0, by: 0, prev: null },
    askAt: now,
    clock: { n: 0, limitMs: 0, endsAt: null, leftMs: null },
    sub: null,
    accuse: null,
    accused: [],
    lastVote: null,
    final: null,
    result: null,
    hist: [],
    scores: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
    usedLocs: [],
  };
  return deal(base, 1, now);
}

function startTalk(s: UCState, now: number): UCState {
  const ms = roundMinutes(live(s).length, s.settings) * 60_000;
  return { ...s, phase: 'talk', seen: s.seen.map(() => true), look: null, askAt: now, clock: { n: s.clock.n + 1, limitMs: ms, endsAt: now + ms, leftMs: null }, sub: null };
}

/** Everybody has a ticket. One phone: put it in the middle first, so that nobody starts the clock with it in their hand. */
const allSeen = (s: UCState, now: number): UCState => (s.pass ? { ...s, phase: 'set' } : startTalk(s, now));

/** The vote is off or has failed: the clock goes on. */
function resume(s: UCState, now: number): UCState {
  const left = Math.max(LAST_CALL_MS, s.clock.leftMs ?? 0);
  return { ...s, phase: 'talk', accuse: null, sub: null, askAt: now, clock: { n: s.clock.n + 1, limitMs: left, endsAt: now + left, leftMs: null } };
}

/** End the round with a result and show it. */
function finishRound(s: UCState, kind: ResultKind, now: number, o: { who?: Seat | null; guess?: number; vote?: VoteCount; picks?: number[] } = {}): UCState {
  const caught = kind === 'caught' || kind === 'spyMissed' || kind === 'finalCaught';
  const away = kind === 'wrongAccuse' || kind === 'spyGuessed' || kind === 'finalMissed';
  const who = o.who ?? null;
  const delta = Array<number>(s.n).fill(0);
  for (const i of live(s)) {
    const spy = s.spies.includes(i);
    if (caught && !spy) delta[i] = kind === 'caught' && i === o.vote?.by ? 2 : 1;
    if (away && spy) delta[i] = kind === 'spyGuessed' && i === who ? 4 : 2;
  }
  const result: RoundResult = { kind, loc: s.loc, spies: s.spies.slice(), who, guess: o.guess ?? null, vote: o.vote ?? null, picks: o.picks ?? null, delta };
  const clock = stopped(s.clock);
  return {
    ...s,
    phase: kind === 'tooFew' ? 'over' : 'result',
    look: null,
    result,
    hist: [...s.hist, result],
    accuse: null,
    final: null,
    scores: s.scores.map((v, i) => v + delta[i]!),
    clock,
    sub: kind === 'tooFew' ? null : subClock(s, clock.n, RESULT_MS, now),
  };
}

function nextRound(s: UCState, now: number): UCState {
  if (s.round >= s.settings.rounds || live(s).length < MIN_LIVE) return { ...s, phase: 'over', sub: null };
  return deal(s, s.round + 1, now);
}

/** Count the vote once everybody has voted, or now (`force`: time is up, the missing votes are left out). */
function resolveVote(s: UCState, now: number, force: boolean): UCState {
  const a = s.accuse!;
  const voters = votersOf(s, a.target);
  const yes = voters.filter((i) => a.votes[i] === true);
  const no = voters.filter((i) => a.votes[i] === false);
  const cast = yes.length + no.length;
  if (cast < voters.length && !force) return s;
  const quorum = Math.max(2, Math.ceil(voters.length / 2));
  const need = yesNeeded(Math.max(cast, quorum));
  const vote: VoteCount = { by: a.by, target: a.target, yes, no, need };
  if (cast >= quorum && yes.length >= need) return finishRound(s, s.spies.includes(a.target) ? 'caught' : 'wrongAccuse', now, { who: a.target, vote });
  return resume({ ...s, lastVote: vote }, now);
}

function resolveFinal(s: UCState, now: number, force: boolean): UCState {
  const f = s.final!;
  const voters = live(s);
  if (!force && voters.some((i) => f[i]! < 0)) return s;
  const { leaders } = tally(s.n, f, voters);
  const who = leaders.length === 1 ? leaders[0]! : null;
  return finishRound(s, who !== null && s.spies.includes(who) ? 'finalCaught' : 'finalMissed', now, { who, picks: f });
}

export function apply(s: UCState, seat: Seat, a: UCAction, now: number): UCState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const present = (t: Seat): boolean => t < s.n && t !== seat && !s.gone[t];
  switch (a.t) {
    case 'seen': {
      if (s.phase === 'talk' && s.look === seat) return { ...s, look: null };
      if (s.phase !== 'reveal' || s.seen[seat]) return null;
      const seen = s.seen.slice();
      seen[seat] = true;
      const t = { ...s, seen };
      return seen.every(Boolean) ? allSeen(t, now) : t;
    }
    case 'go':
      return s.phase === 'set' ? startTalk(s, now) : null;
    case 'look':
      return s.pass && s.phase === 'talk' && s.look === null ? { ...s, look: seat } : null;
    case 'ask':
      if (s.phase !== 'talk' || s.ask.by !== seat || !askable(s).includes(a.target)) return null;
      return { ...s, ask: { n: s.ask.n + 1, by: a.target, prev: seat }, askAt: now };
    case 'take':
      if (s.phase !== 'talk' || s.ask.by === seat || now - s.askAt < IDLE_MS) return null;
      return { ...s, ask: { n: s.ask.n + 1, by: seat, prev: null }, askAt: now };
    case 'accuse': {
      if (s.phase !== 'talk' || s.accused[seat] || !present(a.target)) return null;
      const accused = s.accused.slice();
      accused[seat] = true;
      const votes: (boolean | null)[] = Array(s.n).fill(null);
      votes[seat] = true; // the accuser votes yes
      const clock = stopped(s.clock, Math.max(0, (s.clock.endsAt ?? now) - now));
      return { ...s, phase: 'vote', look: null, accused, accuse: { by: seat, target: a.target, votes }, lastVote: null, clock, sub: subClock(s, clock.n, VOTE_MS, now) };
    }
    case 'vote': {
      const acc = s.accuse;
      // A vote can be changed until the last one is in; the accuser stands by theirs.
      if (s.phase !== 'vote' || !acc || seat === acc.target || seat === acc.by || acc.votes[seat] === a.yes) return null;
      const votes = acc.votes.slice();
      votes[seat] = a.yes;
      return resolveVote({ ...s, accuse: { ...acc, votes } }, now, false);
    }
    case 'guess':
      if (s.phase !== 'talk' || !s.spies.includes(seat)) return null;
      return finishRound(s, a.loc === s.loc ? 'spyGuessed' : 'spyMissed', now, { who: seat, guess: a.loc });
    case 'final': {
      if (s.phase !== 'final' || !s.final || s.final[seat]! >= 0 || !present(a.target)) return null;
      const final = s.final.slice();
      final[seat] = a.target;
      return resolveFinal({ ...s, final }, now, false);
    }
    case 'next':
      return s.phase === 'result' ? nextRound(s, now) : null;
  }
}

export function tick(s: UCState, now: number): UCState | null {
  const up = (c: Clock | null): boolean => !!c && c.endsAt !== null && now >= c.endsAt;
  switch (s.phase) {
    case 'reveal':
      return up(s.clock) ? startTalk(s, now) : null;
    case 'talk': {
      if (!up(s.clock)) return null;
      const clock = stopped(s.clock, 0);
      return { ...s, phase: 'final', look: null, final: Array<number>(s.n).fill(-1), clock, sub: subClock(s, clock.n, FINAL_MS, now) };
    }
    case 'vote':
      return up(s.sub) ? resolveVote(s, now, true) : null;
    case 'final':
      return up(s.sub) ? resolveFinal(s, now, true) : null;
    case 'result':
      return up(s.sub) ? nextRound(s, now) : null;
    default:
      return null;
  }
}

/** A player left for good: drop them from everything that waits on them. */
export function leave(s: UCState, seat: Seat, now: number): UCState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: UCState = { ...s, gone, seen: s.seen.map((v, i) => v || i === seat), look: s.look === seat ? null : s.look };
  if (s.phase === 'over') return t;
  const left = live(t);
  if (left.length < MIN_LIVE) return s.phase === 'result' ? { ...t, phase: 'over', sub: null } : finishRound(t, 'tooFew', now);
  if (s.phase === 'result') return t;
  // No spy left to find: nobody scores.
  if (t.spies.every((sp) => gone[sp])) return finishRound(t, 'spiesLeft', now);
  if (t.ask.by === seat) {
    const next = Array.from({ length: s.n }, (_, i) => (seat + 1 + i) % s.n).find((i) => !gone[i])!;
    t.ask = { n: s.ask.n + 1, by: next, prev: null };
    t.askAt = now;
  }
  switch (t.phase) {
    case 'reveal':
      return t.seen.every(Boolean) ? allSeen(t, now) : t;
    case 'vote': {
      const a = t.accuse!;
      if (a.by === seat) return resume(t, now);
      // Nobody to vote on any more: the accuser may accuse somebody else.
      if (a.target === seat) return resume({ ...t, accused: t.accused.map((v, i) => v && i !== a.by) }, now);
      return resolveVote({ ...t, accuse: { ...a, votes: a.votes.map((v, i) => (i === seat ? null : v)) } }, now, false);
    }
    case 'final': {
      // Votes for somebody who is not there any more are given back.
      const back = t.final!.some((v, i) => v === seat && !gone[i]);
      t.final = t.final!.map((v, i) => (i === seat || v === seat ? -1 : v));
      if (back && t.sub && t.sub.endsAt !== null && t.sub.endsAt - now < REVOTE_MS) {
        const clock = stopped(t.clock, 0);
        return { ...t, clock, sub: subClock(t, clock.n, REVOTE_MS, now) };
      }
      return resolveFinal(t, now, false);
    }
    default:
      return t;
  }
}

// ---- summary ----------------------------------------------------------------------------------

export function summary(p: UCPub): ViewSummary {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  const base = { scores: p.scores, outcome: null, quiet: true };
  const at = `Round ${p.round} of ${p.rounds}`;
  switch (p.phase) {
    case 'reveal': {
      const todo = all.filter((i) => !p.seen[i]);
      return { ...base, toAct: todo, passTo: todo[0] ?? null, status: `${at} · look at your ticket` };
    }
    case 'set':
      return { ...base, toAct: all, passTo: null, status: `${at} · ready to start` };
    case 'talk':
      return { ...base, toAct: all, passTo: p.look, status: `${at} · find the spy` };
    case 'vote': {
      const a = p.accuse!;
      return { ...base, toAct: all.filter((i) => i !== a.target && !a.voted[i]), passTo: null, status: `${at} · vote` };
    }
    case 'final': {
      const todo = all.filter((i) => !p.finalVoted?.[i]);
      return { ...base, toAct: todo, passTo: todo[0] ?? null, lingerMs: 1100, status: `${at} · last vote` };
    }
    case 'result':
      return { ...base, toAct: all, passTo: null, status: `${at} · result` };
    case 'over':
      return { ...base, toAct: [], passTo: null, status: 'Game over', outcome: outcome(p), endMs: p.result?.kind === 'tooFew' ? 5000 : 700 };
  }
}

const points = (k: number): string => `${k} point${k === 1 ? '' : 's'}`;

export function outcome(p: UCPub): Outcome {
  const here = p.scores.filter((_, i) => !p.gone[i]);
  const top = Math.max(0, ...here);
  const winners = top > 0 ? p.scores.flatMap((v, i) => (v === top && !p.gone[i] ? [i] : [])) : [];
  const short = here.length < MIN_LIVE && p.round <= p.rounds && (p.result?.kind === 'tooFew' || p.round < p.rounds);
  const end = short ? `The game stopped early: it needs ${MIN_LIVE} players and only ${here.length} ${here.length === 1 ? 'is' : 'are'} left.` : '';
  const score = winners.length ? `${winners.length === 1 ? 'The best score is' : 'They all have'} ${points(top)}.` : 'Nobody scored a point.';
  return { winners, text: [end, score].filter(Boolean).join(' ') };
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
