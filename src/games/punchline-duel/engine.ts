/**
 * PUNCHLINE DUEL engine.
 *
 * Players (the first 10 seats) write funny answers to prompts; everyone else in the room is the AUDIENCE: they do not
 * write, but they vote.
 *   Round 1 and 2: every prompt goes to exactly TWO players and every player gets exactly TWO prompts (a ring over a
 *     shuffled order; round 2 avoids repeating a pair when it can). The duels are shown one at a time, everyone except the
 *     two authors votes, then votes and authors are revealed. A scoreboard closes the round.
 *   Final: ONE prompt, every player answers, then everybody picks favourites (never their own): 3 picks with 7 answers or
 *     more, 2 with 5 or 6, else 1.
 *
 * SCORING (tests pin it)
 *   A duel has a pot: 1000 in round 1, 2000 in round 2. The votes share it, rounded to 10s.
 *   Audience: all their votes together weigh 3 votes at most (up to 3 audience votes count in full).
 *   House votes: with fewer than 3 votes the house adds one vote to EACH side. So a single vote is worth 2/3 of the pot, not
 *   all of it, and a duel without votes is split in half.
 *   SWEEP = every vote cast (at least 2) went to one side: +250 x round.
 *   Solo = only one side answered: no vote, that answer gets 3/4 of the pot (an opponent who ran out of time is no jackpot).
 *   Nobody answered: the duel is dropped before the show, so the duel count is right.
 *   Final: 300 points for every pick (audience picks weigh as above). No picks at all: every answer gets 300.
 *
 * ANONYMITY: the public view never maps an answer to its author until that duel's reveal. Nothing else may hint at it:
 *   per-seat "voted" flags are not public in a duel (the authors are the ones who never vote), nor is the number of people
 *   who can still vote (it would move when somebody who is not an author leaves). Private views have the same length for
 *   authors and voters, because in big rooms everybody can see how long the sealed text is. The player strip gets the new
 *   scores only after the reveal (summary), so it does not spoil the result.
 *
 * Actions name the prompt they are for, so a late one can never land on the next duel.
 */
import { pickDistinct } from '../../content/pick';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { cleanText, isInt, isIntArray, isObj, pick } from '../util';
import { FAMILY_COUNT, PROMPTS } from './prompts';

// ---- settings ---------------------------------------------------------------------------------

export interface PDSettings {
  /** Seconds to write the answers of a round. */
  writeSec: 60 | 90;
  /** Seconds to vote on one duel (the final vote gets double). */
  voteSec: 15 | 20;
  adult: boolean;
}
export const DEFAULT_SETTINGS: PDSettings = { writeSec: 60, voteSec: 15, adult: false };

export function parseSettings(x: unknown): PDSettings {
  const o = isObj(x) ? x : {};
  return {
    writeSec: pick(o.writeSec, [60, 90] as const, 60),
    voteSec: pick(o.voteSec, [15, 20] as const, 15),
    adult: o.adult === true,
  };
}

// ---- constants --------------------------------------------------------------------------------

export const MAX_CONTESTANTS = 10;
export const ANSWER_MAX = 60;
/** The answers of a duel are lit one after the other before the vote: added to the voting time. */
export const VOTE_INTRO_MS = 2_500;
/** A reveal plays for this long on every phone; before that nobody can skip it. */
export const PLAY_MS = 5_000;
export const SWEEP_EXTRA_MS = 1_200;
export const SOLO_PLAY_MS = 2_600;
export const finalPlayMs = (answers: number): number => 1_600 + answers * 900;
/** Time to enjoy a finished reveal before the show goes on by itself. */
export const READ_MS = 9_000;
export const FINAL_READ_MS = 20_000;
export const BOARD_MS = 15_000;
export const BOARD_MIN_MS = 1_500;
/** The host waits a little longer than the clock shows: phones send what is typed when their clock hits zero. */
export const WRITE_GRACE_MS = 1_500;
export const VOTE_GRACE_MS = 500;
export const DUEL_POT = 1000;
export const SWEEP_BONUS = 250;
export const FINAL_VOTE_PTS = 300;
/** All audience votes together weigh this many votes at most. */
export const AUDIENCE_MAX = 3;
/** With fewer votes than this, the house adds one to each side. */
export const HOUSE_BELOW = 3;
export const SOLO_SHARE = 0.75;
export const MAX_PICKS = 3;
export const maxPicks = (answers: number): number => (answers >= 7 ? 3 : answers >= 5 ? 2 : 1);
export const mult = (round: number): number => (round === 2 ? 2 : 1);

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'write' | 'vote' | 'reveal' | 'board' | 'over';

