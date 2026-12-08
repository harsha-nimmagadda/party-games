/**
 * DOODLE TELEPHONE engine: a draw / guess chain.
 *
 * Every player owns a BOOK. In the SETUP phase each player picks one of two secret words dealt to them (or, with the
 * "write your own" setting, writes a prompt). Then the books travel round the table for a number of STEPS. In every
 * step all players work at the same time: whoever holds a book whose last entry is text DRAWS it; whoever holds a
 * book whose last entry is a drawing GUESSES it (seeing only that drawing). The step ends when everyone submitted or
 * the timer runs out (a drawing is submitted as it is, a missing guess counts as "(no guess)").
 * Book b at step k is held by seat (b + k) % n. The number of entries is always even so every book ends on a guess:
 * with an even table on "full circle" the owner draws their own word first (k starts at 0), otherwise k starts at 1.
 * A player who leaves is skipped: the book simply passes them by (no entry), so its chain continues unharmed.
 *
 * REVEAL: books are shown one at a time, entry by entry; anyone taps Next (the action names the position it saw, so
 * double taps never skip). When a book is fully shown everyone may star one drawing and one guess (not their own).
 * Stars are the only points; the most-starred players "win".
 *
 * Views: during play the public view only says who is busy / done. Each seat's private view holds the ONE item it
 * must respond to (the previous text or drawing). During the reveal the public view carries only the current book,
 * with drawings only for the newest two entries (UIs cache the ones they already saw) to stay <= 24 KB.
 */
import { pickDistinct } from '../../content/pick';
import { wordPool, type Difficulty } from '../../content/words';
import { decodeStrokes, encodeStrokes, simplify } from '../../party/draw';
import { makeRng } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, cleanText, isInt, isObj, isStr, pick } from '../util';

// ---- settings ---------------------------------------------------------------------------------

export interface DTSettings {
  /** 'pick' = choose 1 of 2 dealt words; 'write' = write your own prompt (the dealt words are suggestions). */
  prompts: 'pick' | 'write';
  drawSec: 60 | 90 | 120;
  guessSec: 30 | 45 | 60;
  /** Entries per book after the prompt: 'full' = all the way round the table, or at most 4 / 6. */
  length: 'full' | 4 | 6;
  words: 'easy' | 'mixed' | 'hard';
  adult: boolean;
}

export const DEFAULT_SETTINGS: DTSettings = { prompts: 'pick', drawSec: 90, guessSec: 45, length: 'full', words: 'mixed', adult: false };

export function parseSettings(x: unknown): DTSettings {
  const o = isObj(x) ? x : {};
  return {
    prompts: pick(o.prompts, ['pick', 'write'] as const, DEFAULT_SETTINGS.prompts),
    drawSec: pick(o.drawSec, [60, 90, 120] as const, DEFAULT_SETTINGS.drawSec),
    guessSec: pick(o.guessSec, [30, 45, 60] as const, DEFAULT_SETTINGS.guessSec),
    length: pick(o.length, ['full', 4, 6] as const, DEFAULT_SETTINGS.length),
    words: pick(o.words, ['easy', 'mixed', 'hard'] as const, DEFAULT_SETTINGS.words),
    adult: bool(o.adult, false),
  };
}

const DIFF: Record<DTSettings['words'], Difficulty[]> = { easy: ['easy'], mixed: ['easy', 'medium'], hard: ['medium', 'hard'] };

// ---- constants --------------------------------------------------------------------------------

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 12;
export const SETUP_MS = 45_000;
export const SETUP_WRITE_MS = 75_000;
/** Hidden extra time after a step's countdown so phones can auto-submit what they have. */
export const GRACE_MS = 3_000;
/** Max chars of a prompt / guess. */
export const TEXT_MAX = 40;
/** Max encoded drawing size (chars). Bigger sketches are simplified, then refused. */
export const DRAW_CAP = 6_000;
/** Hard cap on the raw drawing string we even try to decode. */
const DRAW_RAW_MAX = 24_000;

