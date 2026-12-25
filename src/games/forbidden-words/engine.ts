/**
 * FORBIDDEN WORDS engine.
 *
 * Two teams (auto-balanced, seeded shuffle) take turns. In a turn one player of the team (the DESCRIBER, whoever has
 * described least) sees a card: a target word and five forbidden words. They get their teammates to say the target word
 * without using the target, any forbidden word, or gestures. The OPPOSING team also sees the card and watches for slips.
 *  - Got it: +1 and next card.   Skip: depends on settings (free / -1 / 3 per turn) and next card.
 *  - Buzz: closes the card and takes back a point made this turn. Kept fair by: one buzz per card; the button is dead
 *    for a moment on every new card (longer after a buzz), so a late tap cannot hit the next card; whoever buzzed sits
 *    out the next card (unless they are the only watcher, and not on a shared phone); a buzz never takes a turn below 0.
 *  - No team score ever drops below 0.
 *  - Time up: the turn ends; the unfinished card scores nothing and is put away. A review screen lists the cards.
 *  - The clock only starts when the describer presses Start. No sign of them: a teammate may step in after SUB_MS, and
 *    after READY_MS the next teammate is called. After MAX_CALLS no-shows the team loses the turn.
 *  - The describer leaves mid-turn (or one side has nobody left): the open card is put away, the clock stops, and
 *    the turn goes on with the time that was left. A team with fewer than two people gets one from the other team;
 *    with fewer than four people in all the match stops and the leaders win.
 * Win: first team to the target score after a full round (equal turns; a tie plays another round), or the leader
 * after a fixed number of rounds (a round = each team has had one turn).
 *
 * Privacy: the current card is NEVER in the public view (outside pass & play, where one phone is shared).
 * Only the describer's and the opposing team's private views carry `{ c: card id, k: card number }`. The public log
 * holds finished cards only. Teams change only while no card is open.
 * Pure and deterministic: seeded rng in the state, `now` is passed in.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, isInt, isObj, pick } from '../util';
import { ADULT_COUNT, CARDS, FAMILY_COUNT } from './cards';
import { TEAMS } from './teams';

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
/** The buzzer is dead for this long on a new card; longer when the last card was buzzed. */
export const HOLD_MS = 1500;
export const HOLD_AFTER_BUZZ_MS = 3000;
/** A teammate may step in for a describer who has not started after this long. */
export const SUB_MS = 10_000;
/** So many describers are called before the team loses the turn. */
export const MAX_CALLS = 3;
/** Fewer people than this cannot play on (two teams of two). */
export const MIN_LIVE = 4;
/** An interrupted turn with less time than this left is simply over. */
export const MIN_RESUME_MS = 5000;
const LOG_CAP = 60;
const HIST_CAP = 120;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'ready' | 'turn' | 'review' | 'over';
/** Card result codes in the turn log: 0 got it, 1 skipped, 2 buzzed, 3 time ran out, 4 put away (the turn was interrupted). */
export type Res = 0 | 1 | 2 | 3 | 4;
export type LogEntry = [card: number, res: Res, points: number];
/** Why the match ended: target reached, all rounds played, stopped at the round limit, too few people left. */
export type Why = 'target' | 'rounds' | 'cap' | 'short';
export const WHYS: readonly Why[] = ['target', 'rounds', 'cap', 'short'];

/** One describer's part of a turn, for the case file at the end. `c` packs card * 5 + result. */
export interface HistRow {
  d: Seat;
  t: number;
  p: number;
  c: number[];
}
export const unpackCard = (x: number): [card: number, res: Res] => [Math.floor(x / 5), (x % 5) as Res];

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
  /** Per seat: how often this player was called to describe (the least-called live member is next). */
  calls: number[];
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
  /** Where the current describer's part of `log` / `delta` begins. */
  segLog: number;
  segDelta: number;
  hist: HistRow[];
  clock: Clock;
  clockN: number;
  /** Turn time still to play (ms), kept while a turn waits for its describer. */
  leftMs: number;
  /** When the current card appeared, and how long the buzzer stays dead on it. */
  cardAt: number;
  hold: number;
  buzzN: number;
  buzzBy: number;
  /** Seat that buzzed the last card and sits this one out, or -1. */
  out: number;
  /** Describers called in vain this turn. */
  noShows: number;
  /** Players moved to the other team before this turn. */
  moved: Seat[];
  why: Why | null;
  /** -1 none/tie yet, 0/1 winning team, 2 = draw. Set when phase = over. */
  winner: number;
}

