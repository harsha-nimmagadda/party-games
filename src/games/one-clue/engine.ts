/**
 * ONE CLUE engine: a co-operative one-word-clue game.
 *
 * The team plays a deck of 9 / 13 / 17 cards. Each card has a secret word. One player (the guesser, rotating) does
 * not see it; everybody else does and secretly writes a one-word clue (TWO clues each while only 3 people play, because
 * one pair of twins would otherwise wipe out everything).
 *  1. clue:  every clue giver writes (the public view only shows how many clues each has handed in).
 *  2. check: clues that are equal, near-equal (plural / simple stem), too close to the secret word, or not a single
 *            word are put out automatically. The clue givers (never the guesser) see all clues, can put out more (same
 *            word family, a translation...) and press "Looks good" (majority) or wait for the timer.
 *  3. guess: the guesser gets only the surviving clues, shuffled and without names, and types a guess or passes.
 *            right: +1 card won. wrong: this card AND the next card of the deck are lost. pass: this card is lost.
 *  4. reveal, then the next card with the next guesser. Result = cards won out of the deck, with a rating line.
 *
 * Players leaving: 4 players becoming 3 while clues are written means one more clue each, with a fresh clock; later in a
 * card nothing changes until the next card. If the guesser leaves, the card gets a NEW word (the next guesser had already
 * seen the old one). Fewer than 3 players ends the match.
 *
 * Pass & play: no timers, the phone goes round the clue givers, the last one checks the clues together with the others
 * (one "Looks good" is enough), then the guesser gets the phone, then everyone looks at the result.
 *
 * Pure and deterministic (seeded rng in the state, `now` passed in). Secrets: the word and every clue live in
 * privateView (givers) until the card is revealed; the guesser only ever gets the surviving clues of the guess phase.
 */
import { pickDistinct } from '../../content/pick';
import { wordPool, type Difficulty } from '../../content/words';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { cleanText, isInt, isIntArray, isObj, isStr, isStrArray, normalizeWord, pick, bool, sameWord } from '../util';

// ---- settings ---------------------------------------------------------------------------------

export interface OCSettings {
  cards: 9 | 13 | 17;
  difficulty: 'easy' | 'mixed' | 'hard';
  adult: boolean;
}

export const DEFAULT_SETTINGS: OCSettings = { cards: 13, difficulty: 'mixed', adult: false };

export function parseSettings(x: unknown): OCSettings {
  const o = isObj(x) ? x : {};
  return {
    cards: pick(o.cards, [9, 13, 17] as const, DEFAULT_SETTINGS.cards),
    difficulty: pick(o.difficulty, ['easy', 'mixed', 'hard'] as const, DEFAULT_SETTINGS.difficulty),
    adult: bool(o.adult, false),
  };
}

const DIFF: Record<OCSettings['difficulty'], Difficulty[]> = { easy: ['easy'], mixed: ['easy', 'medium'], hard: ['medium', 'hard'] };

// ---- timings ----------------------------------------------------------------------------------

export const CLUE_MS = 60_000;
export const CHECK_MS = 20_000;
/** Extra checking time per clue after the first four. */
export const CHECK_EXTRA_MS = 1_500;
export const GUESS_MS = 90_000;
export const REVEAL_MS = 20_000;
export const MAX_CLUE = 24;
export const MAX_GUESS = 40;

// ---- clue judging -----------------------------------------------------------------------------

/** Reason codes for a clue row. */
export const R_OK = 0;
export const R_DUP = 1;
export const R_SECRET = 2;
export const R_MULTI = 3;
export const R_MANUAL = 4;

/** Light stemming on top of normalizeWord(plural): "jumping" / "jumped" / "jumper" -> "jump". */
function stem(w: string): string {
  let s = w;
  for (const suf of ['ing', 'ers', 'er', 'ed', 'ly', 'es']) {
    if (s.endsWith(suf) && s.length - suf.length >= 4) {
      s = s.slice(0, -suf.length);
      break;
    }
  }
  if (s.length > 3 && s[s.length - 1] === s[s.length - 2]) s = s.slice(0, -1);
  return s;
}

const norm = (x: string) => normalizeWord(x, { plural: true });

/** What makes two clues "the same". Scripts and symbols normalizeWord() drops are compared as they were typed. */
function clueKey(clue: string): string {
  const n = norm(clue);
  return n ? stem(n) : clue.normalize('NFKC').toLowerCase().trim();
}