export interface Duel {
  prompt: number;
  a: Seat;
  b: Seat;
  ans: (string | null)[];
}

export interface DuelRes {
  authors: [Seat, Seat];
  pts: [number, number];
  /** Share of the pot in percent (sums to 100). */
  pct: [number, number];
  /** The house added a vote to each side. */
  house: boolean;
  /** Player votes per side. */
  cv: [number, number];
  /** Audience votes per side. */
  av: [number, number];
  sweep: boolean;
  /** Only one side had an answer. */
  solo: boolean;
  voters: [Seat[], Seat[]];
}

export interface FinalRes {
  /** Per displayed answer (same index as the answers array). */
  author: Seat[];
  cv: number[];
  av: number[];
  pts: number[];
}

/** The line of the night: the answer that won the room over the most. */
export interface Best {
  prompt: number;
  text: string;
  author: Seat;
  votes: number;
  of: number;
}

/** Frozen when the match ends, so that people leaving afterwards change nothing. */
export interface Ended {
  winners: Seat[];
  /** Who had left before the end: listed without a rank. */
  left: boolean[];
  /** Ended early: too few players. */
  few: boolean;
  best: Best | null;
}

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface PDState {
  n: number;
  c: number;
  settings: PDSettings;
  rng: number;
  /** 1, 2 = duel rounds, 3 = final. */
  round: 1 | 2 | 3;
  phase: Phase;
  clock: Clock;
  duels: Duel[];
  cur: number;
  /** Duel votes per seat: -1 none, 0 / 1 = side. */
  votes: number[];
  fprompt: number;
  fans: (string | null)[];
  /** Final: displayed order -> author seat (after the answers closed). */
  forder: Seat[];
  /** Final picks per seat (displayed indices), null = not voted. */
  fpicks: (number[] | null)[];
  res: DuelRes | null;
  fres: FinalRes | null;
  scores: number[];
  delta: number[];
  gone: boolean[];
  used: number[];
  /** Pairs "a-b" already dueled (round 2 avoids repeating them). */
  pairs: string[];
  minNext: number;
  best: Best | null;
  ended: Ended | null;
}

// ---- actions ----------------------------------------------------------------------------------

export type PDAction =
  | { t: 'answer'; p: number; text: string }
  | { t: 'fanswer'; text: string }
  | { t: 'vote'; p: number; side: 0 | 1 }
  | { t: 'fvote'; picks: number[] }
  | { t: 'next' };

const isPrompt = (x: unknown): x is number => isInt(x, 0, PROMPTS.length - 1);

export function parseAction(x: unknown): PDAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'next':
      return { t: 'next' };
    case 'answer': {
      const text = cleanText(x.text, ANSWER_MAX);
      return text !== null && isPrompt(x.p) ? { t: 'answer', p: x.p, text } : null;
    }
    case 'fanswer': {
      const text = cleanText(x.text, ANSWER_MAX);
      return text !== null ? { t: 'fanswer', text } : null;
    }
    case 'vote':
      return isPrompt(x.p) && (x.side === 0 || x.side === 1) ? { t: 'vote', p: x.p, side: x.side } : null;
    case 'fvote':
      if (!isIntArray(x.picks, null, 0, 9) || x.picks.length < 1 || x.picks.length > MAX_PICKS || new Set(x.picks).size !== x.picks.length) return null;
      return { t: 'fvote', picks: x.picks };
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

export interface PDPub {
  n: number;
  /** Number of contestants (seats 0..c-1); the rest is audience. */
  c: number;
  round: 1 | 2 | 3;
  phase: Phase;
  /** Current duel (0-based) and how many duels the round has. */
  duel: number;
  duels: number;
  timer: { n: number; limitMs: number } | null;
  /** Writing: players who have sent everything. Final vote: everybody who has picked. Never used in a duel's vote. */
  done: boolean[];
  /** Prompt id of the current duel (vote / reveal) or of the final. */
  prompt: number | null;
  /** The two answers (vote / reveal of a duel) or the final answers in display order; null = "(no answer)". */
  answers: (string | null)[] | null;
  /** Votes in so far. */
  voted: number;
  res: DuelRes | null;
  fres: FinalRes | null;
  scores: number[];
  delta: number[];
  gone: boolean[];
  ended: Ended | null;
}