/** How many entries (after the prompt) each book gets with `n` players, and the first step offset. */
export function bookPlan(n: number, length: DTSettings['length']): { len: number; k0: number } {
  const round = n % 2 === 0 ? n : n - 1; // even, so every book ends with a guess
  const len = length === 'full' ? round : Math.min(length, round);
  return { len, k0: len === n ? 0 : 1 };
}

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'setup' | 'play' | 'reveal' | 'over';
/** p = prompt (text), d = drawing (encoded strokes, '' = blank), g = guess (text, '' = no guess). */
export type EntryKind = 'p' | 'd' | 'g';

export interface Entry {
  k: EntryKind;
  by: Seat;
  v: string;
}

export interface Clock {
  n: number;
  limitMs: number;
  /** Host time when the phase really ends (includes GRACE_MS during play). State only. */
  endsAt: number | null;
}

export interface DTState {
  n: number;
  settings: DTSettings;
  rng: number;
  phase: Phase;
  /** Two dealt words per seat. */
  deal: string[][];
  /** Book per owner seat. Entry 0 is the prompt (set during setup). */
  books: Entry[][];
  len: number;
  k0: number;
  /** Play: step index 0..len-1. */
  step: number;
  /** Play: holder seat per book this step (-1 = skipped). */
  holder: number[];
  /** Play: submitted value per book this step (null = not yet). */
  subs: (string | null)[];
  clock: Clock;
  gone: boolean[];
  /** Reveal: book shown (owner seat) and the last revealed entry index. */
  rb: number;
  ri: number;
  /** Stars: per book, per voter seat: [drawing entry index, guess entry index] (-1 = none). */
  stars: [number, number][][];
}

// ---- actions ----------------------------------------------------------------------------------

export type DTAction =
  | { t: 'pick'; i: 0 | 1 }
  | { t: 'write'; text: string }
  | { t: 'draw'; step: number; d: string }
  | { t: 'guess'; step: number; text: string }
  | { t: 'next'; book: number; idx: number }
  | { t: 'star'; book: number; entry: number };

/** Validate / shrink an untrusted drawing: simplify a too-big sketch, then drop its last strokes. null = malformed. */
export function cleanDrawing(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > DRAW_RAW_MAX) return null;
  const strokes = decodeStrokes(x);
  if (!strokes) return null;
  let enc = encodeStrokes(strokes);
  let cur = strokes;
  for (const eps of [5, 10, 20, 40]) {
    if (enc.length <= DRAW_CAP) return enc;
    cur = strokes.map((s) => ({ ...s, p: simplify(s.p, eps) }));
    enc = encodeStrokes(cur);
  }
  // Still too big: keep the first strokes that fit (binary search on the count).
  let lo = 0,
    hi = cur.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (encodeStrokes(cur.slice(0, mid)).length <= DRAW_CAP) lo = mid;
    else hi = mid - 1;
  }
  return encodeStrokes(cur.slice(0, lo));
}

export function parseAction(x: unknown): DTAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'pick':
      return x.i === 0 || x.i === 1 ? { t: 'pick', i: x.i } : null;
    case 'write': {
      const text = cleanText(x.text, TEXT_MAX);
      return text ? { t: 'write', text } : null;
    }
    case 'draw': {
      if (!isInt(x.step, 0, 99)) return null;
      const d = cleanDrawing(x.d);
      return d === null ? null : { t: 'draw', step: x.step, d };
    }
    case 'guess': {
      if (!isInt(x.step, 0, 99) || (typeof x.text !== 'string' && x.text !== undefined)) return null;
      return { t: 'guess', step: x.step, text: cleanText(x.text, TEXT_MAX) ?? '' };
    }
    case 'next':
      return isInt(x.book, 0, 99) && isInt(x.idx, 0, 99) ? { t: 'next', book: x.book, idx: x.idx } : null;
    case 'star':
      return isInt(x.book, 0, 99) && isInt(x.entry, 1, 99) ? { t: 'star', book: x.book, entry: x.entry } : null;
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