/** Two clues that would put each other out. */
export const sameClue = (a: string, b: string): boolean => clueKey(a) === clueKey(b);

/** True if `clue` is the secret word, a close variant, or contains it (or is a big part of it). */
export function tooClose(clue: string, word: string): boolean {
  const c = norm(clue);
  const w = norm(word);
  if (!c || !w) return false;
  if (c === w || stem(c) === stem(w)) return true;
  if (w.length >= 4 && c.includes(w)) return true;
  if (c.length >= 4 && w.includes(c)) return true;
  return false;
}

/**
 * Reason per clue (one flat list for the card): -1 no clue, R_OK, R_DUP (same word as another clue), R_SECRET (too close to the secret word),
 * R_MULTI (not a single word), R_MANUAL (cancelled by the clue givers).
 */
export function judge(clues: (string | null)[], manual: boolean[], word: string): number[] {
  const out = clues.map((c): number => (c === null ? -1 : /\s/.test(c) ? (tooClose(c.replace(/\s+/g, ''), word) ? R_SECRET : R_MULTI) : tooClose(c, word) ? R_SECRET : R_OK));
  const groups = new Map<string, number[]>();
  clues.forEach((c, i) => {
    if (c === null || out[i] !== R_OK) return;
    const k = clueKey(c);
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  for (const g of groups.values()) if (g.length > 1) for (const i of g) out[i] = R_DUP;
  return out.map((r, i) => (r === R_OK && manual[i] ? R_MANUAL : r));
}

/** Rating line for the end of the match. */
export function rating(won: number, total: number): string {
  const f = total > 0 ? won / total : 0;
  if (won >= total && total > 0) return 'Perfect mind meld';
  if (f >= 0.85) return 'Practically telepathic';
  if (f >= 0.7) return 'Great minds think alike';
  if (f >= 0.5) return 'A solid hive mind';
  if (f >= 0.3) return 'Getting warmer: keep practising';
  if (won > 0) return 'Awkward silences, but you scraped a few';
  return 'Total mystery: nobody was on the same page';
}

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'clue' | 'check' | 'guess' | 'reveal' | 'over';
export type Res = 'w' | 'l' | 'p' | 'b';

export interface ClueRow {
  s: Seat;
  /** Which of that player's clues (0, or 1 for a second one). */
  i: number;
  t: string;
  r: number;
}

export interface HistRow {
  w: string;
  r: Res;
  g: string | null;
  /** Who was guessing (null for a card lost without play). */
  s: Seat | null;
}

export interface Reveal {
  word: string;
  clues: ClueRow[];
  guess: string | null;
  res: 'w' | 'l' | 'p';
  burned: string | null;
  guesser: Seat;
}

interface Clock {
  n: number;
  limitMs: number;
  endsAt: number;
}

export interface OCState {
  n: number;
  settings: OCSettings;
  pass: boolean;
  rng: number;
  deck: string[];
  /** Words kept back to replace a card whose guesser left. */
  spare: string[];
  pos: number;
  won: number;
  guesser: Seat;
  phase: Phase;
  /** Clues each giver writes for this card. */
  per: number;
  /** Per seat: the clues handed in so far. */
  clues: string[][];
  /** Per seat, per clue: put out by the clue givers. */
  manual: boolean[][];
  ok: boolean[];
  /** Guess phase: the surviving clues, shuffled so their order says nothing about who wrote them. */
  jar: string[];
  clock: Clock | null;
  clockN: number;
  reveal: Reveal | null;
  history: HistRow[];
  gone: boolean[];
  aborted: boolean;
}

// ---- actions ----------------------------------------------------------------------------------

export type OCAction = { t: 'clue'; text: string } | { t: 'cancel'; seat: Seat; i: number; on: boolean } | { t: 'ok' } | { t: 'guess'; text: string } | { t: 'pass' } | { t: 'next' };

export function parseAction(x: unknown): OCAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'ok':
    case 'pass':
    case 'next':
      return { t: x.t };
    case 'clue': {
      const text = cleanText(x.text, MAX_CLUE);
      return text ? { t: 'clue', text } : null;
    }
    case 'guess': {
      const text = cleanText(x.text, MAX_GUESS);
      return text ? { t: 'guess', text } : null;
    }
    case 'cancel':
      // `on` says what is wanted (put out / light again), so two people tapping at once do not undo each other.
      return isInt(x.seat, 0, 99) && isInt(x.i, 0, 1) && typeof x.on === 'boolean' ? { t: 'cancel', seat: x.seat, i: x.i, on: x.on } : null;
    default:
      return null;
  }
}