/** Private view (tiny, <= 300 bytes in big rooms). */
export type PDPriv =
  /** My prompts of this round; x = already sent. */
  | { k: 'w'; r: number; w: { p: number; x: 0 | 1 }[] }
  /** Duel on prompt p: am I an author (a), my vote (v: 0 none, 1 left, 2 right). Same length for everybody. */
  | { k: 'v'; p: number; a: 0 | 1; v: 0 | 1 | 2 }
  | { k: 'f'; own: number; picks: number[] };

export type PDView = PartyView<PDPub, PDPriv>;

const zeros = (n: number): number[] => Array<number>(n).fill(0);
const seatsOf = (n: number): Seat[] => Array.from({ length: n }, (_, i) => i);

function doneFlags(s: PDState): boolean[] {
  return seatsOf(s.n).map((i) => {
    if (s.gone[i]) return false;
    if (s.phase === 'vote') return s.round === 3 && s.fpicks[i] !== null;
    if (s.phase !== 'write' || i >= s.c) return false;
    if (s.round === 3) return s.fans[i] !== null;
    return s.duels.every((d) => (d.a !== i || d.ans[0] !== null) && (d.b !== i || d.ans[1] !== null));
  });
}

/** Seats that may still vote right now. */
function voters(s: PDState): Seat[] {
  if (s.phase !== 'vote') return [];
  const live = seatsOf(s.n).filter((i) => !s.gone[i]);
  if (s.round < 3) {
    const d = s.duels[s.cur]!;
    return live.filter((i) => i !== d.a && i !== d.b);
  }
  return live.filter((i) => s.forder.some((a) => a !== i));
}

export function publicView(s: PDState): PDPub {
  const inDuel = s.round < 3 && s.cur >= 0 && s.cur < s.duels.length && (s.phase === 'vote' || s.phase === 'reveal');
  const d = inDuel ? s.duels[s.cur]! : null;
  // Votes stay when their owner leaves, so this number never tells who left.
  const voted = s.phase !== 'vote' ? 0 : s.round < 3 ? s.votes.filter((v) => v >= 0).length : s.fpicks.filter((v) => v !== null).length;
  let answers: (string | null)[] | null = null;
  let prompt: number | null = null;
  if (d) {
    answers = d.ans.slice();
    prompt = d.prompt;
  } else if (s.round === 3 && s.phase !== 'write' && s.phase !== 'over') {
    answers = s.forder.map((a) => s.fans[a] ?? null);
  }
  if (s.round === 3) prompt = s.fprompt;
  if (s.phase === 'over' && s.fres) answers = s.forder.map((a) => s.fans[a] ?? null);
  return {
    n: s.n,
    c: s.c,
    round: s.round,
    phase: s.phase,
    duel: s.round < 3 ? Math.max(0, s.cur) : 0,
    duels: s.round < 3 ? s.duels.length : 0,
    timer: s.clock.limitMs > 0 && s.phase !== 'over' ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    done: doneFlags(s),
    prompt,
    answers,
    voted,
    res: s.phase === 'reveal' && s.round < 3 ? s.res : null,
    fres: (s.phase === 'reveal' || s.phase === 'over') && s.round === 3 ? s.fres : null,
    scores: s.scores.slice(),
    delta: s.delta.slice(),
    gone: s.gone.slice(),
    ended: s.ended,
  };
}

export function privateView(s: PDState, seat: Seat): PDPriv | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || s.phase === 'over') return null;
  if (s.phase === 'write') {
    if (s.round === 3 || seat >= s.c) return null;
    const w: { p: number; x: 0 | 1 }[] = [];
    for (const d of s.duels) {
      if (d.a === seat) w.push({ p: d.prompt, x: d.ans[0] !== null ? 1 : 0 });
      if (d.b === seat) w.push({ p: d.prompt, x: d.ans[1] !== null ? 1 : 0 });
    }
    return { k: 'w', r: s.round, w };
  }
  if (s.phase === 'vote') {
    if (s.round < 3) {
      const d = s.duels[s.cur]!;
      return { k: 'v', p: d.prompt, a: seat === d.a || seat === d.b ? 1 : 0, v: ((s.votes[seat] ?? -1) + 1) as 0 | 1 | 2 };
    }
    return { k: 'f', own: s.forder.indexOf(seat), picks: s.fpicks[seat] ?? [] };
  }
  return null;
}

