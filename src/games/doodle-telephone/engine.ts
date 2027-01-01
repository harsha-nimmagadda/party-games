/**
 * DOODLE TELEPHONE engine: a write / draw / describe chain, sent down a string between two tin cans.
 *
 * SETUP: everybody starts a BOOK with a secret phrase (one of two dealt words, or their own with "write your own").
 * PLAY: the books travel for `len` steps. In a step everybody works at the same time on the one page they were handed:
 * words get drawn, a drawing gets described in words. A step ends when all pages are in, or when the timer is up.
 *  - Who gets what: in step k seat (b + offs[k]) % n holds book b. `offs` is a shuffled list of different offsets, so
 *    nobody holds a book twice, nobody gets their own book back, and nobody can work out whose page they are looking at.
 *    Only at a table of 4 (too few hands otherwise) the match starts with everybody drawing their own phrase.
 *  - A page can be taken back while others are still busy (not in the last seconds). The host keeps the taken-back page
 *    and uses it if nothing newer arrives in time.
 *  - LOST pages: whoever sends nothing in time leaves an empty entry. The next player simply gets the last real page
 *    again, so every page in a book still answers a real one. Someone who left the match is passed by without an entry.
 * REVEAL: book by book, page by page (lost pages are skipped), then the book CLOSES: first phrase against last phrase,
 * and everyone may stick one star on a drawing and one on a description. A page turns when the room asks for it ('next',
 * the shell wants more than half of the players) or after its time; anyone can hold a page longer. A closed book waits
 * until everyone is ready; once more than half are, the rest get a last call. So nobody is cut off and nobody can stall.
 * OVER: stars are the only points. All books stay in the public view to flip through again.
 *
 * Views: during play the public view only says who is busy and who is done. A seat's private view holds the one page it
 * must answer, without its maker's name, plus its own page once sent. In the reveal only pages already turned are public:
 * the newest drawing as it is, the earlier ones as lighter copies (UIs keep the full ones they saw), so that somebody
 * who comes back late still gets every drawing and the view stays under 24 KB.
 */
import { pickDistinct } from '../../content/pick';
import { wordPool, type Difficulty } from '../../content/words';
import { decodeStrokes, encodeStrokes, type Stroke } from '../../party/draw';
import { packShare, packSmall, simplify, unpackSmall } from '../_ink/wire';
import { makeRng } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, cleanText, isInt, isObj, isStr, pick } from '../util';

// ---- settings ---------------------------------------------------------------------------------

export interface DTSettings {
  /** 'pick' = choose 1 of 2 dealt words; 'write' = write your own phrase (the dealt words are suggestions). */
  prompts: 'pick' | 'write';
  drawSec: 60 | 90 | 120;
  guessSec: 30 | 45 | 60;
  /** Pages per book after the first phrase: at most 4 / 6, or as many as the table allows. */
  length: 'full' | 4 | 6;
  words: 'easy' | 'mixed' | 'hard';
  adult: boolean;
}

export const DEFAULT_SETTINGS: DTSettings = { prompts: 'pick', drawSec: 90, guessSec: 45, length: 6, words: 'mixed', adult: false };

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
/** Hidden extra time after a countdown so phones can send what they have. */
export const GRACE_MS = 3_000;
/** A sent page cannot be taken back with less than this on the clock. */
export const BACK_MIN_MS = 8_000;
/** Reveal: longest time a page stays without anybody pressing anything, a held page, a closed book, the last call. */
export const PAGE_MS: Record<EntryKind, number> = { p: 8_000, g: 9_000, d: 13_000 };
export const HOLD_MS = 60_000;
export const CLOSE_MS = 45_000;
export const LAST_CALL_MS = 10_000;
/** Max characters of a phrase. */
export const TEXT_MAX = 40;
/** Max encoded drawing (chars): a page must fit an action and a private view of 4 KB. */
export const DRAW_CAP = 3_600;
/** Hard cap on the raw drawing string we even try to decode. */
const DRAW_RAW_MAX = 24_000;
/** Drawings are on a 4:3 sheet, 1024 wide. */
export const SHEET_H = 768;
/** Lighter copies: characters for the earlier drawings of the open book, and for all drawings at the end. */
const BOOK_SMALL = 9_000;
const OVER_TOTAL = 22_500;
const BEST_SMALL = 1_800;
const BEST_MAX = 3;

