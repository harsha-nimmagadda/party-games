/**
 * SKETCH RUSH engine: draw-and-guess.
 *
 * Turns rotate: each live player draws once per round (in very big rooms at most MAX_DRAWERS_PER_ROUND people draw
 * per round, the rotation carries on in the next round). A turn:
 *  - pick   : the drawer privately chooses 1 of 3 words (PICK_MS, then the first choice is taken).
 *  - draw   : the drawer draws; every finished stroke is an action and is appended to the PUBLIC stroke list, so
 *             guessers watch the picture grow live. Everyone else types guesses. Wrong guesses go to a public feed;
 *             a correct guess is never broadcast as text (the feed says "Mia got it!"); a near miss (edit distance
 *             1-2, or containing the word) is hidden from the feed and gives only that guesser a private "so close!".
 *             The word's shape (blanks) is public from the start; a letter is revealed at 50% and another at 75% of
 *             the clock (never the last letters). The turn ends when every guesser got it, or on time.
 *  - reveal : the word is shown with the points of the turn (REVEAL_MS or {t:'next'} from anyone).
 * Scoring: a correct guesser gets 3 + up to 5 for speed + 3/2/1 for being 1st/2nd/3rd; the drawer gets 2 per
 * correct guesser (max 16).
 *
 * Size: strokes are kept encoded (src/party/draw.ts encodeStrokes, one string per stroke) and capped at
 * STROKE_CHARS / MAX_PUB_STROKES so the public view stays <= 24 KB at 50 players ("canvas full" past that).
 * Pure and deterministic: seeded rng in the state, `now` passed in.
 */
import { wordPool, pickDistinct, type CategoryId, type Difficulty } from '../../content/words';
import { decodeStrokes } from '../../party/draw';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, cleanText, isInt, isObj, isStr, normalizeWord, pick, sameWord } from '../util';

// ---- settings ---------------------------------------------------------------------------------

export type WordSet = 'all' | 'nature' | 'everyday' | 'people' | 'fun';
export type Level = 'easy' | 'mixed' | 'hard';

export interface SRSettings {
  rounds: 1 | 2 | 3;
  seconds: 60 | 80 | 100;
  level: Level;
  words: WordSet;
  adult: boolean;
}

export const DEFAULT_SETTINGS: SRSettings = { rounds: 2, seconds: 80, level: 'mixed', words: 'all', adult: false };

export function parseSettings(x: unknown): SRSettings {
  const o = isObj(x) ? x : {};
  return {
    rounds: pick(o.rounds, [1, 2, 3] as const, DEFAULT_SETTINGS.rounds),
    seconds: pick(o.seconds, [60, 80, 100] as const, DEFAULT_SETTINGS.seconds),
    level: pick(o.level, ['easy', 'mixed', 'hard'] as const, DEFAULT_SETTINGS.level),
    words: pick(o.words, ['all', 'nature', 'everyday', 'people', 'fun'] as const, DEFAULT_SETTINGS.words),
    adult: bool(o.adult, false),
  };
}

export const WORD_SETS: Record<WordSet, { name: string; cats: CategoryId[] | null }> = {
  all: { name: 'Everything', cats: null },
  nature: { name: 'Animals & nature', cats: ['animals', 'nature'] },
  everyday: { name: 'Food & home', cats: ['food', 'home', 'clothing'] },
  people: { name: 'People & places', cats: ['jobs', 'places', 'transport', 'actions', 'sports'] },
  fun: { name: 'Fun & fantasy', cats: ['fantasy', 'entertainment', 'sports'] },
};

const LEVELS: Record<Level, Difficulty[]> = { easy: ['easy'], mixed: ['easy', 'medium'], hard: ['medium', 'hard'] };

/** The words a match can draw from (never empty: falls back to all family words). */
export function poolFor(s: SRSettings): string[] {
  const cats = WORD_SETS[s.words].cats ?? undefined;
  let list = wordPool({ categories: cats, difficulty: LEVELS[s.level], adult: s.adult }).map((e) => e.w);
  if (list.length < 12) list = wordPool({ adult: s.adult }).map((e) => e.w);
  return list.filter((w) => w.length <= WORD_MAX);
}

// ---- constants --------------------------------------------------------------------------------