const PHASES: Phase[] = ['write', 'vote', 'reveal', 'board', 'over'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const ansOk = (x: unknown): x is string | null => x === null || (typeof x === 'string' && x.length <= ANSWER_MAX * 4 && x.length > 0);
const pair = (x: unknown, ok: (v: unknown) => boolean): boolean => Array.isArray(x) && x.length === 2 && ok(x[0]) && ok(x[1]);

function parseDuelRes(x: unknown, n: number): DuelRes | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || typeof x.sweep !== 'boolean' || typeof x.solo !== 'boolean' || typeof x.house !== 'boolean') return undefined;
  const seat = (v: unknown) => isInt(v, 0, n - 1);
  const cnt = (v: unknown) => isInt(v, 0, 100);
  const pts = (v: unknown) => isInt(v, 0, 20000);
  if (!pair(x.authors, seat) || !pair(x.pts, pts) || !pair(x.pct, cnt) || !pair(x.cv, cnt) || !pair(x.av, cnt)) return undefined;
  if (!Array.isArray(x.voters) || x.voters.length !== 2 || !x.voters.every((v) => isIntArray(v, null, 0, n - 1) && v.length <= 100)) return undefined;
  return { authors: x.authors as [Seat, Seat], pts: x.pts as [number, number], cv: x.cv as [number, number], av: x.av as [number, number], pct: x.pct as [number, number], house: x.house, sweep: x.sweep, solo: x.solo, voters: x.voters as [Seat[], Seat[]] };
}

function parseFinalRes(x: unknown, n: number): FinalRes | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isIntArray(x.author, null, 0, n - 1) || x.author.length > MAX_CONTESTANTS) return undefined;
  const k = x.author.length;
  if (!isIntArray(x.cv, k, 0, 100) || !isIntArray(x.av, k, 0, 100) || !isIntArray(x.pts, k, 0, 100000)) return undefined;
  return { author: x.author, cv: x.cv, av: x.av, pts: x.pts };
}

function parseEnded(x: unknown, n: number): Ended | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isIntArray(x.winners, null, 0, n - 1) || x.winners.length > MAX_CONTESTANTS || !boolArr(x.left, n) || typeof x.few !== 'boolean') return undefined;
  let best: Best | null = null;
  if (x.best !== null) {
    const b = x.best;
    if (!isObj(b) || !isPrompt(b.prompt) || !ansOk(b.text) || b.text === null || !isInt(b.author, 0, n - 1) || !isInt(b.votes, 0, 100) || !isInt(b.of, 1, 100)) return undefined;
    best = { prompt: b.prompt, text: b.text, author: b.author, votes: b.votes, of: b.of };
  }
  return { winners: x.winners, left: x.left, few: x.few, best };
}

export function parseView(x: unknown): PDView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100) || !isInt(p.c, 3, MAX_CONTESTANTS) || p.c > p.n) return null;
  const n = p.n;
  if (!isInt(p.round, 1, 3) || !PHASES.includes(p.phase as Phase) || !isInt(p.duel, 0, 9) || !isInt(p.duels, 0, 10)) return null;
  if (!boolArr(p.done, n) || !boolArr(p.gone, n) || !isIntArray(p.scores, n, -1_000_000, 1_000_000) || !isIntArray(p.delta, n, -100000, 100000)) return null;
  if (!(p.prompt === null || isPrompt(p.prompt)) || !isInt(p.voted, 0, 100)) return null;
  let timer: PDPub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 1, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  let answers: (string | null)[] | null = null;
  if (p.answers !== null) {
    if (!Array.isArray(p.answers) || p.answers.length > MAX_CONTESTANTS || !p.answers.every(ansOk)) return null;
    answers = p.answers as (string | null)[];
  }
  const res = parseDuelRes(p.res, n);
  const fres = parseFinalRes(p.fres, n);
  const ended = parseEnded(p.ended, n);
  if (res === undefined || fres === undefined || ended === undefined) return null;
  if ((p.phase === 'over') !== (ended !== null)) return null;
  if (fres && answers && fres.author.length !== answers.length) return null;
  const pub: PDPub = { n, c: p.c, round: p.round as 1 | 2 | 3, phase: p.phase as Phase, duel: p.duel, duels: p.duels, timer, done: p.done, prompt: p.prompt as number | null, answers, voted: p.voted, res, fres, scores: p.scores, delta: p.delta, gone: p.gone, ended };
  let priv: PDPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q)) return null;
    if (q.k === 'w') {
      if (!isInt(q.r, 1, 2) || !Array.isArray(q.w) || q.w.length > 4) return null;
      for (const e of q.w) if (!isObj(e) || !isPrompt(e.p) || !(e.x === 0 || e.x === 1)) return null;
      priv = { k: 'w', r: q.r, w: q.w as { p: number; x: 0 | 1 }[] };
    } else if (q.k === 'v') {
      if (!isPrompt(q.p) || !isInt(q.a, 0, 1) || !isInt(q.v, 0, 2)) return null;
      priv = { k: 'v', p: q.p, a: q.a as 0 | 1, v: q.v as 0 | 1 | 2 };
    } else if (q.k === 'f') {
      if (!isInt(q.own, -1, 9) || !isIntArray(q.picks, null, 0, 9) || q.picks.length > MAX_PICKS) return null;
      priv = { k: 'f', own: q.own, picks: q.picks };
    } else return null;
  }
  return { pub, priv };
}