/** How many pages each book gets after its first phrase, and whether everybody starts with their own phrase. */
export function bookPlan(n: number, length: DTSettings['length']): { len: number; own: boolean } {
  if (n <= 4) return { len: 4, own: true };
  const most = n - 1 - ((n - 1) % 2); // every other player once, and even: words, drawing, words, ...
  return { len: length === 'full' ? most : Math.min(length, most), own: false };
}

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'setup' | 'play' | 'reveal' | 'over';
/** p = first phrase, d = drawing (encoded strokes), g = description. Empty text = the page got lost. */
export type EntryKind = 'p' | 'd' | 'g';

export interface Entry {
  k: EntryKind;
  by: Seat;
  v: string;
}

export interface DTState {
  /** Tells matches apart (for drafts kept on a device). Not secret. */
  id: number;
  n: number;
  settings: DTSettings;
  phase: Phase;
  /** Two dealt words per seat. */
  deal: string[][];
  /** Book per owner seat. Entry 0 is the first phrase (set when the setup ends). */
  books: Entry[][];
  len: number;
  /** Secret until the reveal: who holds which book (see the top). */
  offs: number[];
  /** Play: step 0..len-1. */
  step: number;
  /** Play: holder seat per book in this step (-1 = nobody). */
  holder: number[];
  /** Setup / play, per seat: the page handed in (kept when it is taken back), and whether it counts as sent. */
  page: (string | null)[];
  sent: boolean[];
  /** endsAt: host time when the phase really ends (with GRACE_MS in setup / play). */
  clock: { n: number; limitMs: number; endsAt: number | null };
  gone: boolean[];
  /** Reveal: the books worth reading, which one is open, the entry shown (book.length = closed book). */
  order: number[];
  at: number;
  ri: number;
  held: boolean;
  ready: boolean[];
  last: boolean;
  /** Lighter copies of the drawings (same indices as `books`, '' for words); made once per phase. */
  small: string[][];
  /** Stars: per book, per voter seat: [drawing entry, description entry] (-1 = none). */
  stars: [number, number][][];
}

// ---- actions ----------------------------------------------------------------------------------

export type DTAction =
  | { t: 'pick'; i: 0 | 1 }
  | { t: 'write'; text: string }
  | { t: 'draw'; step: number; d: string }
  | { t: 'guess'; step: number; text: string }
  /** Take my page back (step -1 = my first phrase). */
  | { t: 'back'; step: number }
  | { t: 'next'; book: number; idx: number }
  | { t: 'hold'; book: number; idx: number }
  | { t: 'star'; book: number; entry: number }
  | { t: 'ready'; book: number };

/** Validate / shrink an untrusted drawing: simplify a too-big sketch, then drop its last strokes. null = malformed. */
export function cleanDrawing(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > DRAW_RAW_MAX) return null;
  const raw = decodeStrokes(x);
  if (!raw) return null;
  const strokes = raw.map((s) => ({ ...s, p: s.p.map((v, i) => (i % 2 ? Math.min(v, SHEET_H - 1) : v)) }));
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
      return d ? { t: 'draw', step: x.step, d } : null;
    }
    case 'guess': {
      const text = cleanText(x.text, TEXT_MAX);
      return text && isInt(x.step, 0, 99) ? { t: 'guess', step: x.step, text } : null;
    }
    case 'back':
      return isInt(x.step, -1, 99) ? { t: 'back', step: x.step } : null;
    case 'next':
    case 'hold':
      return isInt(x.book, 0, 99) && isInt(x.idx, 0, 99) ? { t: x.t, book: x.book, idx: x.idx } : null;
    case 'star':
      return isInt(x.book, 0, 99) && isInt(x.entry, 1, 99) ? { t: 'star', book: x.book, entry: x.entry } : null;
    case 'ready':
      return isInt(x.book, 0, 99) ? { t: 'ready', book: x.book } : null;
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