export const PICK_MS = 15_000;
export const REVEAL_MS = 7_000;
/** Minimum gap between two guesses of one player (anti-spam). */
export const GUESS_GAP_MS = 400;
export const GUESS_MAX = 40;
export const WORD_MAX = 32;
export const FEED_MAX = 30;
/** Budget for the encoded strokes in the public view (sum of string lengths) and their count. */
export const STROKE_CHARS = 15_000;
export const MAX_PUB_STROKES = 300;
/** One stroke action: encoded size cap (an action must stay <= 4 KB) and points cap. */
export const STROKE_ACTION_CHARS = 3_500;
export const MAX_DRAWERS_PER_ROUND = 16;
export const CHOICES = 3;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'pick' | 'draw' | 'reveal' | 'over';
export type EndWhy = 'all' | 'time' | 'left';

export interface FeedItem {
  s: Seat;
  /** A wrong guess (shown). Absent when `ok`. */
  g?: string;
  /** This player got it. */
  ok?: true;
}

export interface TurnResult {
  word: string;
  drawer: Seat;
  why: EndWhy;
  delta: number[];
}

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface SRState {
  n: number;
  settings: SRSettings;
  rng: number;
  phase: Phase;
  round: number;
  /** Drawing rotation (all seats, shuffled once) and where the next round's plan starts in it. */
  order: Seat[];
  rot: number;
  /** This round's drawers (in order) and the index of the current one. */
  plan: Seat[];
  pos: number;
  drawer: Seat;
  choices: string[];
  word: string;
  /** Letter positions in reveal order (secret), and how many are revealed. */
  hintOrder: number[];
  shown: number;
  strokes: string[];
  strokeChars: number;
  /** Order in which each seat guessed this turn (0 = first), -1 = not yet. */
  guessed: number[];
  feed: FeedItem[];
  /** Total feed items ever (lets UIs spot new ones). */
  feedN: number;
  /** Private near-miss per seat: the guess and a counter. */
  close: ({ g: string; n: number } | null)[];
  lastGuess: number[];
  clock: Clock;
  delta: number[];
  result: TurnResult | null;
  scores: number[];
  gone: boolean[];
  used: string[];
}

// ---- actions ----------------------------------------------------------------------------------

export type SRAction =
  | { t: 'pick'; i: number }
  | { t: 'stroke'; i: number; d: string }
  | { t: 'undo'; k: number }
  | { t: 'guess'; g: string }
  | { t: 'next' };

const B64URL = /^[A-Za-z0-9_-]+$/;

export function parseAction(x: unknown): SRAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'pick':
      return isInt(x.i, 0, CHOICES - 1) ? { t: 'pick', i: x.i } : null;
    case 'stroke': {
      if (!isInt(x.i, 0, MAX_PUB_STROKES - 1) || typeof x.d !== 'string' || x.d.length > STROKE_ACTION_CHARS || !B64URL.test(x.d)) return null;
      const st = decodeStrokes(x.d, { maxStrokes: 1, maxPoints: 1500 });
      return st && st.length === 1 ? { t: 'stroke', i: x.i, d: x.d } : null;
    }
    case 'undo':
      return isInt(x.k, 0, MAX_PUB_STROKES) ? { t: 'undo', k: x.k } : null;
    case 'guess': {
      const g = cleanText(x.g, GUESS_MAX);
      return g ? { t: 'guess', g } : null;
    }
    case 'next':
      return { t: 'next' };
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

export interface SRPub {
  n: number;
  round: number;
  rounds: number;
  turn: number;
  turns: number;
  phase: Phase;
  drawer: Seat;
  timer: { n: number; limitMs: number } | null;
  /** The word's shape: '_' per hidden letter, revealed letters, spaces / punctuation as is. null outside draw. */
  mask: string | null;
  strokes: string[];
  /** The canvas hit its size budget: no new strokes until undo / clear. */
  full: boolean;
  guessed: number[];
  feed: FeedItem[];
  feedN: number;
  result: TurnResult | null;
  scores: number[];
  gone: boolean[];
}

/** Small per-seat secrets (<= 300 bytes). */
export interface SRPriv {
  /** Drawer while picking. */
  choices?: string[];
  /** Drawer while drawing; guessers who already got it. */
  word?: string;
  /** Your latest near miss (counter changes on each new one). */
  close?: { g: string; n: number };
}

export type SRView = PartyView<SRPub, SRPriv>;