/** A revealed entry; `v` is null for an older drawing the public view no longer carries (UIs cache it). */
export interface RevEntry {
  k: EntryKind;
  by: Seat;
  v: string | null;
}

export interface Award {
  owner: Seat;
  prompt: string;
  /** The book's final guess ('' = no guess), or null if the book ends on a drawing / has no guess. */
  last: string | null;
  doodle: { by: Seat; stars: number } | null;
  guess: { by: Seat; v: string; stars: number } | null;
}

export interface DTPub {
  n: number;
  phase: Phase;
  prompts: DTSettings['prompts'];
  len: number;
  /** Play: current step (0-based). */
  step: number;
  /** Play: what this step is mostly about ('d' draw / 'g' guess). */
  kind: 'd' | 'g' | null;
  timer: { n: number; limitMs: number } | null;
  /** Setup / play: who has something to do this step, and who already submitted. */
  busy: boolean[];
  done: boolean[];
  gone: boolean[];
  /** Stars received so far. */
  scores: number[];
  reveal: {
    book: number;
    /** Position of this book in the reveal order (0-based) and how many books. */
    pos: number;
    count: number;
    len: number;
    idx: number;
    entries: RevEntry[];
    /** Per seat: [drawing entry, guess entry] starred in this book (-1 = none). Only once the book is complete. */
    stars: [number, number][] | null;
  } | null;
  /** Game over: one line per book, plus the most-starred drawing of the match. */
  awards: Award[] | null;
  best: { book: number; by: Seat; v: string; stars: number } | null;
}

export type DTPriv =
  | { ph: 'setup'; opts: string[]; mine: string | null }
  | { ph: 'play'; step: number; kind: 'd' | 'g'; src: string };

export type DTView = PartyView<DTPub, DTPriv>;

const seats = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Kind needed next for a book: draw after text, guess after a drawing. */
const needKind = (book: Entry[]): 'd' | 'g' => (book[book.length - 1]!.k === 'd' ? 'g' : 'd');

/** What the holder of `book` sees: the latest non-empty item of the type they respond to (fallback: latest). */
export function sourceFor(book: Entry[]): string {
  const want = needKind(book) === 'd' ? (k: EntryKind) => k !== 'd' : (k: EntryKind) => k === 'd';
  let fallback: string | null = null;
  for (let i = book.length - 1; i >= 0; i--) {
    const e = book[i]!;
    if (!want(e.k)) continue;
    if (e.v) return e.v;
    fallback ??= e.v;
  }
  return fallback ?? '';
}

/** Reveal order: books by owner seat. */
const bookCount = (s: DTState) => s.books.length;

function starTotals(s: DTState): number[] {
  const sc = Array<number>(s.n).fill(0);
  s.stars.forEach((perSeat, b) => {
    const book = s.books[b]!;
    for (const pair of perSeat) for (const e of pair) if (e >= 1 && book[e]) sc[book[e]!.by]!++;
  });
  return sc;
}

function stepKind(s: DTState): 'd' | 'g' | null {
  if (s.phase !== 'play') return null;
  let k: 'd' | 'g' | null = null;
  s.books.forEach((b, i) => {
    if (s.holder[i]! >= 0) {
      const nk = needKind(b);
      if (k === null || nk === 'd') k = nk;
    }
  });
  return k;
}

function awards(s: DTState): { awards: Award[]; best: DTPub['best'] } {
  let best: DTPub['best'] = null;
  const out = s.books.map((book, b) => {
    const count = new Map<number, number>();
    for (const pair of s.stars[b]!) for (const e of pair) if (e >= 1) count.set(e, (count.get(e) ?? 0) + 1);
    const top = (k: EntryKind) => {
      let bi = -1,
        bc = 0;
      for (const [e, c] of count) if (book[e]?.k === k && (c > bc || (c === bc && e < bi))) (bi = e), (bc = c);
      return bi >= 0 ? { e: bi, c: bc } : null;
    };
    const d = top('d');
    const g = top('g');
    if (d && book[d.e]!.v && (!best || d.c > best.stars)) best = { book: b, by: book[d.e]!.by, v: book[d.e]!.v, stars: d.c };
    const lastE = book[book.length - 1]!;
    return {
      owner: b,
      prompt: book[0]!.v,
      last: lastE.k === 'g' ? lastE.v : null,
      doodle: d ? { by: book[d.e]!.by, stars: d.c } : null,
      guess: g ? { by: book[g.e]!.by, v: book[g.e]!.v, stars: g.c } : null,
    };
  });
  return { awards: out, best };
}

