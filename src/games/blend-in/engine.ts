/**
 * BLEND IN engine.
 *
 * A topic card shows a public 4x4 chart of 16 words. One is the SECRET WORD: everybody knows it except the Blender (picked
 * at random), who only knows that they are the Blender.
 *  1. look     everyone checks their card (secret word, or "you are the Blender").
 *  2. clues    in turn order each player gives ONE word that hints at the secret word: typed and shown to all, or said
 *              aloud (then the player just taps Done). Chart words and repeats are refused: see ./clue.ts, which only uses
 *              public information. No clue in time = "no clue". The first turn moves on one seat every round, whoever
 *              the Blender is, so the order says nothing about roles.
 *  3. discuss  talk; the vote starts when more than half are ready, or when the time is up.
 *  4. vote     everybody secretly votes for one player. As many are accused as there are Blenders still here, by votes.
 *              Nobody is accused without a vote. Ties: one revote among the tied, then (or at once) turn order.
 *  5. verdict  the votes are counted for all to see: a tie (back to 4), nobody accused, or who is accused and whether
 *              they are a Blender.
 *  6. guess    a caught Blender has one guess at the secret word.
 *  7. result   everything is shown.
 * Scoring: a Blender nobody accused: +2. Caught but names the word: +1. All caught and wrong: every other player +2.
 *
 * Leaving: a Blender who leaves is no longer looked for (this is public: `outed`, and `k` counts those still here). If no
 * Blender is left before the vote is counted, the round is void and is played again. A caught Blender who leaves has lost.
 * Under 3 players the match ends.
 *
 * Pure and deterministic: no DOM, no Math.random (seeded rng in the state), no Date.now (`now` is passed in).
 * The secret cell lives only in privateView until a round's result reveals it (the Blender's `blender` flag too).
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { cleanText, isInt, isIntArray, isObj, pick, bool } from '../util';
import { needed, tally } from '../_secret/count';
import { clueProblem } from './clue';
import { ADULT_TOPICS, TOPICS, type Topic } from './topics';

// ---- content access -----------------------------------------------------------------------------

/** Topic index space: family topics first, then the adult ones. */
export const TOPIC_COUNT = TOPICS.length + ADULT_TOPICS.length;
export const topicAt = (i: number): Topic => (i < TOPICS.length ? TOPICS[i]! : ADULT_TOPICS[i - TOPICS.length]!);
export const GRID = 16;
export const CLUE_MAX = 24;
/** Below this the match ends. */
export const MIN_LIVE = 3;
/** In `clues`: said aloud. ('' = no clue, null = not their turn yet.) */
export const SAID = '✓';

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
/** The count: long enough to see the votes drip and who it is. */
export const VERDICT_MS = 8_000;
export const GUESS_MS = 45_000;
export const RESULT_MS = 25_000;
export const lookMs = (n: number): number => Math.min(50_000, 24_000 + 2_000 * n);

// ---- state --------------------------------------------------------------------------------------

export type Phase = 'look' | 'clues' | 'discuss' | 'vote' | 'verdict' | 'guess' | 'result' | 'over';
/** free: nobody accused them. guessed: caught, named the word. lost: caught, did not. left: gone before being caught. */
export type How = 'free' | 'guessed' | 'lost' | 'left';
export type End = 'rounds' | 'tooFew';

export interface RoundResult {
  /** True if the round was cancelled (no Blender left, or too few players): nobody scores. */
  void: boolean;
  secret: number;
  blenders: Seat[];
  accused: Seat[];
  /** Per Blender (same order as `blenders`). */
  how: How[];
  /** Per Blender: the cell they guessed, -1 = none. */
  guesses: number[];
  /** The final vote: target per seat (-1 = none). */
  votes: number[];
  revoted: boolean;
  townWins: boolean;
  delta: number[];
}

/** One finished round, for the wall at the end. Void rounds are not in it. */
export interface PastRound {
  topic: number;
  secret: number;
  blenders: Seat[];
  how: How[];
  townWins: boolean;
}