// ---- helpers ----------------------------------------------------------------------------------

const live = (s: OCState): Seat[] => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i]);
const givers = (s: OCState): Seat[] => live(s).filter((i) => i !== s.guesser);
const need = (s: OCState): number => (s.pass ? 1 : Math.floor(givers(s).length / 2) + 1);
const perFor = (s: OCState): number => (live(s).length === 3 ? 2 : 1);
const allIn = (s: OCState): boolean => givers(s).every((g) => s.clues[g]!.length >= s.per);
const okEnough = (s: OCState): boolean => givers(s).filter((g) => s.ok[g]).length >= need(s);
const word = (s: OCState): string => s.deck[s.pos] ?? '';

function withClock(s: OCState, ms: number, now: number): OCState {
  const n = s.clockN + 1;
  if (s.pass) return { ...s, clockN: n, clock: null }; // the phone is going round: nobody is rushed
  return { ...s, clockN: n, clock: { n, limitMs: ms, endsAt: now + ms } };
}

function nextLive(s: OCState, from: Seat): Seat | null {
  for (let k = 1; k <= s.n; k++) {
    const i = (from + k) % s.n;
    if (!s.gone[i]) return i;
  }
  return null;
}

function abort(s: OCState): OCState {
  return { ...s, phase: 'over', aborted: true, clock: null };
}

/** Start the clue phase of the current card with `guesser`. */
function startCard(s: OCState, guesser: Seat, now: number): OCState {
  if (live(s).length < 3) return abort(s);
  const none = () => Array.from({ length: s.n }, () => []);
  return withClock({ ...s, guesser, phase: 'clue', per: perFor(s), clues: none(), manual: none(), ok: Array(s.n).fill(false), jar: [], reveal: null }, CLUE_MS, now);
}

export function rows(s: OCState): ClueRow[] {
  const flat = s.clues.flatMap((list, seat) => list.map((t, i) => ({ s: seat, i, t, m: !!s.manual[seat]?.[i] })));
  const r = judge(flat.map((x) => x.t), flat.map((x) => x.m), word(s));
  return flat.map((x, k) => ({ s: x.s, i: x.i, t: x.t, r: r[k]! }));
}

function enterCheck(s: OCState, now: number): OCState {
  const count = s.clues.reduce((k, l) => k + l.length, 0);
  if (count === 0) return enterGuess(s, now); // nothing to check
  return withClock({ ...s, phase: 'check', ok: Array(s.n).fill(false), manual: s.clues.map((l) => l.map(() => false)) }, CHECK_MS + Math.max(0, count - 4) * CHECK_EXTRA_MS, now);
}

function enterGuess(s: OCState, now: number): OCState {
  const rng = makeRng(s.rng);
  const jar = shuffle(
    rows(s)
      .filter((x) => x.r === R_OK)
      .map((x) => x.t),
    rng,
  );
  return withClock({ ...s, phase: 'guess', jar, rng: rng.state() }, GUESS_MS, now);
}

/** Resolve the card with `guess` (null = pass / timeout) and enter the reveal. */
function resolve(s: OCState, guess: string | null, now: number): OCState {
  const w = word(s);
  const correct = guess !== null && sameWord(guess, w);
  const res: 'w' | 'l' | 'p' = correct ? 'w' : guess === null ? 'p' : 'l';
  const history: HistRow[] = [...s.history, { w, r: res, g: guess, s: s.guesser }];
  let pos = s.pos + 1;
  let burned: string | null = null;
  if (res === 'l' && pos < s.deck.length) {
    burned = s.deck[pos]!;
    history.push({ w: burned, r: 'b', g: null, s: null });
    pos++;
  }
  const reveal: Reveal = { word: w, clues: rows(s), guess, res, burned, guesser: s.guesser };
  return withClock({ ...s, phase: 'reveal', history, pos, won: s.won + (correct ? 1 : 0), reveal }, REVEAL_MS, now);
}

function advance(s: OCState, now: number): OCState {
  if (s.pos >= s.deck.length) return { ...s, phase: 'over', clock: null };
  const g = nextLive(s, s.guesser);
  return g === null ? abort(s) : startCard(s, g, now);
}

// ---- init -------------------------------------------------------------------------------------