/** A page everyone may see. `s` = the drawing is a lighter copy (see drawingOf). v '' = lost page. */
export interface RevEntry {
  k: EntryKind;
  by: Seat;
  v: string;
  s?: true;
}
/** At the end: with the stars it got. */
export interface EndEntry extends RevEntry {
  n: number;
}

export interface DTPub {
  id: number;
  n: number;
  phase: Phase;
  prompts: DTSettings['prompts'];
  /** Pages per book after the first phrase. */
  len: number;
  /** Play: current step (0-based). */
  step: number;
  timer: { n: number; limitMs: number } | null;
  /** Setup / play: who has a page to hand in, and who did. */
  busy: boolean[];
  done: boolean[];
  gone: boolean[];
  /** Stars received so far. */
  scores: number[];
  reveal: {
    /** Owner seat, position in the reading order (0-based), how many books. */
    book: number;
    pos: number;
    count: number;
    /** Entries in this book, and the one shown now (= len: the book is closed, stars are open). */
    len: number;
    idx: number;
    entries: RevEntry[];
    held: boolean;
    /** Closed book: [drawing, description] starred per seat (-1 = none), who is ready, last call. */
    stars: [number, number][] | null;
    ready: boolean[];
    last: boolean;
  } | null;
  /** Game over: every book that was read, and the drawings with the most stars (up to 3 on a tie). */
  books: { owner: Seat; e: EndEntry[] }[] | null;
  best: { book: number; entry: number; stars: number }[];
}

export type DTPriv =
  | { ph: 'setup'; opts: string[]; mine: string | null; sent: boolean }
  /** src: the page to answer. mine: what I handed in. */
  | { ph: 'play'; step: number; kind: 'd' | 'g'; src: string; mine: string | null; sent: boolean };

export type DTView = PartyView<DTPub, DTPriv>;

const seats = (n: number) => Array.from({ length: n }, (_, i) => i);

/** The newest page of a book that did not get lost. */
export function lastPage(book: Entry[]): Entry {
  for (let i = book.length - 1; i > 0; i--) if (book[i]!.v) return book[i]!;
  return book[0]!;
}
/** What a book needs next: a drawing after words, words after a drawing. */
const needKind = (book: Entry[]): 'd' | 'g' => (lastPage(book).k === 'd' ? 'g' : 'd');

/** Public drawing -> strokes ([] when malformed). */
export const drawingOf = (e: { v: string; s?: true }): Stroke[] => (e.s ? unpackSmall(e.v, DRAW_CAP) : decodeStrokes(e.v)) ?? [];

const openBook = (s: DTState): Entry[] => s.books[s.order[s.at]!]!;

function starCounts(s: DTState, b: number): number[] {
  const out = Array<number>(s.books[b]!.length).fill(0);
  for (const pair of s.stars[b]!) for (const e of pair) if (e >= 1) out[e]!++;
  return out;
}

function starTotals(s: DTState): number[] {
  const sc = Array<number>(s.n).fill(0);
  s.books.forEach((book, b) => starCounts(s, b).forEach((c, e) => (sc[book[e]!.by]! += c)));
  return sc;
}

function bestDrawings(s: DTState): DTPub['best'] {
  const all = s.order.flatMap((b) => starCounts(s, b).map((stars, entry) => ({ book: b, entry, stars })).filter((x) => x.stars > 0 && s.books[b]![x.entry]!.k === 'd'));
  const top = Math.max(0, ...all.map((x) => x.stars));
  return all.filter((x) => x.stars === top).slice(0, BEST_MAX);
}