export interface Verdict {
  kind: 'tie' | 'none' | 'accused';
  /** Votes per seat in the vote just counted. */
  counts: number[];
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
  /** Per order slot: null = not yet, '' = no clue, SAID = said aloud, else the typed clue. */
  clues: (string | null)[];
  seen: boolean[];
  ready: boolean[];
  votes: number[];
  revote: { cands: Seat[]; secured: Seat[] } | null;
  revoted: boolean;
  verdict: Verdict | null;
  accused: Seat[];
  guessers: Seat[];
  guesses: number[];
  result: RoundResult | null;
  hist: PastRound[];
  /** Who had the first turn this round. */
  starter: Seat;
  end: End | null;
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
  /** Blenders still here this round: how many the vote looks for. */
  k: number;
  /** Players who left this round and turned out to be Blenders. */
  outed: Seat[];
  spoken: boolean;
  order: Seat[];
  turn: number;
  clues: (string | null)[];
  seen: boolean[];
  ready: boolean[];
  /** Vote phase: who has voted (not for whom). */
  voted: boolean[];
  revote: { cands: Seat[]; secured: Seat[] } | null;
  verdict: Verdict | null;
  accused: Seat[];
  /** Accused and really a Blender (public from the verdict on). */
  guessers: Seat[];
  guessed: boolean[];
  timer: Timer | null;
  result: RoundResult | null;
  hist: PastRound[];
  end: End | null;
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
    k: s.blenders.filter((b) => !s.gone[b]).length,
    outed: s.blenders.filter((b) => s.gone[b]),
    spoken: s.spoken,
    order: s.order.slice(),
    turn: s.turn,
    clues: s.clues.slice(),
    seen: s.seen.slice(),
    ready: s.ready.slice(),
    voted: s.votes.map((v) => v >= 0),
    revote: s.revote,
    verdict: s.verdict,
    accused: s.accused.slice(),
    guessers: s.guessers.slice(),
    guessed: s.guesses.map((g) => g >= 0),
    timer: s.timer ? { n: s.tn, limitMs: s.timer.limitMs } : null,
    result: s.result,
    hist: s.hist,
    end: s.end,
    scores: s.scores.slice(),
    gone: s.gone.slice(),
  };
}

export function privateView(s: BIState, seat: Seat): BIPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over' || s.phase === 'result' || s.gone[seat]) return null;
  if (s.blenders.includes(seat)) return { blender: true, mates: s.blenders.filter((x) => x !== seat && !s.gone[x]) };
  return { blender: false, word: s.secret };
}

const PHASES: Phase[] = ['look', 'clues', 'discuss', 'vote', 'verdict', 'guess', 'result', 'over'];
const HOWS: How[] = ['free', 'guessed', 'lost', 'left'];
const isHows = (x: unknown, k: number): x is How[] => Array.isArray(x) && x.length === k && x.every((v) => HOWS.includes(v as How));

const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');

function parseResult(x: unknown, n: number): RoundResult | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || typeof x.void !== 'boolean' || !isInt(x.secret, 0, GRID - 1) || !isIntArray(x.blenders, null, 0, n - 1) || x.blenders.length < 1 || x.blenders.length > 3) return undefined;
  const k = x.blenders.length;
  if (!isIntArray(x.accused, null, 0, n - 1) || x.accused.length > 3) return undefined;
  if (!isHows(x.how, k)) return undefined;
  if (!isIntArray(x.guesses, k, -1, GRID - 1) || !isIntArray(x.votes, n, -1, n - 1) || typeof x.revoted !== 'boolean' || typeof x.townWins !== 'boolean' || !isIntArray(x.delta, n, -100, 100)) return undefined;
  return { void: x.void, secret: x.secret, blenders: x.blenders, accused: x.accused, how: x.how, guesses: x.guesses, votes: x.votes, revoted: x.revoted, townWins: x.townWins, delta: x.delta };
}

function parseHist(x: unknown, n: number): PastRound[] | null {
  if (!Array.isArray(x) || x.length > 7) return null;
  const out: PastRound[] = [];
  for (const r of x) {
    if (!isObj(r) || !isInt(r.topic, 0, TOPIC_COUNT - 1) || !isInt(r.secret, 0, GRID - 1) || !isIntArray(r.blenders, null, 0, n - 1) || r.blenders.length < 1 || r.blenders.length > 3) return null;
    if (!isHows(r.how, r.blenders.length) || typeof r.townWins !== 'boolean') return null;
    out.push({ topic: r.topic, secret: r.secret, blenders: r.blenders, how: r.how, townWins: r.townWins });
  }
  return out;
}

