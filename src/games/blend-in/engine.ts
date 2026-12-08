/**
 * BLEND IN engine.
 *
 * A topic card shows a public 4x4 grid of 16 words. One cell is the SECRET WORD: everybody knows it except the
 * Blender (picked at random), who only knows they are the Blender.
 *  1. look     everyone checks their card (secret word, or "you are the Blender").
 *  2. clues    in turn order each player gives ONE word that hints at the secret word (typed and shown to all, or
 *              spoken aloud and the player just taps Done). 30 s per turn.
 *  3. discuss  a timed chat (60 / 90 s); everybody can tap "ready" to vote early.
 *  4. vote     everybody secretly votes for the Blender. The most-voted player is accused (with two Blenders: the
 *              two most-voted). Ties: the earliest player in turn order is accused, or one revote among the tied.
 *  5. guess    an accused Blender may guess the secret word (tap a grid cell).
 * Scoring per round: a Blender nobody accused escapes: +2. An accused Blender who guesses the word escapes: +1.
 * If every Blender is accused and misses, every other player scores +2.
 *
 * Pure and deterministic: no DOM, no Math.random (seeded rng in the state), no Date.now (`now` is passed in).
 * The secret cell lives only in privateView until a round's result reveals it (the Blender's `blender` flag too).
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { cleanText, isInt, isIntArray, isObj, pick, bool } from '../util';
import { ADULT_TOPICS, TOPICS, type Topic } from './topics';

// ---- content access -----------------------------------------------------------------------------

/** Topic index space: family topics first, then the adult ones. */
export const TOPIC_COUNT = TOPICS.length + ADULT_TOPICS.length;
export const topicAt = (i: number): Topic => (i < TOPICS.length ? TOPICS[i]! : ADULT_TOPICS[i - TOPICS.length]!);
export const GRID = 16;
export const CLUE_MAX = 24;

// ---- settings -----------------------------------------------------------------------------------

export interface BISettings {
  rounds: 3 | 5 | 7;
  /** Typed clues are shown to everybody; spoken clues are said aloud and the player taps Done. */
  clues: 'typed' | 'spoken';
  /** Discussion time, seconds. */
  discuss: 60 | 90;
  /** Vote ties: the earliest player in turn order is accused, or one revote among the tied (then turn order). */
  tie: 'turn' | 'revote';
  /** Number of Blenders; 2 only takes effect with 10+ players. */
  blenders: 1 | 2;
  adult: boolean;
}

export const DEFAULT_SETTINGS: BISettings = { rounds: 5, clues: 'typed', discuss: 60, tie: 'revote', blenders: 1, adult: false };

export function parseSettings(x: unknown): BISettings {
  const o = isObj(x) ? x : {};
  return {
    rounds: pick(o.rounds, [3, 5, 7] as const, DEFAULT_SETTINGS.rounds),
    clues: pick(o.clues, ['typed', 'spoken'] as const, DEFAULT_SETTINGS.clues),
    discuss: pick(o.discuss, [60, 90] as const, DEFAULT_SETTINGS.discuss),
    tie: pick(o.tie, ['turn', 'revote'] as const, DEFAULT_SETTINGS.tie),
    blenders: pick(o.blenders, [1, 2] as const, DEFAULT_SETTINGS.blenders),
    adult: bool(o.adult, false),
  };
}

/** Blenders in a round of `n` live players. */
export const blenderCount = (n: number, s: BISettings['blenders']): number => (s === 2 && n >= 10 ? 2 : 1);

// ---- timings ------------------------------------------------------------------------------------

export const CLUE_MS = 30_000;
export const VOTE_MS = 45_000;
export const REVOTE_MS = 30_000;
export const GUESS_MS = 30_000;
export const RESULT_MS = 20_000;
export const lookMs = (n: number): number => 20_000 + 4_000 * n;

// ---- state --------------------------------------------------------------------------------------

export type Phase = 'look' | 'clues' | 'discuss' | 'vote' | 'guess' | 'result' | 'over';
export type How = 'free' | 'guessed' | 'lost';