export function init(players: PlayerInfo[], settings: OCSettings, seed: number, now: number, mode: PlayMode = 'online'): OCState {
  const n = players.length;
  const rng = makeRng(seed);
  const pool = wordPool({ difficulty: DIFF[settings.difficulty], adult: settings.adult }).map((e) => e.w);
  const words = pickDistinct(rng, pool, settings.cards + n);
  const deck = words.slice(0, settings.cards);
  const guesser = rng.int(n);
  const base: OCState = {
    n,
    settings,
    pass: mode === 'pass',
    rng: rng.state(),
    deck,
    spare: words.slice(settings.cards),
    pos: 0,
    won: 0,
    guesser,
    phase: 'clue',
    per: 1,
    clues: [],
    manual: [],
    ok: [],
    jar: [],
    clock: null,
    clockN: 0,
    reveal: null,
    history: [],
    gone: Array(n).fill(false),
    aborted: false,
  };
  return startCard(base, guesser, now);
}

// ---- apply / tick / leave ---------------------------------------------------------------------

export function apply(s: OCState, seat: Seat, a: OCAction, now: number): OCState | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat]) return null;
  const isGiver = seat !== s.guesser;
  switch (a.t) {
    case 'clue': {
      const mine = s.clues[seat]!;
      if (s.phase !== 'clue' || !isGiver || mine.length >= s.per) return null;
      // Your own two clues must differ: ask for another one instead of letting them put each other out.
      if (mine.some((c) => sameClue(c, a.text))) return null;
      const clues = s.clues.slice();
      clues[seat] = [...mine, a.text];
      const t = { ...s, clues };
      return allIn(t) ? enterCheck(t, now) : t;
    }
    case 'cancel': {
      if (s.phase !== 'check' || !isGiver) return null;
      const row = rows(s).find((x) => x.s === a.seat && x.i === a.i);
      // Clues that went out by themselves stay out.
      if (!row || row.r !== (a.on ? R_OK : R_MANUAL)) return null;
      const manual = s.manual.map((l) => l.slice());
      manual[a.seat]![a.i] = a.on;
      // Changing the list asks for a fresh "looks good".
      return { ...s, manual, ok: Array(s.n).fill(false) };
    }
    case 'ok': {
      if (s.phase !== 'check' || !isGiver || s.ok[seat]) return null;
      const ok = s.ok.slice();
      ok[seat] = true;
      const t = { ...s, ok };
      return okEnough(t) ? enterGuess(t, now) : t;
    }
    case 'guess':
      if (s.phase !== 'guess' || seat !== s.guesser) return null;
      return resolve(s, a.text, now);
    case 'pass':
      if (s.phase !== 'guess' || seat !== s.guesser) return null;
      return resolve(s, null, now);
    case 'next':
      return s.phase === 'reveal' ? advance(s, now) : null;
  }
}

export function tick(s: OCState, now: number): OCState | null {
  if (!s.clock || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'clue':
      return enterCheck(s, now);
    case 'check':
      return enterGuess(s, now);
    case 'guess':
      return resolve(s, null, now);
    case 'reveal':
      return advance(s, now);
    default:
      return null;
  }
}

export function leave(s: OCState, seat: Seat, now: number): OCState | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat] || s.phase === 'over') return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: OCState = { ...s, gone };
  if (live(t).length < 3) return abort(t);
  if (s.phase === 'reveal') return t;
  if (seat === s.guesser) {
    // The guesser vanished: fresh clues with the next guesser, and a new word, since that player had seen this one.
    const g = nextLive(t, seat);
    if (g === null) return abort(t);
    const [fresh, ...spare] = t.spare;
    const deck = t.deck.slice();
    if (fresh !== undefined) deck[t.pos] = fresh;
    return startCard({ ...t, deck, spare }, g, now);
  }
  if (s.phase === 'clue') {
    const per = Math.max(t.per, perFor(t));
    const u = { ...t, per };
    if (allIn(u)) return enterCheck(u, now);
    // Down to 3 people: one more clue each, so everybody gets the full time again.
    return per > t.per ? withClock(u, CLUE_MS, now) : u;
  }
  if (s.phase === 'check') return okEnough(t) ? enterGuess(t, now) : t;
  return t;
}

// ---- views ------------------------------------------------------------------------------------