export function maskOf(word: string, shownPos: readonly number[]): string {
  return Array.from(word)
    .map((ch, i) => (isLetter(ch) && !shownPos.includes(i) ? '_' : ch))
    .join('');
}

const isLetter = (ch: string) => /[\p{L}\p{N}]/u.test(ch);

export function publicView(s: SRState): SRPub {
  const clk = s.phase === 'over' ? null : s.clock;
  return {
    n: s.n,
    round: s.round,
    rounds: s.settings.rounds,
    turn: s.pos + 1,
    turns: s.plan.length,
    phase: s.phase,
    drawer: s.drawer,
    timer: clk ? { n: clk.n, limitMs: clk.limitMs } : null,
    mask: s.phase === 'draw' ? maskOf(s.word, s.hintOrder.slice(0, s.shown)) : null,
    strokes: s.strokes.slice(),
    full: isFull(s),
    guessed: s.guessed.slice(),
    feed: s.feed.slice(),
    feedN: s.feedN,
    result: s.result,
    scores: s.scores.slice(),
    gone: s.gone.slice(),
  };
}

const isFull = (s: SRState) => s.strokes.length >= MAX_PUB_STROKES || s.strokeChars >= STROKE_CHARS - 300;

export function privateView(s: SRState, seat: Seat): SRPriv | null {
  if (seat < 0 || seat >= s.n || s.phase === 'over' || s.phase === 'reveal') return null;
  const out: SRPriv = {};
  if (seat === s.drawer) {
    if (s.phase === 'pick') out.choices = s.choices.slice();
    else out.word = s.word;
  } else if (s.phase === 'draw') {
    if (s.guessed[seat]! >= 0) out.word = s.word;
    const c = s.close[seat];
    if (c) out.close = { g: c.g, n: c.n };
  }
  return out.choices || out.word || out.close ? out : null;
}

const PHASES: Phase[] = ['pick', 'draw', 'reveal', 'over'];
const WHYS: EndWhy[] = ['all', 'time', 'left'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const intArr = (x: unknown, n: number, min: number, max: number): x is number[] => Array.isArray(x) && x.length === n && x.every((v) => isInt(v, min, max));

/** Remembers stroke strings that decoded fine (parseView runs on every update; strokes rarely change). */
const okStrokes = new Set<string>();
function strokeOk(d: unknown): d is string {
  if (typeof d !== 'string' || d.length === 0 || d.length > STROKE_ACTION_CHARS) return false;
  if (okStrokes.has(d)) return true;
  if (!B64URL.test(d)) return false;
  const st = decodeStrokes(d, { maxStrokes: 1, maxPoints: 1500 });
  if (!st || st.length !== 1) return false;
  if (okStrokes.size > 4000) okStrokes.clear();
  okStrokes.add(d);
  return true;
}

export function parseView(x: unknown): SRView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 2, 100)) return null;
  const n = p.n;
  if (!isInt(p.rounds, 1, 3) || !isInt(p.round, 1, 3) || !isInt(p.turns, 0, 100) || !isInt(p.turn, 0, 100)) return null;
  if (!PHASES.includes(p.phase as Phase) || !isInt(p.drawer, 0, n - 1)) return null;
  let timer: SRPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!(p.mask === null || (isStr(p.mask, WORD_MAX * 2) && p.mask.length > 0))) return null;
  if (!Array.isArray(p.strokes) || p.strokes.length > MAX_PUB_STROKES || !p.strokes.every(strokeOk)) return null;
  if (p.strokes.reduce((a: number, d: string) => a + d.length, 0) > STROKE_CHARS + STROKE_ACTION_CHARS) return null;
  if (typeof p.full !== 'boolean' || !intArr(p.guessed, n, -1, 99) || !boolArr(p.gone, n) || !intArr(p.scores, n, 0, 100_000)) return null;
  if (!Array.isArray(p.feed) || p.feed.length > FEED_MAX || !isInt(p.feedN, 0, 1e9)) return null;
  const feed: FeedItem[] = [];
  for (const f of p.feed) {
    if (!isObj(f) || !isInt(f.s, 0, n - 1)) return null;
    if (f.ok === true && f.g === undefined) feed.push({ s: f.s, ok: true });
    else if (f.ok === undefined && isStr(f.g, GUESS_MAX) && f.g.length > 0) feed.push({ s: f.s, g: f.g });
    else return null;
  }
  let result: TurnResult | null = null;
  if (p.result !== null) {
    const r = p.result;
    if (!isObj(r) || !isStr(r.word, WORD_MAX) || !isInt(r.drawer, 0, n - 1) || !WHYS.includes(r.why as EndWhy) || !intArr(r.delta, n, 0, 1000)) return null;
    result = { word: r.word, drawer: r.drawer, why: r.why as EndWhy, delta: r.delta };
  }
  const pub: SRPub = {
    n,
    round: p.round,
    rounds: p.rounds,
    turn: p.turn,
    turns: p.turns,
    phase: p.phase as Phase,
    drawer: p.drawer,
    timer,
    mask: p.mask as string | null,
    strokes: p.strokes as string[],
    full: p.full,
    guessed: p.guessed,
    feed,
    feedN: p.feedN,
    result,
    scores: p.scores,
    gone: p.gone,
  };
  let priv: SRPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q)) return null;
    priv = {};
    if (q.choices !== undefined) {
      if (!Array.isArray(q.choices) || q.choices.length < 1 || q.choices.length > CHOICES || !q.choices.every((c) => isStr(c, WORD_MAX) && c.length > 0)) return null;
      priv.choices = q.choices as string[];
    }
    if (q.word !== undefined) {
      if (!isStr(q.word, WORD_MAX) || !q.word) return null;
      priv.word = q.word;
    }
    if (q.close !== undefined) {
      const c = q.close;
      if (!isObj(c) || !isStr(c.g, GUESS_MAX) || !isInt(c.n, 0, 1e6)) return null;
      priv.close = { g: c.g, n: c.n };
    }
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const liveSeats = (s: SRState): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i]);
const guessers = (s: SRState): Seat[] => liveSeats(s).filter((i) => i !== s.drawer);