// ---- rules ------------------------------------------------------------------------------------

const roundTo10 = (x: number): number => Math.round(x / 10) * 10;
const liveContestants = (s: PDState): Seat[] => seatsOf(s.c).filter((i) => !s.gone[i]);
const pairKey = (a: Seat, b: Seat): string => `${Math.min(a, b)}-${Math.max(a, b)}`;

/** Duels need two writers and somebody to vote. */
const tooFew = (s: PDState): boolean => liveContestants(s).length < 2 || s.gone.filter((g) => !g).length < 3;

function setClock(s: PDState, limitMs: number, now: number, graceMs = 0): Clock {
  return { n: s.clock.n + 1, limitMs, endsAt: now + limitMs + graceMs };
}

function pool(s: PDState): number[] {
  const total = s.settings.adult ? PROMPTS.length : FAMILY_COUNT;
  return Array.from({ length: total }, (_, i) => i);
}

function takePrompts(s: PDState, rng: ReturnType<typeof makeRng>, k: number): number[] {
  const p = pool(s);
  let got = pickDistinct(rng, p, k, s.used);
  if (got.length < k) got = got.concat(pickDistinct(rng, p, k - got.length, got));
  return got;
}

export function init(players: PlayerInfo[], settings: PDSettings, seed: number, now: number, _mode: PlayMode = 'online'): PDState {
  const n = players.length;
  const base: PDState = {
    n,
    c: Math.min(n, MAX_CONTESTANTS),
    settings: parseSettings(settings),
    rng: seed >>> 0,
    round: 1,
    phase: 'write',
    clock: { n: 0, limitMs: 0, endsAt: null },
    duels: [],
    cur: -1,
    votes: Array<number>(n).fill(-1),
    fprompt: 0,
    fans: Array<string | null>(n).fill(null),
    forder: [],
    fpicks: Array<number[] | null>(n).fill(null),
    res: null,
    fres: null,
    scores: zeros(n),
    delta: zeros(n),
    gone: Array<boolean>(n).fill(false),
    used: [],
    pairs: [],
    minNext: 0,
    best: null,
    ended: null,
  };
  return startRound(base, 1, now);
}

/** Round 1 / 2: ring pairing over a shuffled contestant order. */
function startRound(s: PDState, round: 1 | 2, now: number): PDState {
  const live = liveContestants(s);
  if (tooFew(s)) return endMatch(s, true);
  const rng = makeRng(s.rng);
  const k = live.length;
  let best: Seat[] = live;
  let bestRepeats = Infinity;
  for (let tries = 0; tries < 400 && bestRepeats > 0; tries++) {
    const o = shuffle(live, rng);
    let rep = 0;
    for (let i = 0; i < k; i++) if (s.pairs.includes(pairKey(o[i]!, o[(i + 1) % k]!))) rep++;
    if (rep < bestRepeats) {
      bestRepeats = rep;
      best = o;
    }
  }
  const prompts = takePrompts(s, rng, k);
  const raw: Duel[] = best.map((a, i) => {
    const b = best[(i + 1) % k]!;
    const swap = rng.int(2) === 1;
    return { prompt: prompts[i]!, a: swap ? b : a, b: swap ? a : b, ans: [null, null] };
  });
  const duels = shuffle(raw, rng);
  return {
    ...s,
    rng: rng.state(),
    round,
    phase: 'write',
    duels,
    cur: -1,
    votes: Array<number>(s.n).fill(-1),
    res: null,
    delta: zeros(s.n),
    used: [...s.used, ...prompts],
    pairs: [...s.pairs, ...duels.map((d) => pairKey(d.a, d.b))],
    clock: setClock(s, s.settings.writeSec * 1000, now, WRITE_GRACE_MS),
  };
}