/** Validate an untrusted `{ pub, priv }`. Every field is checked; anything off -> null. */
export function parseView(x: unknown): BIView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100)) return null;
  const n = p.n;
  if (!isInt(p.round, 1, 7) || !isInt(p.rounds, 1, 7) || !PHASES.includes(p.phase as Phase) || !isInt(p.topic, 0, TOPIC_COUNT - 1) || !isInt(p.k, 0, 3) || typeof p.spoken !== 'boolean') return null;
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
  const hist = parseHist(p.hist, n);
  if (!hist || !isIntArray(p.outed, null, 0, n - 1) || p.outed.length > 3 || (p.end !== null && p.end !== 'rounds' && p.end !== 'tooFew')) return null;
  let verdict: Verdict | null = null;
  if (p.verdict !== null) {
    const v = p.verdict;
    if (!isObj(v) || (v.kind !== 'tie' && v.kind !== 'none' && v.kind !== 'accused') || !isIntArray(v.counts, n, 0, n)) return null;
    verdict = { kind: v.kind, counts: v.counts };
  }
  if ((p.phase === 'verdict' && !verdict) || (p.phase === 'result' && !result)) return null;
  const pub: BIPub = {
    n,
    round: p.round,
    rounds: p.rounds,
    phase: p.phase as Phase,
    topic: p.topic,
    k: p.k,
    outed: p.outed,
    spoken: p.spoken,
    order: p.order,
    turn: p.turn,
    clues: clues as (string | null)[],
    seen: p.seen,
    ready: p.ready,
    voted: p.voted,
    revote,
    verdict,
    accused: p.accused,
    guessers: p.guessers,
    guessed: p.guessed,
    timer,
    result,
    hist,
    end: p.end,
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
  // The first turn moves on one seat per round: it must not depend on who the Blender is.
  const after = seats.findIndex((x) => x > s.starter);
  const start = s.starter < 0 ? rng.int(seats.length) : Math.max(0, after);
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
    verdict: null,
    accused: [],
    guessers: [],
    guesses: Array<number>(s.n).fill(-1),
    result: null,
    starter: seats[start]!,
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
    verdict: null,
    accused: [],
    guessers: [],
    guesses: Array<number>(n).fill(-1),
    result: null,
    hist: [],
    starter: -1,
    end: null,
    scores: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
    usedTopics: [],
    tn: 0,
    timer: null,
  };
  return deal(base, 1, now);
}

/** One shared phone has no clock for clues: nobody can be away. */
const clueMs = (s: BIState): number | null => (s.pass ? null : CLUE_MS);

function startClues(s: BIState, now: number): BIState {
  let t: BIState = { ...s, phase: 'clues', turn: 0, clues: s.order.map((): string | null => null), seen: s.seen.map(() => true) };
  t = skipGone(t);
  return t.turn >= t.order.length ? startDiscuss(t, now) : withTimer(t, clueMs(t), now);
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
  return t.turn >= t.order.length ? startDiscuss(t, now) : withTimer(t, clueMs(t), now);
}

function startDiscuss(s: BIState, now: number): BIState {
  return withTimer({ ...s, phase: 'discuss', ready: s.gone.slice() }, s.settings.discuss * 1000, now);
}

function startVote(s: BIState, now: number): BIState {
  return withTimer({ ...s, phase: 'vote', votes: Array<number>(s.n).fill(-1), revote: null, revoted: false, verdict: null, accused: [] }, s.pass ? null : VOTE_MS, now);
}

const turnPos = (s: BIState, seat: Seat): number => {
  const i = s.order.indexOf(seat);
  return i < 0 ? 999 : i;
};

const liveBlenders = (s: BIState): Seat[] => s.blenders.filter((b) => !s.gone[b]);

/** In a revote: who is accused already, who is still in question, and how many of those are to be accused. */
function open(s: BIState): { secured: Seat[]; cands: Seat[]; need: number } {
  const secured = (s.revote?.secured ?? []).filter((i) => !s.gone[i]);
  return { secured, cands: (s.revote?.cands ?? live(s)).filter((i) => !s.gone[i]), need: Math.max(0, liveBlenders(s).length - secured.length) };
}