/** Levenshtein distance (inputs are short: guesses are capped at 40 chars). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/** How a guess relates to the word: correct, a near miss (kept private), or plainly wrong (shown in the feed). */
export function judgeGuess(guess: string, word: string): 'right' | 'close' | 'wrong' {
  if (sameWord(guess, word)) return 'right';
  const g = normalizeWord(guess, { plural: true });
  const w = normalizeWord(word, { plural: true });
  if (!g || !w) return 'wrong';
  // Containing the word ("is it a cat?") must never be broadcast.
  if (w.length >= 3 && g.includes(w)) return 'close';
  const d = editDistance(g, w);
  const tol = w.length >= 6 ? 2 : w.length >= 3 ? 1 : 0;
  return d <= tol ? 'close' : 'wrong';
}

/** Letters revealed at a fraction of the clock: 1 at 50% (4+ letters), 2 at 75% (6+ letters; 1 for 3-5). */
export function hintsAt(letters: number, frac: number): number {
  let k = 0;
  if (frac >= 0.5 && letters >= 4) k = 1;
  if (frac >= 0.75) k = letters >= 6 ? 2 : letters >= 3 ? 1 : 0;
  return k;
}

/** Points for a correct guess: 3 + speed (up to 5) + 3/2/1 for the first three. */
export function guessPoints(leftFrac: number, order: number): number {
  return 3 + Math.ceil(5 * Math.max(0, Math.min(1, leftFrac))) + Math.max(0, 3 - order);
}
export const DRAWER_PER_GUESS = 2;
export const DRAWER_MAX = 16;

/** Next round's drawers: the next (up to MAX_DRAWERS_PER_ROUND) live seats of the rotation. */
function planRound(s: SRState, round: number): SRState {
  const plan: Seat[] = [];
  let rot = s.rot;
  for (let k = 0; k < s.order.length && plan.length < MAX_DRAWERS_PER_ROUND; k++) {
    const seat = s.order[(s.rot + k) % s.order.length]!;
    rot = (s.rot + k + 1) % s.order.length;
    if (!s.gone[seat]) plan.push(seat);
  }
  return { ...s, round, plan, pos: -1, rot };
}