export interface OCPub {
  n: number;
  cards: number;
  /** Pass & play: one shared phone. */
  pass: boolean;
  /** Index (0-based) of the card on the table; during a reveal that is still the card just played. */
  pos: number;
  won: number;
  guesser: Seat;
  phase: Phase;
  /** Clues each giver writes for this card (2 with three players). */
  per: number;
  /** How many clues each seat has handed in. */
  submitted: number[];
  ok: boolean[];
  need: number;
  /** Guess phase: how many clues survived (the guesser sees them). */
  survivors: number | null;
  timer: { n: number; limitMs: number } | null;
  reveal: Reveal | null;
  history: HistRow[];
  gone: boolean[];
  aborted: boolean;
}

export type OCPriv = { role: 'giver'; word: string; mine: string[]; rows: ClueRow[]; ok: boolean } | { role: 'guesser'; clues: string[] };

export type OCView = PartyView<OCPub, OCPriv>;

export function publicView(s: OCState): OCPub {
  return {
    n: s.n,
    cards: s.deck.length,
    pass: s.pass,
    pos: s.phase === 'reveal' && s.reveal ? s.pos - (s.reveal.burned === null ? 1 : 2) : Math.min(s.pos, s.deck.length),
    won: s.won,
    guesser: s.guesser,
    phase: s.phase,
    per: s.per,
    submitted: s.clues.map((c) => c.length),
    ok: s.ok.slice(),
    need: need(s),
    survivors: s.phase === 'guess' ? s.jar.length : null,
    timer: s.clock ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    reveal: s.phase === 'reveal' || s.phase === 'over' ? s.reveal : null,
    history: s.history.map((h) => ({ ...h })),
    gone: s.gone.slice(),
    aborted: s.aborted,
  };
}

export function privateView(s: OCState, seat: Seat): OCPriv | null {
  if (!isInt(seat, 0, s.n - 1) || s.gone[seat] || s.phase === 'over' || s.phase === 'reveal') return null;
  if (seat === s.guesser) {
    if (s.phase !== 'guess') return null;
    return { role: 'guesser', clues: s.jar.slice() };
  }
  return { role: 'giver', word: word(s), mine: s.clues[seat]!.slice(), rows: s.phase === 'clue' ? [] : rows(s), ok: !!s.ok[seat] };
}

const PHASES: Phase[] = ['clue', 'check', 'guess', 'reveal', 'over'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');

function parseRows(x: unknown, n: number): ClueRow[] | null {
  if (!Array.isArray(x) || x.length > n * 2) return null;
  const out: ClueRow[] = [];
  for (const r of x) {
    if (!isObj(r) || !isInt(r.s, 0, n - 1) || !isInt(r.i, 0, 1) || !isStr(r.t, MAX_CLUE * 4) || !isInt(r.r, 0, 4)) return null;
    out.push({ s: r.s, i: r.i, t: r.t, r: r.r });
  }
  return out;
}

export function parseView(x: unknown): OCView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100) || !isInt(p.cards, 1, 17)) return null;
  const n = p.n;
  const cards = p.cards;
  if (!isInt(p.pos, 0, cards) || !isInt(p.won, 0, cards) || !isInt(p.guesser, 0, n - 1) || !PHASES.includes(p.phase as Phase)) return null;
  if (!isInt(p.per, 1, 2) || !isIntArray(p.submitted, n, 0, 2) || typeof p.pass !== 'boolean') return null;
  if (!boolArr(p.ok, n) || !isInt(p.need, 1, 100) || !boolArr(p.gone, n) || typeof p.aborted !== 'boolean') return null;
  if (!(p.survivors === null || isInt(p.survivors, 0, n * 2))) return null;
  let timer: OCPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  let reveal: Reveal | null = null;
  if (p.reveal !== null) {
    const r = p.reveal;
    if (!isObj(r) || !isStr(r.word, 60) || !(r.guess === null || isStr(r.guess, MAX_GUESS * 4)) || !['w', 'l', 'p'].includes(r.res as string)) return null;
    if (!(r.burned === null || isStr(r.burned, 60)) || !isInt(r.guesser, 0, n - 1)) return null;
    const clues = parseRows(r.clues, n);
    if (!clues) return null;
    reveal = { word: r.word, clues, guess: r.guess as string | null, res: r.res as 'w' | 'l' | 'p', burned: r.burned as string | null, guesser: r.guesser };
  }
  if (!Array.isArray(p.history) || p.history.length > cards) return null;
  const history: HistRow[] = [];
  for (const h of p.history) {
    if (!isObj(h) || !isStr(h.w, 60) || !['w', 'l', 'p', 'b'].includes(h.r as string) || !(h.g === null || isStr(h.g, MAX_GUESS * 4)) || !(h.s === null || isInt(h.s, 0, n - 1))) return null;
    history.push({ w: h.w, r: h.r as Res, g: h.g as string | null, s: h.s as Seat | null });
  }
  const pub: OCPub = {
    n,
    cards,
    pass: p.pass,
    pos: p.pos,
    won: p.won,
    guesser: p.guesser,
    phase: p.phase as Phase,
    per: p.per,
    submitted: p.submitted,
    ok: p.ok,
    need: p.need,
    survivors: p.survivors as number | null,
    timer,
    reveal,
    history,
    gone: p.gone,
    aborted: p.aborted,
  };
  let priv: OCPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q)) return null;
    if (q.role === 'giver') {
      const rws = parseRows(q.rows, n);
      if (!rws || !isStr(q.word, 60) || !isStrArray(q.mine, null, MAX_CLUE * 4) || q.mine.length > 2 || typeof q.ok !== 'boolean') return null;
      priv = { role: 'giver', word: q.word, mine: q.mine, rows: rws, ok: q.ok };
    } else if (q.role === 'guesser') {
      if (!Array.isArray(q.clues) || q.clues.length > n * 2 || !q.clues.every((c) => isStr(c, MAX_CLUE * 4))) return null;
      priv = { role: 'guesser', clues: q.clues as string[] };
    } else return null;
  }
  return { pub, priv };
}