const verdictOf = (s: BIState, verdict: Verdict, now: number): BIState => withTimer({ ...s, phase: 'verdict', verdict }, s.pass ? null : VERDICT_MS, now);

/** Everybody voted (or `force` on timeout): accuse the most-voted, ask for a revote once, or break the tie by turn order. */
function resolveVote(s: BIState, now: number, force: boolean): BIState {
  const voters = live(s);
  const { secured, cands, need } = open(s);
  // Players left: what the revote was about may have settled itself.
  const settled = s.revote !== null && cands.length <= need;
  if (!force && !settled && need > 0 && voters.some((i) => s.votes[i]! < 0)) return s;
  const { counts } = tally(s.n, s.votes, voters);
  let picked = cands;
  if (!settled) {
    // Nobody is accused without a vote.
    const ranked = cands.filter((i) => counts[i]! > 0).sort((a, b) => counts[b]! - counts[a]! || turnPos(s, a) - turnPos(s, b));
    const edge = counts[ranked[need - 1] ?? -1];
    if (!s.revote && s.settings.tie === 'revote' && need > 0 && ranked.length > need && edge === counts[ranked[need]!]) {
      const revote = { cands: ranked.filter((i) => counts[i] === edge), secured: ranked.filter((i) => counts[i]! > edge!) };
      return verdictOf({ ...s, revote, revoted: true }, { kind: 'tie', counts }, now);
    }
    picked = ranked.slice(0, need);
  }
  const accused = [...secured, ...picked];
  const t: BIState = { ...s, accused, guessers: liveBlenders(s).filter((b) => accused.includes(b)), revote: null };
  return verdictOf(t, { kind: accused.length ? 'accused' : 'none', counts }, now);
}

/** Everyone has seen the count. */
function afterVerdict(s: BIState, now: number): BIState {
  if (s.verdict?.kind === 'tie') return withTimer({ ...s, phase: 'vote', verdict: null, votes: Array<number>(s.n).fill(-1) }, s.pass ? null : REVOTE_MS, now);
  if (s.guessers.length === 0) return finishRound(s, now);
  return withTimer({ ...s, phase: 'guess' }, s.pass ? null : GUESS_MS, now);
}

/** Score the round and show the result. */
function finishRound(s: BIState, now: number, voided = false): BIState {
  const how: How[] = s.blenders.map((b) => {
    if (!s.accused.includes(b)) return s.gone[b] ? 'left' : voided ? 'lost' : 'free';
    return s.guesses[b] === s.secret ? 'guessed' : 'lost';
  });
  const townWins = !voided && how.includes('lost') && how.every((h) => h === 'lost' || h === 'left');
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
  const hist = voided ? s.hist : [...s.hist, { topic: s.topic, secret: s.secret, blenders: result.blenders, how, townWins }];
  return withTimer({ ...s, phase: 'result', result, hist, scores: s.scores.map((v, i) => v + delta[i]!) }, s.pass ? null : RESULT_MS, now);
}

const endMatch = (s: BIState, end: End): BIState => ({ ...s, phase: 'over', end, timer: null, tn: s.tn + 1 });

function nextRound(s: BIState, now: number): BIState {
  if (live(s).length < MIN_LIVE) return endMatch(s, 'tooFew');
  // A cancelled round is played again.
  if (s.result?.void) return deal(s, s.round, now);
  if (s.round >= s.settings.rounds) return endMatch(s, 'rounds');
  return deal(s, s.round + 1, now);
}