export function publicView(s: DTState): DTPub {
  const working = s.phase === 'setup' || s.phase === 'play';
  const busy = seats(s.n).map((i) => !s.gone[i] && (s.phase === 'setup' || (s.phase === 'play' && s.holder.includes(i))));
  let reveal: DTPub['reveal'] = null;
  if (s.phase === 'reveal') {
    const b = s.order[s.at]!;
    const book = s.books[b]!;
    const closed = s.ri >= book.length;
    reveal = {
      book: b,
      pos: s.at,
      count: s.order.length,
      len: book.length,
      idx: s.ri,
      entries: book.slice(0, s.ri + 1).map((e, j) => (e.k === 'd' && e.v && j !== s.ri ? { k: e.k, by: e.by, v: s.small[b]![j]!, s: true } : { ...e })),
      held: s.held,
      stars: closed ? s.stars[b]!.map((p) => [p[0], p[1]]) : null,
      ready: s.ready.slice(),
      last: s.last,
    };
  }
  const over = s.phase === 'over';
  return {
    id: s.id,
    n: s.n,
    phase: s.phase,
    prompts: s.settings.prompts,
    len: s.len,
    step: s.step,
    timer: !over && s.clock.endsAt !== null ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    busy,
    done: seats(s.n).map((i) => working && busy[i]! && s.sent[i]!),
    gone: s.gone.slice(),
    scores: starTotals(s),
    reveal,
    books: over
      ? s.order.map((b) => {
          const count = starCounts(s, b);
          return { owner: b, e: s.books[b]!.map((e, j) => ({ k: e.k, by: e.by, v: e.k === 'd' ? s.small[b]![j]! : e.v, ...(e.k === 'd' ? { s: true as const } : {}), n: count[j]! })) };
        })
      : null,
    best: over ? bestDrawings(s) : [],
  };
}

export function privateView(s: DTState, seat: Seat): DTPriv | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  const own = { mine: s.page[seat]!, sent: s.sent[seat]! };
  if (s.phase === 'setup') return { ph: 'setup', opts: s.deal[seat]!.slice(), ...own };
  if (s.phase === 'play') {
    const b = s.holder.indexOf(seat);
    if (b < 0) return null;
    return { ph: 'play', step: s.step, kind: needKind(s.books[b]!), src: lastPage(s.books[b]!).v, ...own };
  }
  return null;
}

const PHASES: Phase[] = ['setup', 'play', 'reveal', 'over'];
const KINDS: EntryKind[] = ['p', 'd', 'g'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const textOk = (x: unknown): x is string => isStr(x, TEXT_MAX * 2);
const drawOk = (x: unknown): x is string => typeof x === 'string' && x.length <= DRAW_CAP && decodeStrokes(x) !== null;

function parseEntry(e: unknown, j: number, n: number): RevEntry | null {
  if (!isObj(e) || !KINDS.includes(e.k as EntryKind) || !isInt(e.by, 0, n - 1)) return null;
  const k = e.k as EntryKind;
  if ((j === 0) !== (k === 'p')) return null;
  if (k !== 'd') return textOk(e.v) && e.s === undefined ? { k, by: e.by, v: e.v } : null;
  if (!drawOk(e.v) || !(e.s === undefined || e.s === true)) return null;
  return e.s ? (unpackSmall(e.v, DRAW_CAP) ? { k, by: e.by, v: e.v, s: true } : null) : { k, by: e.by, v: e.v };
}

function parseReveal(x: unknown, n: number): DTPub['reveal'] | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isInt(x.book, 0, n - 1) || !isInt(x.count, 1, n) || !isInt(x.pos, 0, x.count - 1) || !isInt(x.len, 2, n + 1) || !isInt(x.idx, 0, x.len)) return undefined;
  if (!Array.isArray(x.entries) || x.entries.length !== Math.min(x.len, x.idx + 1)) return undefined;
  const entries = x.entries.map((e, j) => parseEntry(e, j, n));
  if (!entries.every((e) => e !== null) || typeof x.held !== 'boolean' || typeof x.last !== 'boolean' || !boolArr(x.ready, n)) return undefined;
  const closed = x.idx === x.len;
  let stars: [number, number][] | null = null;
  if (closed !== (x.stars !== null)) return undefined;
  if (closed) {
    const len = x.len;
    if (!Array.isArray(x.stars) || x.stars.length !== n) return undefined;
    stars = [];
    for (const p of x.stars) {
      if (!Array.isArray(p) || p.length !== 2 || !p.every((v) => isInt(v, -1, len - 1))) return undefined;
      stars.push([p[0], p[1]]);
    }
  }
  return { book: x.book, pos: x.pos, count: x.count, len: x.len, idx: x.idx, entries, held: x.held, stars, ready: x.ready, last: x.last };
}