export function publicView(s: DTState): DTPub {
  const timed = s.phase === 'setup' || s.phase === 'play';
  const busy = Array<boolean>(s.n).fill(false);
  const done = Array<boolean>(s.n).fill(false);
  if (s.phase === 'setup') {
    for (let i = 0; i < s.n; i++) {
      busy[i] = !s.gone[i];
      done[i] = s.books[i]!.length > 0;
    }
  } else if (s.phase === 'play') {
    s.holder.forEach((h, b) => {
      if (h >= 0) {
        busy[h] = true;
        done[h] = s.subs[b] !== null;
      }
    });
  }
  let reveal: DTPub['reveal'] = null;
  if (s.phase === 'reveal') {
    const book = s.books[s.rb]!;
    const complete = s.ri >= book.length - 1;
    reveal = {
      book: s.rb,
      pos: s.rb,
      count: bookCount(s),
      len: book.length,
      idx: s.ri,
      entries: book.slice(0, s.ri + 1).map((e, j) => ({ k: e.k, by: e.by, v: e.k === 'd' && j < s.ri - 1 ? null : e.v })),
      stars: complete ? s.stars[s.rb]!.map((p) => [p[0], p[1]] as [number, number]) : null,
    };
  }
  const aw = s.phase === 'over' ? awards(s) : null;
  return {
    n: s.n,
    phase: s.phase,
    prompts: s.settings.prompts,
    len: s.len,
    step: s.step,
    kind: stepKind(s),
    timer: timed && s.clock.endsAt !== null ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    busy,
    done,
    gone: s.gone.slice(),
    scores: starTotals(s),
    reveal,
    awards: aw?.awards ?? null,
    best: aw?.best ?? null,
  };
}

export function privateView(s: DTState, seat: Seat): DTPriv | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  if (s.phase === 'setup') return { ph: 'setup', opts: s.deal[seat]!.slice(), mine: s.books[seat]![0]?.v ?? null };
  if (s.phase === 'play') {
    const b = s.holder.indexOf(seat);
    if (b < 0 || s.subs[b] !== null) return null;
    const book = s.books[b]!;
    return { ph: 'play', step: s.step, kind: needKind(book), src: sourceFor(book) };
  }
  return null;
}

const PHASES: Phase[] = ['setup', 'play', 'reveal', 'over'];
const KINDS: EntryKind[] = ['p', 'd', 'g'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const textOk = (x: unknown): x is string => isStr(x, TEXT_MAX * 2);
const drawOk = (x: unknown): x is string => typeof x === 'string' && x.length <= DRAW_CAP && decodeStrokes(x) !== null;
const valOk = (k: EntryKind, v: unknown) => (k === 'd' ? drawOk(v) : textOk(v));

function parseReveal(x: unknown, n: number): DTPub['reveal'] | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isInt(x.book, 0, n - 1) || !isInt(x.pos, 0, n - 1) || !isInt(x.count, 1, n) || !isInt(x.len, 1, n + 1) || !isInt(x.idx, 0, x.len - 1)) return undefined;
  if (!Array.isArray(x.entries) || x.entries.length !== x.idx + 1) return undefined;
  const entries: RevEntry[] = [];
  for (const [j, e] of x.entries.entries()) {
    if (!isObj(e) || !KINDS.includes(e.k as EntryKind) || !isInt(e.by, 0, n - 1)) return undefined;
    const k = e.k as EntryKind;
    if ((j === 0) !== (k === 'p')) return undefined;
    if (!(e.v === null ? k === 'd' : valOk(k, e.v))) return undefined;
    entries.push({ k, by: e.by, v: e.v as string | null });
  }
  let stars: [number, number][] | null = null;
  if (x.stars !== null) {
    const len = x.len;
    if (!Array.isArray(x.stars) || x.stars.length !== n) return undefined;
    stars = [];
    for (const p of x.stars) {
      if (!Array.isArray(p) || p.length !== 2 || !p.every((v) => isInt(v, -1, len - 1))) return undefined;
      stars.push([p[0], p[1]]);
    }
  }
  return { book: x.book, pos: x.pos, count: x.count, len: x.len, idx: x.idx, entries, stars };
}