/** Start the next turn (next live drawer of the plan; new round / game over when the plan is done). */
function startTurn(s: SRState, now: number): SRState {
  if (liveSeats(s).length < 2) return { ...s, phase: 'over' };
  let pos = s.pos + 1;
  while (pos < s.plan.length && s.gone[s.plan[pos]!]) pos++;
  if (pos >= s.plan.length) {
    if (s.round >= s.settings.rounds) return { ...s, phase: 'over' };
    const t = planRound(s, s.round + 1);
    return t.plan.length ? startTurn(t, now) : { ...t, phase: 'over' };
  }
  const drawer = s.plan[pos]!;
  const rng = makeRng(s.rng);
  const pool = poolFor(s.settings);
  let used = s.used;
  let choices = pickDistinct(rng, pool, CHOICES, used);
  if (choices.length < CHOICES) {
    used = [];
    choices = pickDistinct(rng, pool, CHOICES);
  }
  const n = s.clock.n + 1;
  return {
    ...s,
    rng: rng.state(),
    phase: 'pick',
    pos,
    drawer,
    choices,
    word: '',
    hintOrder: [],
    shown: 0,
    strokes: [],
    strokeChars: 0,
    guessed: Array<number>(s.n).fill(-1),
    feed: [],
    close: Array(s.n).fill(null),
    clock: { n, limitMs: PICK_MS, endsAt: now + PICK_MS },
    delta: Array<number>(s.n).fill(0),
    result: null,
    used: [...used, ...choices],
  };
}

function chooseWord(s: SRState, i: number, now: number): SRState {
  const word = s.choices[i] ?? s.choices[0]!;
  const rng = makeRng(s.rng);
  const letters = Array.from(word)
    .map((ch, k) => (isLetter(ch) ? k : -1))
    .filter((k) => k >= 0);
  const hintOrder = shuffle(letters, rng);
  const ms = s.settings.seconds * 1000;
  return { ...s, rng: rng.state(), phase: 'draw', word, choices: [], hintOrder, shown: 0, clock: { n: s.clock.n + 1, limitMs: ms, endsAt: now + ms } };
}

function endTurn(s: SRState, why: EndWhy, now: number): SRState {
  const delta = s.delta.slice();
  const right = s.guessed.filter((g) => g >= 0).length;
  if (why !== 'left' && !s.gone[s.drawer]) delta[s.drawer] = Math.min(DRAWER_MAX, DRAWER_PER_GUESS * right);
  const n = s.clock.n + 1;
  return {
    ...s,
    phase: 'reveal',
    delta,
    scores: s.scores.map((v, i) => v + (i === s.drawer ? delta[i]! : 0)),
    result: { word: s.word || s.choices[0] || '?', drawer: s.drawer, why, delta },
    clock: { n, limitMs: REVEAL_MS, endsAt: now + REVEAL_MS },
  };
}

const afterReveal = startTurn;

export function init(players: PlayerInfo[], settings: SRSettings, seed: number, now: number, _mode: PlayMode = 'online'): SRState {
  const n = players.length;
  const rng = makeRng(seed >>> 0);
  const order = shuffle(
    players.map((p) => p.seat),
    rng,
  );
  const base: SRState = {
    n,
    settings: parseSettings(settings),
    rng: rng.state(),
    phase: 'pick',
    round: 1,
    order,
    rot: 0,
    plan: [],
    pos: -1,
    drawer: order[0] ?? 0,
    choices: [],
    word: '',
    hintOrder: [],
    shown: 0,
    strokes: [],
    strokeChars: 0,
    guessed: Array<number>(n).fill(-1),
    feed: [],
    feedN: 0,
    close: Array(n).fill(null),
    lastGuess: Array<number>(n).fill(-1e12),
    clock: { n: 0, limitMs: 0, endsAt: null },
    delta: Array<number>(n).fill(0),
    result: null,
    scores: Array<number>(n).fill(0),
    gone: Array<boolean>(n).fill(false),
    used: [],
  };
  return startTurn(planRound(base, 1), now);
}

function pushFeed(s: SRState, item: FeedItem): Pick<SRState, 'feed' | 'feedN'> {
  const feed = [...s.feed, item];
  return { feed: feed.length > FEED_MAX ? feed.slice(feed.length - FEED_MAX) : feed, feedN: s.feedN + 1 };
}