function parseBooks(x: unknown, n: number): DTPub['books'] | undefined {
  if (x === null) return null;
  if (!Array.isArray(x) || x.length > n) return undefined;
  const out: NonNullable<DTPub['books']> = [];
  for (const b of x) {
    if (!isObj(b) || !isInt(b.owner, 0, n - 1) || !Array.isArray(b.e) || b.e.length < 2 || b.e.length > n + 1) return undefined;
    const e: EndEntry[] = [];
    for (const [j, raw] of b.e.entries()) {
      const p = parseEntry(raw, j, n);
      const stars = isObj(raw) ? raw.n : null;
      if (!p || !isInt(stars, 0, n)) return undefined;
      e.push({ ...p, n: stars });
    }
    out.push({ owner: b.owner, e });
  }
  return out;
}

/** Validate an untrusted `{ pub, priv }`. Anything off -> null. */
export function parseView(x: unknown): DTView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, MIN_PLAYERS, MAX_PLAYERS) || !isInt(p.id, 0, 2 ** 31)) return null;
  const n = p.n;
  if (!PHASES.includes(p.phase as Phase) || !(p.prompts === 'pick' || p.prompts === 'write') || !isInt(p.len, 2, n) || !isInt(p.step, 0, n)) return null;
  let timer: DTPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  if (!boolArr(p.busy, n) || !boolArr(p.done, n) || !boolArr(p.gone, n)) return null;
  if (!Array.isArray(p.scores) || p.scores.length !== n || !p.scores.every((v) => isInt(v, 0, 1000))) return null;
  const reveal = parseReveal(p.reveal, n);
  const books = parseBooks(p.books, n);
  if (reveal === undefined || books === undefined || (p.phase === 'reveal') !== (reveal !== null) || (p.phase === 'over') !== (books !== null)) return null;
  if (!Array.isArray(p.best) || p.best.length > BEST_MAX) return null;
  const best: DTPub['best'] = [];
  for (const b of p.best) {
    if (!isObj(b) || !isInt(b.stars, 1, n) || !isInt(b.entry, 1, n)) return null;
    if (books?.find((k) => k.owner === b.book)?.e[b.entry]?.k !== 'd') return null;
    best.push({ book: b.book as number, entry: b.entry, stars: b.stars });
  }
  const pub: DTPub = { id: p.id, n, phase: p.phase as Phase, prompts: p.prompts, len: p.len, step: p.step, timer, busy: p.busy, done: p.done, gone: p.gone, scores: p.scores as number[], reveal, books, best };
  let priv: DTPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || typeof q.sent !== 'boolean') return null;
    if (q.ph === 'setup') {
      if (!Array.isArray(q.opts) || q.opts.length !== 2 || !q.opts.every(textOk) || !(q.mine === null || textOk(q.mine))) return null;
      priv = { ph: 'setup', opts: q.opts.slice(), mine: q.mine, sent: q.sent };
    } else if (q.ph === 'play') {
      if (!isInt(q.step, 0, n) || !(q.kind === 'd' || q.kind === 'g')) return null;
      const [srcOk, mineOk] = q.kind === 'd' ? [textOk, drawOk] : [drawOk, textOk];
      if (!srcOk(q.src) || !(q.mine === null || mineOk(q.mine))) return null;
      priv = { ph: 'play', step: q.step, kind: q.kind, src: q.src, mine: q.mine, sent: q.sent };
    } else return null;
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const live = (s: DTState): Seat[] => seats(s.n).filter((i) => !s.gone[i]);
const nobody = <T>(n: number, v: T): T[] => Array<T>(n).fill(v);