export interface RoundResult {
  /** True if the round was cancelled (every Blender left): nobody scores. */
  void: boolean;
  secret: number;
  blenders: Seat[];
  accused: Seat[];
  /** Per Blender (same order as `blenders`): escaped unaccused / escaped by guessing / lost. */
  how: How[];
  /** Per Blender: the cell they guessed, -1 = none. */
  guesses: number[];
  /** The final vote: target per seat (-1 = none). */
  votes: number[];
  revoted: boolean;
  townWins: boolean;
  delta: number[];
}

export interface Timer {
  n: number;
  limitMs: number;
}

export interface BIState {
  n: number;
  pass: boolean;
  settings: BISettings;
  rng: number;
  round: number;
  phase: Phase;
  topic: number;
  secret: number;
  blenders: Seat[];
  /** Turn order of the live players this round. */
  order: Seat[];
  turn: number;
  spoken: boolean;
  /** Per order slot: null = not yet, '' = spoken / passed, else the typed clue. */
  clues: (string | null)[];
  seen: boolean[];
  ready: boolean[];
  votes: number[];
  revote: { cands: Seat[]; secured: Seat[] } | null;
  revoted: boolean;
  accused: Seat[];
  guessers: Seat[];
  guesses: number[];
  result: RoundResult | null;
  scores: number[];
  gone: boolean[];
  usedTopics: number[];
  /** Timer counter (changes whenever a countdown restarts) and the running timer (host time, never in views). */
  tn: number;
  timer: { limitMs: number; endsAt: number } | null;
}

// ---- actions ------------------------------------------------------------------------------------

export type BIAction =
  | { t: 'seen' }
  | { t: 'clue'; text: string }
  | { t: 'done' }
  | { t: 'ready' }
  | { t: 'vote'; target: Seat }
  | { t: 'guess'; cell: number }
  | { t: 'next' };

export function parseAction(x: unknown): BIAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'seen':
    case 'done':
    case 'ready':
    case 'next':
      return { t: x.t };
    case 'clue': {
      const text = cleanText(x.text, CLUE_MAX);
      return text ? { t: 'clue', text } : null;
    }
    case 'vote':
      return isInt(x.target, 0, 99) ? { t: 'vote', target: x.target } : null;
    case 'guess':
      return isInt(x.cell, 0, GRID - 1) ? { t: 'guess', cell: x.cell } : null;
    default:
      return null;
  }
}

// ---- views --------------------------------------------------------------------------------------

/** Public view: the topic and clues are public; the secret cell and the Blenders appear only in a round's result. */
export interface BIPub {
  n: number;
  round: number;
  rounds: number;
  phase: Phase;
  topic: number;
  /** Number of Blenders this round. */
  k: number;
  spoken: boolean;
  order: Seat[];
  turn: number;
  clues: (string | null)[];
  seen: boolean[];
  ready: boolean[];
  /** Vote phase: who has voted (not for whom). */
  voted: boolean[];
  revote: { cands: Seat[]; secured: Seat[] } | null;
  accused: Seat[];
  guessers: Seat[];
  guessed: boolean[];
  timer: Timer | null;
  result: RoundResult | null;
  scores: number[];
  gone: boolean[];
}

/** Private view, tiny: the secret grid cell, or the Blender flag (with fellow Blenders). */
export type BIPriv = { blender: true; mates: Seat[] } | { blender: false; word: number };

export type BIView = PartyView<BIPub, BIPriv>;

export function publicView(s: BIState): BIPub {
  return {
    n: s.n,
    round: s.round,
    rounds: s.settings.rounds,
    phase: s.phase,
    topic: s.topic,
    k: s.blenders.length,
    spoken: s.spoken,
    order: s.order.slice(),
    turn: s.turn,
    clues: s.clues.slice(),
    seen: s.seen.slice(),
    ready: s.ready.slice(),
    voted: s.votes.map((v) => v >= 0),
    revote: s.revote,
    accused: s.accused.slice(),
    guessers: s.guessers.slice(),
    guessed: s.guesses.map((g) => g >= 0),
    timer: s.timer ? { n: s.tn, limitMs: s.timer.limitMs } : null,
    result: s.result,
    scores: s.scores.slice(),
    gone: s.gone.slice(),
  };
}

export function privateView(s: BIState, seat: Seat): BIPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over' || s.phase === 'result' || s.gone[seat]) return null;
  if (s.blenders.includes(seat)) return { blender: true, mates: s.blenders.filter((x) => x !== seat) };
  return { blender: false, word: s.secret };
}