// ---- actions ----------------------------------------------------------------------------------

export type FWAction = { t: 'start' } | { t: 'sub' } | { t: 'got'; k: number } | { t: 'skip'; k: number } | { t: 'buzz'; k: number } | { t: 'next' };

export function parseAction(x: unknown): FWAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'start':
    case 'sub':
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
/** May this seat press the buzzer on this card at all (the dead moment aside)? */
const satOut = (s: FWState, seat: Seat): boolean => !s.pass && s.out === seat && liveMembers(s, 1 - teamOnTurn(s)).length > 1;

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
    calls: Array<number>(n).fill(0),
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
    segLog: 0,
    segDelta: 0,
    hist: [],
    clock: { n: 0, limitMs: 0, endsAt: null },
    clockN: 0,
    leftMs: 0,
    cardAt: 0,
    hold: 0,
    buzzN: 0,
    buzzBy: -1,
    out: -1,
    noShows: 0,
    moved: [],
    why: null,
    winner: -1,
  };
  return beginTurn(s, now);
}

/** A team of fewer than two gets people from the other one (never the describer). Only call while no card is open. */
function balance(s: FWState, keep: Seat = -1): FWState {
  const team = s.team.slice();
  const moved = s.moved.slice();
  for (;;) {
    const live = (t: number) => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i] && team[i] === t);
    const small = live(0).length < 2 ? 0 : live(1).length < 2 ? 1 : -1;
    if (small < 0 || live(1 - small).length <= 2) break;
    const seat = live(1 - small).filter((i) => i !== keep).pop()!;
    team[seat] = small;
    if (!moved.includes(seat)) moved.push(seat);
  }
  return { ...s, team, moved };
}

/** Who describes next: the live member called least often, then the lowest seat. */
function nextDescriber(s: FWState, not: Seat = -1): Seat {
  const m = liveMembers(s, teamOnTurn(s));
  const others = m.filter((i) => i !== not);
  return (others.length ? others : m).reduce((a, b) => (s.calls[b]! < s.calls[a]! ? b : a));
}

/** Wait for `describer` to press Start. `fresh`: false when the same person carries on after an interruption. */
function callDescriber(s: FWState, describer: Seat, now: number, fresh = true): FWState {
  const clock: Clock = s.pass ? { n: s.clockN + 1, limitMs: 0, endsAt: null } : startClock(s, READY_MS, now);
  const calls = s.calls.slice();
  if (fresh) calls[describer]!++;
  return { ...s, phase: 'ready', describer, calls, clock, clockN: clock.n, segLog: s.log.length, segDelta: s.delta };
}

/** Set up turn `s.turn`. Ends the match if there are too few people for two teams. */
function beginTurn(s0: FWState, now: number): FWState {
  if (liveCount(s0) < MIN_LIVE) return finish(s0, lead(s0), 'short');
  const s = balance({
    ...s0,
    k: 0,
    got: 0,
    skipped: 0,
    buzzed: 0,
    skipsLeft: s0.settings.skips === 'limited' ? LIMITED_SKIPS : 0,
    delta: 0,
    log: [],
    leftMs: s0.settings.secs * 1000,
    out: -1,
    noShows: 0,
    moved: [],
    phase: 'review',
  });
  return callDescriber(s, nextDescriber(s), now);
}