export function init(players: PlayerInfo[], settings: DTSettings, seed: number, now: number, _mode: PlayMode = 'online'): DTState {
  const n = players.length;
  const st = parseSettings(settings);
  const rng = makeRng(seed >>> 0);
  const pool = wordPool({ difficulty: DIFF[st.words], adult: st.adult }).map((e) => e.w);
  const words = pickDistinct(rng, pool, 2 * n);
  const { len, own } = bookPlan(n, st.length);
  const others = pickDistinct(rng, seats(n).slice(1), n - 1);
  const limit = st.prompts === 'write' ? SETUP_WRITE_MS : SETUP_MS;
  return {
    id: Math.abs(Math.floor(now)) % 2 ** 31,
    n,
    settings: st,
    phase: 'setup',
    deal: seats(n).map((i) => [words[2 * i] ?? 'cat', words[2 * i + 1] ?? 'dog']),
    books: seats(n).map(() => []),
    len,
    offs: (own ? [0, ...others] : others).slice(0, len),
    step: 0,
    holder: [],
    page: nobody(n, null),
    sent: nobody(n, false),
    clock: { n: 1, limitMs: limit, endsAt: now + limit + GRACE_MS },
    gone: nobody(n, false),
    order: [],
    at: 0,
    ri: 0,
    held: false,
    ready: nobody(n, false),
    last: false,
    small: [],
    stars: seats(n).map(() => seats(n).map(() => [-1, -1] as [number, number])),
  };
}

const clock = (s: DTState, limitMs: number, now: number, grace = 0): DTState['clock'] => ({ n: s.clock.n + 1, limitMs, endsAt: now + limitMs + grace });

/** Start step `step` (or the reveal when all steps are done / too few players remain). */
function startStep(s: DTState, step: number, now: number): DTState {
  if (step >= s.len || live(s).length < 2) return startReveal(s, now);
  const holder = seats(s.n).map((b) => {
    const h = (b + s.offs[step]!) % s.n;
    return s.gone[h] ? -1 : h;
  });
  const draws = holder.some((h, b) => h >= 0 && needKind(s.books[b]!) === 'd');
  return { ...s, phase: 'play', step, holder, page: nobody(s.n, null), sent: nobody(s.n, false), clock: clock(s, (draws ? s.settings.drawSec : s.settings.guessSec) * 1000, now, GRACE_MS) };
}

const strokesIn = (book: Entry[]): { j: number; st: Stroke[] }[] => book.flatMap((e, j) => (e.k === 'd' && e.v ? [{ j, st: decodeStrokes(e.v) ?? [] }] : []));

function startReveal(s: DTState, now: number): DTState {
  const small = s.books.map((book) => {
    const out = book.map(() => '');
    const list = strokesIn(book);
    packShare(list.map((x) => x.st), BOOK_SMALL).forEach((d, i) => (out[list[i]!.j] = d));
    return out;
  });
  // A book nobody got to answer is not worth opening.
  const order = seats(s.n).filter((b) => s.books[b]!.some((e, j) => j > 0 && e.v));
  const t: DTState = { ...s, holder: [], page: nobody(s.n, null), sent: nobody(s.n, false), small, order };
  return order.length ? open(t, 0, 0, now) : finish(t);
}

/** Show entry `ri` of the book at `at` (lost pages are skipped; past the end the book is closed). */
function open(s: DTState, at: number, ri: number, now: number): DTState {
  const book = s.books[s.order[at]!]!;
  let i = ri;
  while (i < book.length && !book[i]!.v) i++;
  return { ...s, phase: 'reveal', at, ri: i, held: false, last: false, ready: nobody(s.n, false), clock: clock(s, i < book.length ? PAGE_MS[book[i]!.k] : CLOSE_MS, now) };
}