const PHASES: Phase[] = ['look', 'clues', 'discuss', 'vote', 'guess', 'result', 'over'];
const HOWS: How[] = ['free', 'guessed', 'lost'];

const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');

function parseResult(x: unknown, n: number): RoundResult | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || typeof x.void !== 'boolean' || !isInt(x.secret, 0, GRID - 1) || !isIntArray(x.blenders, null, 0, n - 1) || x.blenders.length < 1 || x.blenders.length > 3) return undefined;
  const k = x.blenders.length;
  if (!isIntArray(x.accused, null, 0, n - 1) || x.accused.length > 3) return undefined;
  if (!Array.isArray(x.how) || x.how.length !== k || !x.how.every((v) => HOWS.includes(v as How))) return undefined;
  if (!isIntArray(x.guesses, k, -1, GRID - 1) || !isIntArray(x.votes, n, -1, n - 1) || typeof x.revoted !== 'boolean' || typeof x.townWins !== 'boolean' || !isIntArray(x.delta, n, -100, 100)) return undefined;
  return { void: x.void, secret: x.secret, blenders: x.blenders, accused: x.accused, how: x.how as How[], guesses: x.guesses, votes: x.votes, revoted: x.revoted, townWins: x.townWins, delta: x.delta };
}

/** Validate an untrusted `{ pub, priv }`. Every field is checked; anything off -> null. */
export function parseView(x: unknown): BIView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100)) return null;
  const n = p.n;
  if (!isInt(p.round, 1, 7) || !isInt(p.rounds, 1, 7) || !PHASES.includes(p.phase as Phase) || !isInt(p.topic, 0, TOPIC_COUNT - 1) || !isInt(p.k, 1, 3) || typeof p.spoken !== 'boolean') return null;
  if (!isIntArray(p.order, null, 0, n - 1) || p.order.length > n || new Set(p.order).size !== p.order.length || !isInt(p.turn, 0, n)) return null;
  const clues = p.clues;
  if (!Array.isArray(clues) || (clues.length !== 0 && clues.length !== p.order.length) || !clues.every((c) => c === null || (typeof c === 'string' && Array.from(c).length <= CLUE_MAX))) return null;
  if (!boolArr(p.seen, n) || !boolArr(p.ready, n) || !boolArr(p.voted, n) || !boolArr(p.gone, n) || !boolArr(p.guessed, n) || !isIntArray(p.scores, n, -1000, 1000)) return null;
  if (!isIntArray(p.accused, null, 0, n - 1) || p.accused.length > 3 || !isIntArray(p.guessers, null, 0, n - 1) || p.guessers.length > 3) return null;
  let revote: BIPub['revote'] = null;
  if (p.revote !== null) {
    const r = p.revote;
    if (!isObj(r) || !isIntArray(r.cands, null, 0, n - 1) || r.cands.length < 2 || !isIntArray(r.secured, null, 0, n - 1) || r.secured.length > 2) return null;
    revote = { cands: r.cands, secured: r.secured };
  }
  let timer: Timer | null = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  const result = parseResult(p.result, n);
  if (result === undefined) return null;
  const pub: BIPub = {
    n,
    round: p.round,
    rounds: p.rounds,
    phase: p.phase as Phase,
    topic: p.topic,
    k: p.k,
    spoken: p.spoken,
    order: p.order,
    turn: p.turn,
    clues: clues as (string | null)[],
    seen: p.seen,
    ready: p.ready,
    voted: p.voted,
    revote,
    accused: p.accused,
    guessers: p.guessers,
    guessed: p.guessed,
    timer,
    result,
    scores: p.scores,
    gone: p.gone,
  };
  let priv: BIPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || typeof q.blender !== 'boolean') return null;
    if (q.blender) {
      if (!isIntArray(q.mates, null, 0, n - 1) || q.mates.length > 2) return null;
      priv = { blender: true, mates: q.mates };
    } else {
      if (!isInt(q.word, 0, GRID - 1)) return null;
      priv = { blender: false, word: q.word };
    }
  }
  return { pub, priv };
}

// ---- rules --------------------------------------------------------------------------------------

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const live = (s: BIState): Seat[] => range(s.n).filter((i) => !s.gone[i]);