function startTurn(s: FWState, now: number): FWState {
  const clock = startClock(s, s.leftMs, now);
  return { ...s, phase: 'turn', clock, clockN: clock.n, cardAt: now, hold: HOLD_MS, out: -1 };
}

function finish(s: FWState, winner: number, why: Why): FWState {
  return { ...s, phase: 'over', winner, why, clock: { n: s.clockN + 1, limitMs: 0, endsAt: null }, clockN: s.clockN + 1 };
}

/** Put the current card away with result `r` worth `pts`, and turn up the next one. */
function resolve(s: FWState, r: Res, pts: number, now: number, extra: Partial<FWState> = {}): FWState {
  const team = teamOnTurn(s);
  const scores: [number, number] = [s.scores[0], s.scores[1]];
  scores[team]! += pts;
  let log: LogEntry[] = [...s.log, [card(s), r, pts]];
  let segLog = s.segLog;
  if (log.length > LOG_CAP) {
    segLog = Math.max(0, segLog - (log.length - LOG_CAP));
    log = log.slice(log.length - LOG_CAP);
  }
  const t: FWState = { ...s, scores, delta: s.delta + pts, log, segLog, k: s.k + 1, cardAt: now, hold: r === 2 ? HOLD_AFTER_BUZZ_MS : HOLD_MS, out: -1, ...extra };
  if (t.di + 1 < t.deck.length) return { ...t, di: t.di + 1 };
  const rng = makeRng(t.rng);
  return { ...t, deck: makeDeck(t.settings.adult, rng), di: 0, rng: rng.state() };
}

/** File what the current describer did (for the case file at the end). */
function fileRow(s: FWState): FWState {
  const c = s.log.slice(s.segLog).map(([id, r]) => id * 5 + r);
  if (c.length === 0) return s;
  const hist = [...s.hist, { d: s.describer, t: s.team[s.describer]!, p: s.delta - s.segDelta, c }];
  return { ...s, hist: hist.slice(-HIST_CAP), segLog: s.log.length, segDelta: s.delta };
}

function toReview(s: FWState, now: number): FWState {
  const clock: Clock = s.pass ? { n: s.clockN + 1, limitMs: 0, endsAt: null } : startClock(s, REVIEW_MS, now);
  return { ...fileRow(s), phase: 'review', clock, clockN: clock.n };
}

const liveCount = (s: FWState): number => s.gone.filter((g) => !g).length;
/** Leading team, or 2 when level. */
const lead = (s: FWState): number => (s.scores[0] === s.scores[1] ? 2 : s.scores[0] > s.scores[1] ? 0 : 1);

/** After the review: next turn, or the end of the match once a round is complete. The last turn stays `s.turn`. */
function advance(s: FWState, now: number): FWState {
  const done = s.turn + 1;
  if (done % 2 === 0) {
    const rounds = done / 2;
    const target = goalTarget(s.settings.goal);
    const fixed = goalRounds(s.settings.goal);
    const w = lead(s);
    if (target !== null) {
      if (Math.max(s.scores[0], s.scores[1]) >= target && w !== 2) return finish(s, w, 'target');
      if (rounds >= MAX_ROUNDS) return finish(s, w, 'cap');
    } else if (fixed !== null) {
      if (rounds >= fixed && w !== 2) return finish(s, w, 'rounds');
      if (rounds >= fixed + 3) return finish(s, w, 'cap');
    }
  }
  return beginTurn({ ...s, turn: done }, now);
}