function turn(s: DTState, now: number): DTState {
  if (s.ri < openBook(s).length) return open(s, s.at, s.ri + 1, now);
  return s.at + 1 < s.order.length ? open(s, s.at + 1, 0, now) : finish(s);
}

/** Last phase: fit every drawing of the match into one view; the best ones first. */
function finish(s: DTState): DTState {
  const blank = s.books.map((b) => b.map(() => ''));
  const t: DTState = { ...s, phase: 'over', ready: nobody(s.n, false), held: false, last: false, clock: { ...s.clock, endsAt: null }, small: blank };
  let left = OVER_TOTAL - JSON.stringify(publicView(t)).length;
  const best = new Set(bestDrawings(t).map((b) => `${b.book}:${b.entry}`));
  const all = s.order.flatMap((b) => strokesIn(s.books[b]!).map((x) => ({ ...x, b })));
  for (const x of all.filter((a) => best.has(`${a.b}:${a.j}`))) left -= (blank[x.b]![x.j] = packSmall(x.st, BEST_SMALL)).length;
  const rest = all.filter((a) => !best.has(`${a.b}:${a.j}`));
  packShare(rest.map((x) => x.st), Math.max(0, left)).forEach((d, i) => (blank[rest[i]!.b]![rest[i]!.j] = d));
  return t;
}

/** Setup: everyone here has a phrase (or time is up): the first dealt word stands in for a missing one. */
function checkSetup(s: DTState, now: number, force: boolean): DTState {
  if (!force && live(s).some((i) => !s.sent[i])) return s;
  return startStep({ ...s, books: seats(s.n).map((i) => [{ k: 'p', by: i, v: s.page[i] ?? s.deal[i]![0]! }]) }, 0, now);
}

/** Play: all pages are in (or time is up): put them into the books and go on. */
function checkStep(s: DTState, now: number, force: boolean): DTState {
  if (!force && s.holder.some((h) => h >= 0 && !s.gone[h] && !s.sent[h])) return s;
  const books = s.books.map((book, b) => {
    const h = s.holder[b]!;
    if (h < 0) return book;
    const v = s.page[h]!;
    if (v === null && s.gone[h]) return book; // left before sending anything: the book passes them by
    return [...book, { k: needKind(book), by: h, v: v ?? '' }];
  });
  return startStep({ ...s, books }, s.step + 1, now);
}

/** Closed book: on when everyone is ready; a last call once more than half are. */
function checkReady(s: DTState, now: number): DTState {
  if (s.phase !== 'reveal' || s.ri < openBook(s).length) return s;
  const here = live(s);
  const yes = here.filter((i) => s.ready[i]).length;
  if (yes === here.length) return turn(s, now);
  if (s.last || yes * 2 <= here.length || s.clock.endsAt! - now <= LAST_CALL_MS) return s;
  return { ...s, last: true, clock: clock(s, LAST_CALL_MS, now) };
}

const put = <T>(list: readonly T[], i: number, v: T): T[] => list.map((x, j) => (j === i ? v : x));