function withTimer(s: BIState, ms: number | null, now: number): BIState {
  return { ...s, tn: s.tn + 1, timer: ms === null ? null : { limitMs: ms, endsAt: now + ms } };
}

/** Deal a new round: topic (no repeats until all are used), secret cell, Blender(s), turn order. */
function deal(s: BIState, round: number, now: number): BIState {
  const rng = makeRng(s.rng);
  const pool = range(s.settings.adult ? TOPIC_COUNT : TOPICS.length);
  let used = s.usedTopics;
  let free = pool.filter((i) => !used.includes(i));
  if (free.length === 0) {
    used = [];
    free = pool;
  }
  const topic = free[rng.int(free.length)]!;
  const secret = rng.int(GRID);
  const seats = live(s);
  const k = blenderCount(seats.length, s.settings.blenders);
  const blenders = shuffle(seats, rng).slice(0, k).sort((a, b) => a - b);
  const start = rng.int(seats.length);
  const order = [...seats.slice(start), ...seats.slice(0, start)];
  const t: BIState = {
    ...s,
    rng: rng.state(),
    round,
    phase: 'look',
    topic,
    secret,
    blenders,
    order,
    turn: 0,
    spoken: s.settings.clues === 'spoken' || s.pass,
    clues: [],
    seen: s.gone.slice(),
    ready: s.gone.slice(),
    votes: Array<number>(s.n).fill(-1),
    revote: null,
    revoted: false,
    accused: [],
    guessers: [],
    guesses: Array<number>(s.n).fill(-1),
    result: null,
    usedTopics: [...used, topic],
  };
  return withTimer(t, s.pass ? null : lookMs(seats.length), now);
}

export function init(players: PlayerInfo[], settings: BISettings, seed: number, now: number, mode: PlayMode = 'online'): BIState {
  const n = players.length;
  const base: BIState = {
    n,
    pass: mode === 'pass',
    settings: parseSettings(settings),
    rng: seed >>> 0,
    round: 0,
    phase: 'look',
    topic: 0,
    secret: 0,
    blenders: [],
    order: [],
    turn: 0,
    spoken: false,
    clues: [],
    seen: [],
    ready: [],
    votes: Array<number>(n).fill(-1),
    revote: null,
    revoted: false,
    accused: [],
    guessers: [],
    guesses: Array<number>(n).fill(-1),
    result: null,
    scores: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
    usedTopics: [],
    tn: 0,
    timer: null,
  };
  return deal(base, 1, now);
}

function startClues(s: BIState, now: number): BIState {
  let t: BIState = { ...s, phase: 'clues', turn: 0, clues: s.order.map((): string | null => null), seen: s.seen.map(() => true) };
  t = skipGone(t);
  return t.turn >= t.order.length ? startDiscuss(t, now) : withTimer(t, CLUE_MS, now);
}

/** Move `turn` past players who left (their slot counts as passed). */
function skipGone(s: BIState): BIState {
  let turn = s.turn;
  const clues = s.clues.slice();
  while (turn < s.order.length && s.gone[s.order[turn]!]) clues[turn++] = '';
  return { ...s, turn, clues };
}

function advanceTurn(s: BIState, text: string, now: number): BIState {
  const clues = s.clues.slice();
  clues[s.turn] = text;
  const t = skipGone({ ...s, clues, turn: s.turn + 1 });
  return t.turn >= t.order.length ? startDiscuss(t, now) : withTimer(t, CLUE_MS, now);
}

function startDiscuss(s: BIState, now: number): BIState {
  return withTimer({ ...s, phase: 'discuss', ready: s.gone.slice() }, s.settings.discuss * 1000, now);
}

function startVote(s: BIState, now: number): BIState {
  return withTimer({ ...s, phase: 'vote', votes: Array<number>(s.n).fill(-1), revote: null, revoted: false, accused: [] }, s.pass ? null : VOTE_MS, now);
}

const turnPos = (s: BIState, seat: Seat): number => {
  const i = s.order.indexOf(seat);
  return i < 0 ? 999 : i;
};

/** Count the votes (restricted to `cands`, live voters only). */
function tally(s: BIState, cands: Seat[]): number[] {
  const c = Array<number>(s.n).fill(0);
  for (const v of live(s)) {
    const t = s.votes[v]!;
    if (t >= 0 && cands.includes(t)) c[t]!++;
  }
  return c;
}