export function apply(s: SRState, seat: Seat, a: SRAction, now: number): SRState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'pick':
      if (s.phase !== 'pick' || seat !== s.drawer || a.i >= s.choices.length) return null;
      return chooseWord(s, a.i, now);
    case 'stroke': {
      if (s.phase !== 'draw' || seat !== s.drawer) return null;
      // `i` is the stroke's index on the drawer's pad: a stale resend of a stroke we already have is ignored.
      if (a.i < s.strokes.length || s.strokes.length >= MAX_PUB_STROKES || s.strokeChars + a.d.length > STROKE_CHARS) return null;
      return { ...s, strokes: [...s.strokes, a.d], strokeChars: s.strokeChars + a.d.length };
    }
    case 'undo': {
      if (s.phase !== 'draw' || seat !== s.drawer || a.k >= s.strokes.length) return null;
      const strokes = s.strokes.slice(0, a.k);
      return { ...s, strokes, strokeChars: strokes.reduce((x, d) => x + d.length, 0) };
    }
    case 'guess': {
      if (s.phase !== 'draw' || seat === s.drawer || s.guessed[seat]! >= 0 || now - s.lastGuess[seat]! < GUESS_GAP_MS) return null;
      const lastGuess = s.lastGuess.slice();
      lastGuess[seat] = now;
      const verdict = judgeGuess(a.g, s.word);
      if (verdict === 'wrong') return { ...s, lastGuess, ...pushFeed(s, { s: seat, g: a.g }) };
      if (verdict === 'close') {
        const close = s.close.slice();
        close[seat] = { g: a.g, n: (s.close[seat]?.n ?? 0) + 1 };
        return { ...s, lastGuess, close };
      }
      const order = s.guessed.filter((g) => g >= 0).length;
      const guessed = s.guessed.slice();
      guessed[seat] = order;
      const left = Math.max(0, (s.clock.endsAt ?? now) - now);
      const pts = guessPoints(s.clock.limitMs > 0 ? left / s.clock.limitMs : 0, order);
      const delta = s.delta.slice();
      delta[seat] = pts;
      const scores = s.scores.slice();
      scores[seat] = scores[seat]! + pts;
      const close = s.close.slice();
      close[seat] = null;
      const t: SRState = { ...s, lastGuess, guessed, delta, scores, close, ...pushFeed(s, { s: seat, ok: true }) };
      return allGuessed(t) ? endTurn(t, 'all', now) : t;
    }
    case 'next':
      return s.phase === 'reveal' ? afterReveal(s, now) : null;
  }
}

const allGuessed = (s: SRState) => {
  const g = guessers(s);
  return g.length > 0 && g.every((i) => s.guessed[i]! >= 0);
};

export function tick(s: SRState, now: number): SRState | null {
  const end = s.clock.endsAt;
  switch (s.phase) {
    case 'pick':
      return end !== null && now >= end ? chooseWord(s, 0, now) : null;
    case 'draw': {
      if (end !== null && now >= end) return endTurn(s, 'time', now);
      const frac = s.clock.limitMs > 0 && end !== null ? 1 - (end - now) / s.clock.limitMs : 0;
      const want = Math.min(hintsAt(s.hintOrder.length, frac), s.hintOrder.length);
      return want > s.shown ? { ...s, shown: want } : null;
    }
    case 'reveal':
      return end !== null && now >= end ? afterReveal(s, now) : null;
    case 'over':
      return null;
  }
}

export function leave(s: SRState, seat: Seat, now: number): SRState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: SRState = { ...s, gone };
  if (s.phase === 'over' || s.phase === 'reveal') return t;
  if (liveSeats(t).length < 2) return { ...endTurn(t, 'left', now), phase: 'over' };
  if (seat === s.drawer) {
    // No word was chosen yet: skip straight on; otherwise show the word.
    if (s.phase === 'pick') return startTurn(t, now);
    return endTurn(t, 'left', now);
  }
  if (s.phase === 'draw' && allGuessed(t)) return endTurn(t, 'all', now);
  return t;
}

export function summary(p: SRPub): ViewSummary {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  let status = `Round ${p.round} of ${p.rounds}`;
  switch (p.phase) {
    case 'pick':
      toAct = p.gone[p.drawer] ? [] : [p.drawer];
      status += ' · choosing a word';
      break;
    case 'draw':
      toAct = all.filter((i) => i === p.drawer || p.guessed[i]! < 0);
      status += ' · guess the drawing!';
      break;
    case 'reveal':
      toAct = all;
      status += ' · reveal';
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return { toAct, status, scores: p.scores, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: SRPub): Outcome {
  const top = Math.max(0, ...p.scores);
  const winners = top > 0 ? p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0) : [];
  return { winners, text: top > 0 ? `Top score: ${top} points` : 'Nobody scored this time' };
}

export const engine: GameEngine<SRState, SRAction, SRPub, SRPriv, SRSettings> = {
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