/** Clue givers in the order the phone goes round (pass & play), starting after the guesser. */
export function writers(p: OCPub): Seat[] {
  return Array.from({ length: p.n - 1 }, (_, k) => (p.guesser + 1 + k) % p.n).filter((i) => !p.gone[i]);
}

export function summary(p: OCPub): ViewSummary {
  const all = Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]);
  const giv = all.filter((i) => i !== p.guesser);
  const round = writers(p);
  let toAct: Seat[] = [];
  let passTo: Seat | null = null;
  let status = `Card ${Math.min(p.pos + 1, p.cards)} of ${p.cards} · ${p.won} won`;
  switch (p.phase) {
    case 'clue':
      toAct = giv.filter((i) => p.submitted[i]! < p.per);
      passTo = round.find((i) => p.submitted[i]! < p.per) ?? null;
      status += ' · writing clues';
      break;
    case 'check':
      toAct = giv.filter((i) => !p.ok[i]);
      passTo = round[round.length - 1] ?? null;
      status += ' · checking clues';
      break;
    case 'guess':
      toAct = [p.guesser];
      passTo = p.guesser;
      status += ' · guess!';
      break;
    case 'reveal':
      toAct = all;
      status += p.reveal ? (p.reveal.res === 'w' ? ' · got it' : p.reveal.res === 'p' ? ' · passed' : ' · missed') : '';
      break;
    case 'over':
      status = `Final: ${p.won} of ${p.cards}`;
      break;
  }
  // No scores: it is a team game, a number per player would mean nothing.
  return {
    toAct,
    status,
    outcome: p.phase === 'over' ? outcome(p) : null,
    ...(p.pass ? { passTo } : {}),
    ...(p.phase === 'clue' ? { lingerMs: 1100 } : {}),
    ...(p.phase === 'guess' ? { turnText: 'Your turn to guess!' } : {}),
    ...(p.phase === 'reveal' ? { quiet: true } : {}),
  };
}

function outcome(p: OCPub): Outcome {
  const cards = (k: number) => `${k} card${k === 1 ? '' : 's'}`;
  if (p.aborted) {
    const played = p.history.length;
    const text = played ? `Too few players were left. You won ${p.won} of the ${cards(played)} so far.` : 'Too few players were left.';
    return { winners: [], title: 'The match stopped early', text, noRanking: true };
  }
  // Co-op: the whole table wins together when at least half the deck was guessed.
  const winners = p.won * 2 >= p.cards ? Array.from({ length: p.n }, (_, i) => i).filter((i) => !p.gone[i]) : [];
  const title = p.won === 0 ? 'No lanterns lit tonight' : `${p.won} lantern${p.won === 1 ? '' : 's'} lit`;
  return { winners, title, text: `${rating(p.won, p.cards)}. You won ${p.won} of ${cards(p.cards)}.`, noRanking: true };
}

export const engine: GameEngine<OCState, OCAction, OCPub, OCPriv, OCSettings> = {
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