function parseAwards(x: unknown, n: number): Award[] | null | undefined {
  if (x === null) return null;
  if (!Array.isArray(x) || x.length > n) return undefined;
  const out: Award[] = [];
  for (const a of x) {
    if (!isObj(a) || !isInt(a.owner, 0, n - 1) || !textOk(a.prompt) || !(a.last === null || textOk(a.last))) return undefined;
    let doodle: Award['doodle'] = null;
    if (a.doodle !== null) {
      const d = a.doodle;
      if (!isObj(d) || !isInt(d.by, 0, n - 1) || !isInt(d.stars, 1, 2 * n)) return undefined;
      doodle = { by: d.by, stars: d.stars };
    }
    let guess: Award['guess'] = null;
    if (a.guess !== null) {
      const g = a.guess;
      if (!isObj(g) || !isInt(g.by, 0, n - 1) || !textOk(g.v) || !isInt(g.stars, 1, 2 * n)) return undefined;
      guess = { by: g.by, v: g.v, stars: g.stars };
    }
    out.push({ owner: a.owner, prompt: a.prompt, last: a.last as string | null, doodle, guess });
  }
  return out;
}

/** Validate an untrusted `{ pub, priv }`. Anything off -> null. */
export function parseView(x: unknown): DTView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, MIN_PLAYERS, MAX_PLAYERS)) return null;
  const n = p.n;
  if (!PHASES.includes(p.phase as Phase) || !(p.prompts === 'pick' || p.prompts === 'write') || !isInt(p.len, 2, n) || !isInt(p.step, 0, n)) return null;
  if (!(p.kind === null || p.kind === 'd' || p.kind === 'g')) return null;
  let timer: DTPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!boolArr(p.busy, n) || !boolArr(p.done, n) || !boolArr(p.gone, n)) return null;
  if (!Array.isArray(p.scores) || p.scores.length !== n || !p.scores.every((v) => isInt(v, 0, 1000))) return null;
  const reveal = parseReveal(p.reveal, n);
  if (reveal === undefined) return null;
  const aw = parseAwards(p.awards, n);
  if (aw === undefined) return null;
  let best: DTPub['best'] = null;
  if (p.best !== null) {
    const b = p.best;
    if (!isObj(b) || !isInt(b.book, 0, n - 1) || !isInt(b.by, 0, n - 1) || !drawOk(b.v) || !isInt(b.stars, 1, 2 * n)) return null;
    best = { book: b.book, by: b.by, v: b.v, stars: b.stars };
  }
  const pub: DTPub = {
    n,
    phase: p.phase as Phase,
    prompts: p.prompts,
    len: p.len,
    step: p.step,
    kind: p.kind as DTPub['kind'],
    timer,
    busy: p.busy,
    done: p.done,
    gone: p.gone,
    scores: p.scores as number[],
    reveal,
    awards: aw,
    best,
  };
  let priv: DTPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q)) return null;
    if (q.ph === 'setup') {
      if (!Array.isArray(q.opts) || q.opts.length !== 2 || !q.opts.every(textOk) || !(q.mine === null || textOk(q.mine))) return null;
      priv = { ph: 'setup', opts: q.opts.slice(), mine: q.mine as string | null };
    } else if (q.ph === 'play') {
      if (!isInt(q.step, 0, n) || !(q.kind === 'd' || q.kind === 'g')) return null;
      // Drawing a text prompt / guessing a drawing.
      if (q.kind === 'd' ? !textOk(q.src) : !drawOk(q.src)) return null;
      priv = { ph: 'play', step: q.step, kind: q.kind, src: q.src as string };
    } else return null;
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const live = (s: DTState): Seat[] => seats(s.n).filter((i) => !s.gone[i]);