/** Everybody voted (or `force` on timeout): accuse the most-voted, revote a tie once, or break it by turn order. */
function resolveVote(s: BIState, now: number, force: boolean): BIState {
  if (!force && live(s).some((i) => s.votes[i]! < 0)) return s;
  const rv = s.revote;
  const cands = (rv ? rv.cands : live(s)).filter((i) => !s.gone[i]);
  const counts = tally(s, cands);
  const k = s.blenders.length;
  const need = Math.min(rv ? k - rv.secured.length : k, cands.length);
  const sorted = cands.slice().sort((a, b) => counts[b]! - counts[a]! || turnPos(s, a) - turnPos(s, b));
  if (need > 0 && need < sorted.length) {
    const edge = counts[sorted[need - 1]!]!;
    if (edge === counts[sorted[need]!]! && edge > 0 && s.settings.tie === 'revote' && !rv) {
      const tied = cands.filter((i) => counts[i] === edge);
      const secured = cands.filter((i) => counts[i]! > edge);
      return withTimer({ ...s, votes: Array<number>(s.n).fill(-1), revote: { cands: tied, secured }, revoted: true }, s.pass ? null : REVOTE_MS, now);
    }
  }
  const accused = [...(rv ? rv.secured : []), ...sorted.slice(0, need)];
  const guessers = s.blenders.filter((b) => accused.includes(b) && !s.gone[b]);
  const t: BIState = { ...s, accused, guessers, revote: null };
  if (guessers.length === 0) return finishRound(t, now);
  return withTimer({ ...t, phase: 'guess' }, s.pass ? null : GUESS_MS, now);
}

/** Score the round and show the result. */
function finishRound(s: BIState, now: number, voided = false): BIState {
  const how: How[] = s.blenders.map((b) => (s.gone[b] || voided ? 'lost' : !s.accused.includes(b) ? 'free' : s.guesses[b] === s.secret ? 'guessed' : 'lost'));
  const townWins = !voided && how.every((h) => h === 'lost');
  const delta = Array<number>(s.n).fill(0);
  if (!voided) {
    how.forEach((h, i) => {
      const b = s.blenders[i]!;
      if (!s.gone[b]) delta[b] = h === 'free' ? 2 : h === 'guessed' ? 1 : 0;
    });
    if (townWins) for (const i of live(s)) if (!s.blenders.includes(i)) delta[i] = 2;
  }
  const result: RoundResult = {
    void: voided,
    secret: s.secret,
    blenders: s.blenders.slice(),
    accused: s.accused.slice(),
    how,
    guesses: s.blenders.map((b) => s.guesses[b]!),
    votes: s.votes.slice(),
    revoted: s.revoted,
    townWins,
    delta,
  };
  return withTimer({ ...s, phase: 'result', result, scores: s.scores.map((v, i) => v + delta[i]!) }, s.pass ? null : RESULT_MS, now);
}

function nextRound(s: BIState, now: number): BIState {
  if (s.round >= s.settings.rounds || live(s).length < 2) return { ...s, phase: 'over', timer: null, tn: s.tn + 1 };
  return deal(s, s.round + 1, now);
}

export function apply(s: BIState, seat: Seat, a: BIAction, now: number): BIState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'seen': {
      if (s.phase !== 'look' || s.seen[seat]) return null;
      const seen = s.seen.slice();
      seen[seat] = true;
      const t = { ...s, seen };
      return seen.every(Boolean) ? startClues(t, now) : t;
    }
    case 'clue':
      if (s.phase !== 'clues' || s.spoken || s.order[s.turn] !== seat) return null;
      return advanceTurn(s, a.text, now);
    case 'done':
      if (s.phase !== 'clues' || !s.spoken || s.order[s.turn] !== seat) return null;
      return advanceTurn(s, '', now);
    case 'ready': {
      if (s.phase !== 'discuss' || s.ready[seat]) return null;
      if (s.pass) return startVote(s, now);
      const ready = s.ready.slice();
      ready[seat] = true;
      return ready.every(Boolean) ? startVote(s, now) : { ...s, ready };
    }
    case 'vote': {
      if (s.phase !== 'vote' || s.votes[seat]! >= 0 || a.target === seat || a.target >= s.n || s.gone[a.target]) return null;
      if (s.revote && !s.revote.cands.includes(a.target)) return null;
      const votes = s.votes.slice();
      votes[seat] = a.target;
      return resolveVote({ ...s, votes }, now, false);
    }
    case 'guess': {
      if (s.phase !== 'guess' || !s.guessers.includes(seat) || s.guesses[seat]! >= 0) return null;
      const guesses = s.guesses.slice();
      guesses[seat] = a.cell;
      const t = { ...s, guesses };
      return s.guessers.every((g) => guesses[g]! >= 0) ? finishRound(t, now) : t;
    }
    case 'next':
      return s.phase === 'result' ? nextRound(s, now) : null;
  }
}