function startFinal(s: PDState, now: number): PDState {
  if (tooFew(s)) return endMatch(s, true);
  const rng = makeRng(s.rng);
  const [p] = takePrompts(s, rng, 1);
  return {
    ...s,
    rng: rng.state(),
    round: 3,
    phase: 'write',
    fprompt: p!,
    fans: Array<string | null>(s.n).fill(null),
    forder: [],
    fpicks: Array<number[] | null>(s.n).fill(null),
    res: null,
    delta: zeros(s.n),
    used: [...s.used, p!],
    clock: setClock(s, s.settings.writeSec * 1000, now, WRITE_GRACE_MS),
  };
}

function endMatch(s: PDState, few = false): PDState {
  const all = seatsOf(s.c);
  const here = all.filter((i) => !s.gone[i]);
  const field = here.length ? here : all;
  const top = Math.max(...field.map((i) => s.scores[i]!));
  const winners = top > 0 ? field.filter((i) => s.scores[i] === top) : [];
  return { ...s, phase: 'over', clock: { ...s.clock, limitMs: 0, endsAt: null }, delta: zeros(s.n), ended: { winners, left: s.gone.slice(), few, best: s.best } };
}

/** Keeps the best line so far. Few votes prove less than many, so one vote out of one does not beat six out of seven. */
function better(cur: Best | null, next: Best): Best | null {
  if (next.votes === 0) return cur;
  const worth = (b: Best) => (b.votes + 1) / (b.of + 2);
  return !cur || worth(next) > worth(cur) || (worth(next) === worth(cur) && next.votes > cur.votes) ? next : cur;
}

function writingFinished(s: PDState): boolean {
  if (s.round === 3) return liveContestants(s).every((i) => s.fans[i] !== null);
  return s.duels.every((d) => (s.gone[d.a] || d.ans[0] !== null) && (s.gone[d.b] || d.ans[1] !== null));
}

/** Writing is over: start the first duel / the final vote. Duels nobody wrote for are dropped. */
function closeWriting(s: PDState, now: number): PDState {
  if (s.round === 3) return startFinalVote(s, now);
  return nextDuel({ ...s, duels: s.duels.filter((d) => d.ans[0] !== null || d.ans[1] !== null), cur: -1 }, now);
}

function nextDuel(s: PDState, now: number): PDState {
  const cur = s.cur + 1;
  const d = s.duels[cur];
  if (!d) return { ...s, phase: 'board', res: null, delta: zeros(s.n), clock: setClock(s, BOARD_MS, now), minNext: now + BOARD_MIN_MS };
  const t: PDState = { ...s, cur, phase: 'vote', votes: Array<number>(s.n).fill(-1), res: null, delta: zeros(s.n) };
  if (d.ans[0] === null || d.ans[1] === null || voters(t).length === 0) return revealDuel(t, now);
  return { ...t, clock: setClock(s, s.settings.voteSec * 1000 + VOTE_INTRO_MS, now, VOTE_GRACE_MS) };
}

const audienceWeight = (people: number): number => (people > AUDIENCE_MAX ? AUDIENCE_MAX / people : 1);

function revealDuel(s: PDState, now: number): PDState {
  const d = s.duels[s.cur]!;
  const m = mult(s.round);
  const pot = DUEL_POT * m;
  const cv: [number, number] = [0, 0];
  const av: [number, number] = [0, 0];
  const vs: [Seat[], Seat[]] = [[], []];
  for (let i = 0; i < s.n; i++) {
    const v = s.votes[i]!;
    if (v < 0) continue;
    (i < s.c ? cv : av)[v]!++;
    vs[v as 0 | 1].push(i);
  }
  const solo = d.ans[0] === null || d.ans[1] === null;
  const total = cv[0] + cv[1] + av[0] + av[1];
  const house = !solo && total < HOUSE_BELOW;
  let pts: [number, number];
  let pct: [number, number];
  let sweep = false;
  if (solo) {
    pct = d.ans[0] !== null ? [100, 0] : [0, 100];
    pts = [roundTo10((pot * SOLO_SHARE * pct[0]) / 100), roundTo10((pot * SOLO_SHARE * pct[1]) / 100)];
  } else {
    const w = audienceWeight(av[0] + av[1]);
    const a = cv[0] + av[0] * w + (house ? 1 : 0);
    const b = cv[1] + av[1] * w + (house ? 1 : 0);
    const left = roundTo10((pot * a) / (a + b));
    pts = [left, pot - left];
    const p = Math.round((100 * a) / (a + b));
    pct = [p, 100 - p];
    sweep = total >= 2 && (cv[0] + av[0] === total || cv[1] + av[1] === total);
    if (sweep) pts[cv[0] + av[0] === total ? 0 : 1] += SWEEP_BONUS * m;
  }
  const scores = s.scores.slice();
  const delta = zeros(s.n);
  let best = s.best;
  [d.a, d.b].forEach((seat, side) => {
    scores[seat]! += pts[side]!;
    delta[seat]! += pts[side]!;
    const text = d.ans[side];
    if (!solo && text) best = better(best, { prompt: d.prompt, text, author: seat, votes: cv[side]! + av[side]!, of: Math.max(1, total) });
  });
  const play = solo ? SOLO_PLAY_MS : PLAY_MS + (sweep ? SWEEP_EXTRA_MS : 0);
  return {
    ...s,
    phase: 'reveal',
    scores,
    delta,
    best,
    res: { authors: [d.a, d.b], pts, pct, house, cv, av, sweep, solo, voters: vs },
    clock: setClock(s, play + READ_MS, now),
    minNext: now + play,
  };
}