export function init(players: PlayerInfo[], settings: DTSettings, seed: number, now: number, _mode: PlayMode = 'online'): DTState {
  const n = players.length;
  const st = parseSettings(settings);
  const rng = makeRng(seed >>> 0);
  const pool = wordPool({ difficulty: DIFF[st.words], adult: st.adult }).map((e) => e.w);
  const words = pickDistinct(rng, pool, 2 * n);
  const deal = seats(n).map((i) => [words[2 * i] ?? 'cat', words[2 * i + 1] ?? 'dog']);
  const { len, k0 } = bookPlan(n, st.length);
  const limit = st.prompts === 'write' ? SETUP_WRITE_MS : SETUP_MS;
  return {
    n,
    settings: st,
    rng: rng.state(),
    phase: 'setup',
    deal,
    books: seats(n).map(() => []),
    len,
    k0,
    step: 0,
    holder: [],
    subs: [],
    clock: { n: 1, limitMs: limit, endsAt: now + limit },
    gone: Array<boolean>(n).fill(false),
    rb: 0,
    ri: 0,
    stars: seats(n).map(() => seats(n).map(() => [-1, -1] as [number, number])),
  };
}

/** Start step `step` (or the reveal when all steps are done / too few players remain). */
function startStep(s: DTState, step: number, now: number): DTState {
  if (step >= s.len || live(s).length < 2) return startReveal(s);
  const holder = seats(s.n).map((b) => {
    const h = (b + s.k0 + step) % s.n;
    return s.gone[h] ? -1 : h;
  });
  const t: DTState = { ...s, phase: 'play', step, holder, subs: holder.map(() => null) };
  const kind = stepKind(t);
  if (kind === null) return startStep(t, step + 1, now); // everybody due this step has left
  const limit = (kind === 'd' ? s.settings.drawSec : s.settings.guessSec) * 1000;
  return { ...t, clock: { n: s.clock.n + 1, limitMs: limit, endsAt: now + limit + GRACE_MS } };
}

function startReveal(s: DTState): DTState {
  return { ...s, phase: 'reveal', holder: [], subs: [], rb: 0, ri: 0, clock: { n: s.clock.n + 1, limitMs: 0, endsAt: null } };
}

/** Setup: everyone live has a prompt -> play (or `force` on timeout: auto-pick the first dealt word). */
function checkSetup(s: DTState, now: number, force: boolean): DTState {
  const missing = seats(s.n).filter((i) => s.books[i]!.length === 0 && (force || s.gone[i]));
  let t = s;
  if (missing.length) {
    const books = s.books.slice();
    for (const i of missing) books[i] = [{ k: 'p', by: i, v: s.deal[i]![0]! }];
    t = { ...s, books };
  }
  return t.books.every((b) => b.length > 0) ? startStep(t, 0, now) : t;
}

/** Play: all live holders submitted -> append entries and go on (or `force` on timeout: blanks for the rest). */
function checkStep(s: DTState, now: number, force: boolean): DTState {
  const pending = s.holder.some((h, b) => h >= 0 && !s.gone[h] && s.subs[b] === null);
  if (pending && !force) return s;
  const books = s.books.map((book, b) => {
    const h = s.holder[b]!;
    if (h < 0) return book;
    const v = s.subs[b];
    if (v === null && s.gone[h]) return book; // left before submitting: the book passes them by
    return [...book, { k: needKind(book), by: h, v: v ?? '' } as Entry];
  });
  return startStep({ ...s, books }, s.step + 1, now);
}