export function apply(s: DTState, seat: Seat, a: DTAction, now: number): DTState | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  const hand = (v: string): DTState => ({ ...s, page: put(s.page, seat, v), sent: put(s.sent, seat, true) });
  switch (a.t) {
    case 'pick':
    case 'write':
      if (s.phase !== 'setup' || s.sent[seat] || (a.t === 'write' && s.settings.prompts !== 'write')) return null;
      return checkSetup(hand(a.t === 'pick' ? s.deal[seat]![a.i]! : a.text), now, false);
    case 'draw':
    case 'guess': {
      if (s.phase !== 'play' || a.step !== s.step || s.sent[seat]) return null;
      const b = s.holder.indexOf(seat);
      if (b < 0 || needKind(s.books[b]!) !== (a.t === 'draw' ? 'd' : 'g')) return null;
      return checkStep(hand(a.t === 'draw' ? a.d : a.text), now, false);
    }
    case 'back':
      if (!(s.phase === 'setup' ? a.step === -1 : s.phase === 'play' && a.step === s.step) || !s.sent[seat]) return null;
      if (s.clock.endsAt! - GRACE_MS - now < BACK_MIN_MS) return null;
      return { ...s, sent: put(s.sent, seat, false) };
  }
  // Everything else belongs to the book that is open.
  if (s.phase !== 'reveal' || a.book !== s.order[s.at]) return null;
  const book = openBook(s);
  const closed = s.ri >= book.length;
  switch (a.t) {
    case 'next':
      return closed || a.idx !== s.ri ? null : turn(s, now);
    case 'hold':
      return closed || a.idx !== s.ri || s.held ? null : { ...s, held: true, clock: clock(s, HOLD_MS, now) };
    case 'ready':
      return !closed || s.ready[seat] ? null : checkReady({ ...s, ready: put(s.ready, seat, true) }, now);
    case 'star': {
      const e = book[a.entry];
      if (!closed || !e || e.k === 'p' || e.by === seat || !e.v) return null;
      const slot = e.k === 'd' ? 0 : 1;
      const pair = s.stars[a.book]![seat]!;
      const v = pair[slot] === a.entry ? -1 : a.entry;
      return { ...s, stars: put(s.stars, a.book, put(s.stars[a.book]!, seat, slot === 0 ? [v, pair[1]] : [pair[0], v])) };
    }
  }
}

export function tick(s: DTState, now: number): DTState | null {
  if (s.clock.endsAt === null || now < s.clock.endsAt) return null;
  if (s.phase === 'setup') return checkSetup(s, now, true);
  if (s.phase === 'play') return checkStep(s, now, true);
  return s.phase === 'reveal' ? turn(s, now) : null;
}

/** A player left for good: nobody waits for them. A page they already handed in stays. */
export function leave(s: DTState, seat: Seat, now: number): DTState | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  const t: DTState = { ...s, gone: put(s.gone, seat, true) };
  const few = live(t).length < 2;
  if (t.phase === 'setup') return checkSetup(t, now, few);
  if (t.phase === 'play') return checkStep(t, now, few);
  return checkReady(t, now);
}

export function summary(p: DTPub): ViewSummary {
  const here = seats(p.n).filter((i) => !p.gone[i]);
  const waiting = here.filter((i) => p.busy[i] && !p.done[i]);
  // No scores while the pages travel: a row of zeros says nothing.
  const base = { quiet: true, outcome: null, ...(p.phase === 'reveal' || p.phase === 'over' ? { scores: p.scores } : {}) };
  switch (p.phase) {
    case 'setup':
      return { ...base, toAct: waiting, status: 'Choose your secret phrase' };
    case 'play':
      return { ...base, toAct: waiting, status: `Page ${p.step + 1} of ${p.len}` };
    case 'reveal': {
      const r = p.reveal!;
      const closed = r.idx >= r.len;
      return { ...base, toAct: closed ? here.filter((i) => !r.ready[i]) : here, status: `Book ${r.pos + 1} of ${r.count}, ${closed ? 'time for stars' : `page ${r.idx + 1} of ${r.len}`}` };
    }
    case 'over':
      return { ...base, toAct: [], status: 'All books are read', outcome: outcome(p) };
  }
}

function outcome(p: DTPub): Outcome {
  const top = Math.max(0, ...p.scores);
  if (!p.books?.length) return { winners: [], title: 'The line went quiet', text: 'There are no books to read this time.', noRanking: true };
  if (top === 0) return { winners: [], title: 'The end!', text: 'Nobody gave out any stars, so this one has no winner. The books are still worth another look.', noRanking: true };
  const winners = seats(p.n).filter((i) => p.scores[i] === top);
  return { winners, text: `${top} gold star${top === 1 ? '' : 's'}${winners.length > 1 ? ' each' : ''}` };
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