function startFinalVote(s: PDState, now: number): PDState {
  // Somebody who answered and then left still counts.
  const all = seatsOf(s.c).filter((i) => s.fans[i] !== null);
  if (all.length === 0) return endMatch(s);
  const rng = makeRng(s.rng);
  const forder = shuffle(all, rng);
  const t: PDState = { ...s, rng: rng.state(), phase: 'vote', forder, fpicks: Array<number[] | null>(s.n).fill(null), delta: zeros(s.n) };
  if (forder.length === 1 || voters(t).length === 0) return revealFinal(t, now);
  return { ...t, clock: setClock(s, s.settings.voteSec * 2000, now, VOTE_GRACE_MS) };
}

function revealFinal(s: PDState, now: number): PDState {
  const k = s.forder.length;
  const cv = zeros(k);
  const av = zeros(k);
  let people = 0;
  let crowd = 0;
  for (let i = 0; i < s.n; i++) {
    const picks = s.fpicks[i];
    if (!picks) continue;
    people++;
    if (i >= s.c) crowd++;
    for (const p of picks) (i < s.c ? cv : av)[p]!++;
  }
  const w = audienceWeight(crowd);
  const pts = cv.map((v, i) => (people === 0 ? FINAL_VOTE_PTS : roundTo10((v + av[i]! * w) * FINAL_VOTE_PTS)));
  const scores = s.scores.slice();
  const delta = zeros(s.n);
  let best = s.best;
  s.forder.forEach((seat, i) => {
    scores[seat]! += pts[i]!;
    delta[seat] = pts[i]!;
    if (people > 0) best = better(best, { prompt: s.fprompt, text: s.fans[seat]!, author: seat, votes: cv[i]! + av[i]!, of: people });
  });
  const play = finalPlayMs(k);
  return { ...s, phase: 'reveal', scores, delta, best, fres: { author: s.forder.slice(), cv, av, pts }, clock: setClock(s, play + FINAL_READ_MS, now), minNext: now + play };
}

/** On from a reveal or a scoreboard. */
function goOn(s: PDState, now: number): PDState {
  if (s.round === 3) return endMatch(s);
  if (tooFew(s)) return endMatch(s, true);
  if (s.phase === 'reveal') return nextDuel(s, now);
  return s.round === 1 ? startRound(s, 2, now) : startFinal(s, now);
}

function votingFinished(s: PDState): boolean {
  const el = voters(s);
  return s.round < 3 ? el.every((i) => s.votes[i]! >= 0) : el.every((i) => s.fpicks[i] !== null);
}