export function apply(s: DTState, seat: Seat, a: DTAction, now: number): DTState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'pick':
    case 'write': {
      if (s.phase !== 'setup' || s.books[seat]!.length > 0) return null;
      if (a.t === 'write' && s.settings.prompts !== 'write') return null;
      const v = a.t === 'pick' ? s.deal[seat]![a.i]! : a.text;
      const books = s.books.slice();
      books[seat] = [{ k: 'p', by: seat, v }];
      return checkSetup({ ...s, books }, now, false);
    }
    case 'draw':
    case 'guess': {
      if (s.phase !== 'play' || a.step !== s.step) return null;
      const b = s.holder.indexOf(seat);
      if (b < 0 || s.subs[b] !== null) return null;
      if (needKind(s.books[b]!) !== (a.t === 'draw' ? 'd' : 'g')) return null;
      const subs = s.subs.slice();
      subs[b] = a.t === 'draw' ? a.d : a.text;
      return checkStep({ ...s, subs }, now, false);
    }
    case 'next': {
      if (s.phase !== 'reveal' || a.book !== s.rb || a.idx !== s.ri) return null;
      const book = s.books[s.rb]!;
      if (s.ri < book.length - 1) return { ...s, ri: s.ri + 1 };
      if (s.rb + 1 < bookCount(s)) return { ...s, rb: s.rb + 1, ri: 0 };
      return { ...s, phase: 'over' };
    }
    case 'star': {
      if (s.phase !== 'reveal' || a.book !== s.rb) return null;
      const book = s.books[s.rb]!;
      if (s.ri < book.length - 1) return null; // votes open once the book is fully shown
      const e = book[a.entry];
      if (!e || e.k === 'p' || e.by === seat || (e.k === 'd' && !e.v)) return null;
      const slot = e.k === 'd' ? 0 : 1;
      const stars = s.stars.slice();
      const perSeat = stars[s.rb]!.slice();
      const pair: [number, number] = [perSeat[seat]![0], perSeat[seat]![1]];
      pair[slot] = pair[slot] === a.entry ? -1 : a.entry;
      perSeat[seat] = pair;
      stars[s.rb] = perSeat;
      return { ...s, stars };
    }
  }
}

export function tick(s: DTState, now: number): DTState | null {
  if (s.clock.endsAt === null || now < s.clock.endsAt) return null;
  if (s.phase === 'setup') return checkSetup(s, now, true);
  if (s.phase === 'play') return checkStep(s, now, true);
  return null;
}

/** A player left for good: their pending work is skipped so nobody waits for them. */
export function leave(s: DTState, seat: Seat, now: number): DTState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: DTState = { ...s, gone };
  if (t.phase === 'setup') return checkSetup(t, now, false);
  if (t.phase === 'play') return live(t).length < 2 ? checkStep(t, now, true) : checkStep(t, now, false);
  return t;
}

export function summary(p: DTPub): ViewSummary {
  const all = seats(p.n).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  let status = '';
  switch (p.phase) {
    case 'setup':
      toAct = all.filter((i) => p.busy[i] && !p.done[i]);
      status = 'Pick your secret prompt';
      break;
    case 'play':
      toAct = all.filter((i) => p.busy[i] && !p.done[i]);
      status = `Step ${p.step + 1} of ${p.len} · ${p.kind === 'g' ? 'guess!' : 'draw!'}`;
      break;
    case 'reveal':
      toAct = all;
      status = p.reveal ? `Book ${p.reveal.pos + 1} of ${p.reveal.count}` : 'Reveal';
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return { toAct, status, scores: p.scores, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: DTPub): Outcome {
  const top = Math.max(0, ...p.scores);
  if (top === 0) return { winners: [], text: 'No stars handed out: everyone is a winner!' };
  const winners = p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
  return { winners, text: `Most stars: ${top}` };
}

export const engine: GameEngine<DTState, DTAction, DTPub, DTPriv, DTSettings> = {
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