export function tick(s: BIState, now: number): BIState | null {
  if (!s.timer || now < s.timer.endsAt) return null;
  switch (s.phase) {
    case 'look':
      return startClues({ ...s, seen: s.seen.map(() => true) }, now);
    case 'clues':
      return advanceTurn(s, '', now);
    case 'discuss':
      return startVote(s, now);
    case 'vote':
      return resolveVote(s, now, true);
    case 'guess':
      return finishRound(s, now);
    case 'result':
      return nextRound(s, now);
    case 'over':
      return null;
  }
}

/** A player left for good: drop them from everything that waits on them. */
export function leave(s: BIState, seat: Seat, now: number): BIState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  let t: BIState = { ...s, gone, seen: s.seen.map((v, i) => v || i === seat), ready: s.ready.map((v, i) => v || i === seat) };
  if (s.phase === 'over') return t;
  if (live(t).length < 2) return { ...t, phase: 'over', timer: null, tn: t.tn + 1 };
  if (s.phase === 'result') return t;
  // Every Blender gone: the round cannot be played.
  if (t.blenders.every((b) => gone[b])) return finishRound(t, now, true);
  switch (t.phase) {
    case 'look':
      return t.seen.every(Boolean) ? startClues(t, now) : t;
    case 'clues':
      if (t.order[t.turn] === seat) {
        const clues = t.clues.slice();
        clues[t.turn] = '';
        t = skipGone({ ...t, clues, turn: t.turn + 1 });
        return t.turn >= t.order.length ? startDiscuss(t, now) : withTimer(t, CLUE_MS, now);
      }
      return t;
    case 'discuss':
      return t.ready.every(Boolean) ? startVote(t, now) : t;
    case 'vote':
      return resolveVote(t, now, false);
    case 'guess': {
      const guessers = t.guessers.filter((g) => !gone[g]);
      t = { ...t, guessers };
      return guessers.every((g) => t.guesses[g]! >= 0) ? finishRound(t, now) : t;
    }
    default:
      return t;
  }
}

export function summary(p: BIPub): ViewSummary {
  const all = range(p.n).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  let passTo: Seat | null = null;
  let status = `Round ${p.round} of ${p.rounds}`;
  switch (p.phase) {
    case 'look':
      toAct = all.filter((i) => !p.seen[i]);
      passTo = toAct[0] ?? null;
      status += ' · check your card';
      break;
    case 'clues': {
      const cur = p.order[p.turn];
      toAct = cur !== undefined ? [cur] : [];
      status += ' · clue time';
      break;
    }
    case 'discuss':
      toAct = all.filter((i) => !p.ready[i]);
      status += ' · discuss';
      break;
    case 'vote':
      toAct = all.filter((i) => !p.voted[i]);
      passTo = toAct[0] ?? null;
      status += p.revote ? ' · revote!' : ' · vote!';
      break;
    case 'guess':
      toAct = p.guessers.filter((i) => !p.guessed[i]);
      status += ' · last guess';
      break;
    case 'result':
      toAct = all;
      status += p.result ? (p.result.void ? ' · void' : p.result.townWins ? ' · Blender caught' : ' · Blender escaped') : '';
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return { toAct, passTo, status, scores: p.scores, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: BIPub): Outcome {
  const top = Math.max(...p.scores);
  const winners = p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
  return { winners, text: `Top score: ${top} point${top === 1 ? '' : 's'} after ${p.rounds} rounds` };
}

export const engine: GameEngine<BIState, BIAction, BIPub, BIPriv, BISettings> = {
  init,
  parseAction,
  apply,
  tick,
  publicView,
  privateView,
  parseView,
  summary,
  leave,
  // No bots: party games are about people.
};