export function apply(s: PDState, seat: Seat, a: PDAction, now: number): PDState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || s.phase === 'over') return null;
  switch (a.t) {
    case 'answer': {
      if (s.phase !== 'write' || s.round === 3 || seat >= s.c) return null;
      const at = s.duels.findIndex((x) => x.prompt === a.p);
      const d = s.duels[at];
      if (!d) return null;
      const side = seat === d.a ? 0 : seat === d.b ? 1 : -1;
      const text = cleanText(a.text, ANSWER_MAX);
      if (side < 0 || d.ans[side] !== null || text === null) return null;
      const ans = d.ans.slice();
      ans[side] = text;
      const duels = s.duels.slice();
      duels[at] = { ...d, ans };
      const t = { ...s, duels };
      return writingFinished(t) ? closeWriting(t, now) : t;
    }
    case 'fanswer': {
      const text = cleanText(a.text, ANSWER_MAX);
      if (s.phase !== 'write' || s.round !== 3 || seat >= s.c || s.fans[seat] !== null || text === null) return null;
      const fans = s.fans.slice();
      fans[seat] = text;
      const t = { ...s, fans };
      return writingFinished(t) ? closeWriting(t, now) : t;
    }
    case 'vote': {
      if (s.phase !== 'vote' || s.round === 3 || s.votes[seat]! >= 0) return null;
      const d = s.duels[s.cur]!;
      if (a.p !== d.prompt || (a.side !== 0 && a.side !== 1) || seat === d.a || seat === d.b) return null;
      const votes = s.votes.slice();
      votes[seat] = a.side;
      const t = { ...s, votes };
      return votingFinished(t) ? revealDuel(t, now) : t;
    }
    case 'fvote': {
      if (s.phase !== 'vote' || s.round !== 3 || s.fpicks[seat] !== null) return null;
      const own = s.forder.indexOf(seat);
      if (a.picks.some((p) => p === own || p >= s.forder.length) || a.picks.length > maxPicks(s.forder.length) || new Set(a.picks).size !== a.picks.length || a.picks.length < 1) return null;
      const fpicks = s.fpicks.slice();
      fpicks[seat] = a.picks.slice();
      const t = { ...s, fpicks };
      return votingFinished(t) ? revealFinal(t, now) : t;
    }
    case 'next':
      return (s.phase === 'reveal' || s.phase === 'board') && now >= s.minNext ? goOn(s, now) : null;
  }
}

export function tick(s: PDState, now: number): PDState | null {
  if (s.phase === 'over' || s.clock.endsAt === null || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'write':
      return closeWriting(s, now);
    case 'vote':
      return s.round === 3 ? revealFinal(s, now) : revealDuel(s, now);
    case 'reveal':
    case 'board':
      return goOn(s, now);
  }
}

/** A player left for good: nothing may wait on them. */
export function leave(s: PDState, seat: Seat, now: number): PDState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: PDState = { ...s, gone };
  if (t.phase === 'over') return t;
  // A vote or reveal under way is played to its end; after that there is nothing left to play for.
  if (tooFew(t) && (t.phase === 'write' || t.phase === 'board')) return endMatch(t, true);
  if (t.phase === 'write') return writingFinished(t) ? closeWriting(t, now) : t;
  if (t.phase === 'vote') {
    // An author who left cannot be outvoted: the duel still runs on its answers.
    return votingFinished(t) ? (t.round === 3 ? revealFinal(t, now) : revealDuel(t, now)) : t;
  }
  return t;
}

export function summary(p: PDPub): ViewSummary {
  const live = seatsOf(p.n).filter((i) => !p.gone[i]);
  let toAct: Seat[] = live;
  let status = p.round === 3 ? 'Final' : `Round ${p.round}`;
  const duel = p.round < 3 ? ` · duel ${p.duel + 1} of ${p.duels}` : '';
  switch (p.phase) {
    case 'write':
      toAct = live.filter((i) => i < p.c && !p.done[i]);
      status += ' · writing';
      break;
    case 'vote':
      // Everybody is listed in a duel: the two authors must not stand out.
      if (p.round === 3) toAct = live.filter((i) => !p.done[i]);
      status += `${duel} · vote`;
      break;
    case 'reveal':
      status += `${duel} · the votes`;
      break;
    case 'board':
      status += ' · scores';
      break;
    case 'over':
      toAct = [];
      status = 'Game over';
      break;
  }
  // The strip must not give the result away before the reveal has played: it catches up afterwards.
  const scores = p.scores.map((v, i) => (i >= p.c ? '' : p.phase === 'reveal' ? v - p.delta[i]! : v));
  return { toAct, status, scores, quiet: p.phase !== 'write', endMs: p.ended?.few ? 1500 : 3000, outcome: p.ended ? outcome(p, p.ended) : null };
}

function outcome(p: PDPub, e: Ended): Outcome {
  const top = e.winners.length ? p.scores[e.winners[0]!]! : 0;
  const score = top > 0 ? `${top.toLocaleString('en-US')} points` : 'Nobody scored tonight.';
  return { winners: e.winners, text: e.few ? `The show ended early: too few players left.${top > 0 ? ` Best score: ${score}.` : ''}` : top > 0 ? `${e.winners.length > 1 ? 'They all have' : 'Top of the bill with'} ${score}.` : score };
}

export const engine: GameEngine<PDState, PDAction, PDPub, PDPriv, PDSettings> = {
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