/** More than half of the players still here are ready. */
const enoughReady = (s: BIState): boolean => {
  const l = live(s);
  return l.filter((i) => s.ready[i]).length >= needed(l.length, 1 / 2);
};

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
      if (clueProblem(a.text, topicAt(s.topic).words, s.clues)) return null;
      return advanceTurn(s, a.text, now);
    case 'done':
      if (s.phase !== 'clues' || !s.spoken || s.order[s.turn] !== seat) return null;
      return advanceTurn(s, SAID, now);
    case 'ready': {
      if (s.phase !== 'discuss' || s.ready[seat]) return null;
      if (s.pass) return startVote(s, now);
      const ready = s.ready.slice();
      ready[seat] = true;
      const t = { ...s, ready };
      return enoughReady(t) ? startVote(t, now) : t;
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
      return s.phase === 'result' ? nextRound(s, now) : s.phase === 'verdict' ? afterVerdict(s, now) : null;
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
    case 'verdict':
      return afterVerdict(s, now);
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
  let t: BIState = { ...s, gone, seen: s.seen.map((v, i) => v || i === seat) };
  if (s.phase === 'over' || s.phase === 'result') return t;
  // Once the votes are counted the round can be finished, whoever goes.
  const counted = s.phase === 'guess' || (s.phase === 'verdict' && s.verdict?.kind !== 'tie');
  if (!counted) {
    if (live(t).length < MIN_LIVE) return endMatch(finishRound(t, now, true), 'tooFew');
    if (liveBlenders(t).length === 0) return finishRound(t, now, true);
  }
  switch (t.phase) {
    case 'look':
      return t.seen.every(Boolean) ? startClues(t, now) : t;
    case 'clues':
      return t.order[t.turn] === seat ? advanceTurn(t, '', now) : t;
    case 'discuss':
      return enoughReady(t) ? startVote(t, now) : t;
    case 'vote':
      // Whoever had voted for them may choose again.
      return resolveVote({ ...t, votes: t.votes.map((v) => (v === seat ? -1 : v)) }, now, false);
    case 'verdict': {
      if (t.verdict?.kind === 'tie') {
        const { cands, secured, need } = open(t);
        return cands.length <= need || need === 0 ? resolveVote(t, now, true) : { ...t, revote: { cands, secured } };
      }
      const hit = t.guessers.includes(seat);
      t = { ...t, guessers: t.guessers.filter((g) => g !== seat) };
      return hit && t.guessers.length === 0 ? finishRound(t, now) : t;
    }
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
  const at = `Round ${p.round} of ${p.rounds}`;
  const base = { scores: p.scores, outcome: null, passTo: null };
  switch (p.phase) {
    case 'look': {
      const todo = all.filter((i) => !p.seen[i]);
      return { ...base, toAct: todo, passTo: todo[0] ?? null, status: `${at} · look at your card` };
    }
    case 'clues': {
      const cur = p.order[p.turn];
      return { ...base, toAct: cur !== undefined ? [cur] : [], turnText: 'Your clue!', status: `${at} · clues` };
    }
    case 'discuss':
      return { ...base, toAct: all.filter((i) => !p.ready[i]), quiet: true, status: `${at} · talk it over` };
    case 'vote': {
      const todo = all.filter((i) => !p.voted[i]);
      return { ...base, toAct: todo, passTo: todo[0] ?? null, lingerMs: 1200, status: `${at} · ${p.revote ? 'vote again' : 'vote'}` };
    }
    case 'verdict':
      return { ...base, toAct: all, quiet: true, status: `${at} · the count` };
    case 'guess': {
      const todo = p.guessers.filter((i) => !p.guessed[i]);
      return { ...base, toAct: todo, passTo: todo[0] ?? null, lingerMs: 1200, turnText: 'One last guess!', status: `${at} · last guess` };
    }
    case 'result':
      return { ...base, toAct: all, quiet: true, status: `${at} · result` };
    case 'over':
      return { ...base, toAct: [], status: 'Game over', outcome: outcome(p), endMs: p.end === 'tooFew' ? 3000 : 900 };
  }
}

/** Only players who are still here can win. */
function outcome(p: BIPub): Outcome {
  const here = range(p.n).filter((i) => !p.gone[i]);
  const top = Math.max(0, ...here.map((i) => p.scores[i]!));
  const winners = top > 0 ? here.filter((i) => p.scores[i] === top) : [];
  const played = p.hist.length;
  const rounds = `${played} round${played === 1 ? '' : 's'}`;
  const best = `Top score: ${top} point${top === 1 ? '' : 's'} after ${rounds}.`;
  if (p.end !== 'tooFew') return { winners, text: best };
  const why = `Fewer than ${MIN_LIVE} players are left, so the match stopped early.`;
  return winners.length ? { winners, text: `${why} ${best}` } : { winners, title: 'The match ended early', text: played ? `${why} Nobody had scored.` : `${why} No round was finished.` };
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