export function apply(s: FWState, seat: Seat, a: FWAction, now: number): FWState | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  switch (s.phase) {
    case 'ready':
      if (a.t === 'start') return seat === s.describer ? startTurn(s, now) : null;
      if (a.t === 'sub') {
        // Step in for a describer who is not there. On a shared phone the table decides at once.
        if (seat === s.describer || s.team[seat] !== teamOnTurn(s)) return null;
        if (!s.pass && s.clock.endsAt !== null && now < s.clock.endsAt - READY_MS + SUB_MS) return null;
        return callDescriber(s, seat, now);
      }
      return null;
    case 'turn': {
      if (a.t === 'got' || a.t === 'skip') {
        if (seat !== s.describer || a.k !== s.k) return null;
        if (a.t === 'got') return resolve(s, 0, 1, now, { got: s.got + 1 });
        if (s.settings.skips === 'limited' && s.skipsLeft <= 0) return null;
        const pen = s.settings.skips === 'penalty' && s.scores[teamOnTurn(s)]! > 0 ? -1 : 0;
        return resolve(s, 1, pen, now, { skipped: s.skipped + 1, skipsLeft: s.settings.skips === 'limited' ? s.skipsLeft - 1 : 0 });
      }
      if (a.t === 'buzz') {
        if (!isOpponent(s, seat) || a.k !== s.k) return null;
        if (now < s.cardAt + s.hold || satOut(s, seat)) return null;
        return resolve(s, 2, s.delta > 0 ? -1 : 0, now, { buzzed: s.buzzed + 1, buzzN: s.buzzN + 1, buzzBy: seat, out: seat });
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
  if (s.phase === 'ready') {
    const noShows = s.noShows + 1;
    const t = { ...s, noShows };
    return noShows >= Math.min(MAX_CALLS, liveMembers(s, teamOnTurn(s)).length) ? toReview(t, now) : callDescriber(t, nextDescriber(t, s.describer), now);
  }
  if (s.phase === 'turn') return toReview(resolve(s, 3, 0, now), now);
  if (s.phase === 'review') return advance(s, now);
  return null;
}

export function leave(s: FWState, seat: Seat, now: number): FWState | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: FWState = { ...s, gone };
  if (t.phase === 'over') return t;
  if (liveCount(t) < MIN_LIVE) return finish(fileRow(t.phase === 'turn' ? resolve(t, 4, 0, now) : t), lead(t), 'short');
  const team = teamOnTurn(t);
  const mine = liveMembers(t, team);
  const theirs = liveMembers(t, 1 - team);
  if (t.phase === 'ready') {
    if (!gone[t.describer] && mine.length >= 2 && theirs.length >= 2) return t;
    const b = balance(t, t.describer);
    return gone[b.describer] ? callDescriber(b, nextDescriber(b), now) : b;
  }
  if (t.phase === 'turn' && (gone[t.describer] || mine.length < 2 || theirs.length < 1)) {
    // Interrupted: put the open card away first, so nobody who saw it can end up guessing it.
    const left = Math.max(0, (t.clock.endsAt ?? now) - now);
    const c = fileRow(resolve(t, 4, 0, now));
    if (left < MIN_RESUME_MS) return toReview(c, now);
    const b = balance({ ...c, leftMs: left, noShows: 0, moved: [] }, t.describer);
    return gone[b.describer] ? callDescriber(b, nextDescriber(b), now) : callDescriber(b, b.describer, now, false);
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
  /** How long (ms) the buzzer stays dead on this card. */
  hold: number;
  /** Seat that buzzed the last card and sits this one out, or -1. */
  out: number;
  /** Finished cards of this turn with their results. Never the open card. */
  log: LogEntry[];
  /** ready: turn time (ms) still to play; less than the full turn when it was interrupted. */
  leftMs: number;
  noShows: number;
  moved: Seat[];
  /** over only: every describer's cards. */
  hist: HistRow[] | null;
  why: Why | null;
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
    hold: s.phase === 'turn' ? s.hold : 0,
    out: s.phase === 'turn' && s.out >= 0 && satOut(s, s.out) ? s.out : -1,
    log: s.log.map((e) => [e[0], e[1], e[2]] as LogEntry),
    leftMs: s.leftMs,
    noShows: s.noShows,
    moved: s.moved.slice(),
    hist: s.phase === 'over' ? s.hist.map((r) => ({ ...r, c: r.c.slice() })) : null,
    why: s.why,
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
  if (!Array.isArray(p.scores) || p.scores.length !== 2 || !p.scores.every((v) => isInt(v, 0, 100_000))) return null;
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
  if (!isInt(p.hold, 0, 60_000) || !isInt(p.out, -1, n - 1) || !isInt(p.leftMs, 0, 600_000) || !isInt(p.noShows, 0, 99)) return null;
  if (!Array.isArray(p.moved) || p.moved.length > n || !p.moved.every((v) => isInt(v, 0, n - 1))) return null;
  if (!(p.why === null || WHYS.includes(p.why as Why))) return null;
  if (!Array.isArray(p.log) || p.log.length > LOG_CAP) return null;
  const log: LogEntry[] = [];
  for (const e of p.log) {
    if (!Array.isArray(e) || e.length !== 3 || !isInt(e[0], 0, CARDS.length - 1) || !isInt(e[1], 0, 4) || !isInt(e[2], -1, 1)) return null;
    log.push([e[0], e[1] as Res, e[2]]);
  }
  let hist: HistRow[] | null = null;
  if (p.hist !== null) {
    if (!Array.isArray(p.hist) || p.hist.length > HIST_CAP) return null;
    hist = [];
    for (const r of p.hist) {
      if (!isObj(r) || !isInt(r.d, 0, n - 1) || !isInt(r.t, 0, 1) || !isInt(r.p, -9999, 9999)) return null;
      if (!Array.isArray(r.c) || r.c.length > LOG_CAP || !r.c.every((v) => isInt(v, 0, CARDS.length * 5 - 1))) return null;
      hist.push({ d: r.d, t: r.t, p: r.p, c: r.c as number[] });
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
    hold: p.hold,
    out: p.out,
    log,
    leftMs: p.leftMs,
    noShows: p.noShows,
    moved: p.moved as number[],
    hist,
    why: p.why as Why | null,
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

/** "Round 2 of 3"; rounds played only to break a tie are called that. */
export function roundText(p: Pick<FWPub, 'round' | 'rounds'>): string {
  if (p.rounds === null) return `Round ${p.round}`;
  return p.round > p.rounds ? `Tie-break ${p.round - p.rounds}` : `Round ${p.round} of ${p.rounds}`;
}

const nRounds = (n: number): string => `${n} round${n === 1 ? '' : 's'}`;

/** Why the match ended, in one sentence. */
export function whyText(p: FWPub): string {
  const extra = p.rounds === null ? 0 : p.round - p.rounds;
  const played = p.rounds === null ? nRounds(p.round) : extra > 0 ? `${nRounds(p.rounds)} and ${extra} tie-break${extra === 1 ? '' : 's'}` : nRounds(p.rounds);
  switch (p.why) {
    case 'target':
      return `They ${p.scores[p.winner!] === p.target ? 'reached' : 'passed'} the target of ${p.target} points after ${played}.`;
    case 'rounds':
      return `All done: ${played} played.`;
    case 'cap':
      return p.winner === 2 ? `Still level after ${played}.` : `Stopped after ${played}.`;
    case 'short':
      return p.winner === 2 ? 'Stopped: too few players were left.' : 'Stopped: too few players were left, so the leaders win.';
    default:
      return '';
  }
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
  const status = p.phase === 'over' ? 'Case closed' : `${roundText(p)} · ${TEAMS[p.team]!.name} ${p.phase === 'review' ? 'are done' : 'describe'}`;
  const outcome =
    p.phase === 'over' && p.winner !== null
      ? {
          winners: p.winner === 2 ? [] : Array.from({ length: p.n }, (_, i) => i).filter((i) => p.teams[i] === p.winner),
          title: p.winner === 2 ? "It's a tie!" : `The ${TEAMS[p.winner]!.name} win!`,
          text: whyText(p),
        }
      : null;
  return { toAct, scores: p.teams.map((t) => p.scores[t]!), teams: p.teams.slice(), status, outcome, passTo: null, ...(p.phase === 'ready' ? { turnText: 'You describe!' } : {}) };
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
