/**
 * PUNCHLINE DUEL engine.
 *
 * Contestants (the first 10 seats) write funny answers to prompts; everyone else in the room is AUDIENCE: they do not
 * write, but they vote. Three rounds:
 *   Round 1 and 2: every prompt goes to exactly TWO contestants and every contestant gets exactly TWO prompts (a ring
 *     over a shuffled contestant order, so the two people on a prompt differ from prompt to prompt; round 2 reshuffles
 *     and avoids repeating a pair when it can). Each duel is shown to everyone, one at a time. Everyone except the two
 *     authors votes for the funnier answer. Authors are revealed only after the vote.
 *   Final: ONE prompt, every contestant answers, then everybody votes for up to 3 favourites (never their own).
 *
 * SCORING (all documented here, tests pin it):
 *   duel pot = multiplier (round 1: 1, round 2: 2) x 1000, rounded to 10s.
 *   contestant votes share the pot. If the audience voted too, their votes form ONE BLOCK worth 10% of the pot split by
 *   the audience's share (the contestants then share the other 90%). If only the audience voted, the block is 100%.
 *   SWEEP! = every vote cast (at least 2) went to one side: that side gets +250 x multiplier.
 *   A duel where only one side answered is a forfeit: the answered side takes the pot (no sweep). Neither answered: skipped.
 *   FINAL: each favourite pick from a contestant is worth 3 x 100 = 300 points; the audience's picks form a block worth
 *   10% of all points handed out by contestants, split by each answer's share of the audience picks.
 * Unanswered prompts show "(no answer)" (null in the state).
 *
 * Anonymity: the public view never maps an answer to its author until that duel's reveal; per-seat "voted" flags are
 * NOT public (the two authors would stand out as the seats that never vote), only counts. Prompts are carried as ids
 * into PROMPTS; a contestant's own prompts are in privateView during writing.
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
export const REVEAL_MS = 8_000;
export const SWEEP_EXTRA_MS = 2_000;
export const FINAL_REVEAL_MS = 30_000;
export const MIN_NEXT_MS = 1_500;
export const DUEL_POT = 1000;
export const SWEEP_BONUS = 250;
export const FINAL_VOTE_PTS = 300;
export const AUDIENCE_SHARE = 0.1;
export const MAX_PICKS = 3;
export const mult = (round: number): number => (round === 1 ? 1 : round === 2 ? 2 : 3);

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'write' | 'vote' | 'reveal' | 'over';

export interface Duel {
  prompt: number;
  a: Seat;
  b: Seat;
  ans: (string | null)[];
}

export interface DuelRes {
  authors: [Seat, Seat];
  pts: [number, number];
  /** Contestant votes per side. */
  cv: [number, number];
  /** Audience votes per side. */
  av: [number, number];
  sweep: boolean;
  forfeit: boolean;
  voters: [Seat[], Seat[]];
}

export interface FinalRes {
  /** Per displayed answer (same index as the answers array). */
  author: Seat[];
  cv: number[];
  av: number[];
  pts: number[];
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
}

// ---- actions ----------------------------------------------------------------------------------

export type PDAction =
  | { t: 'answer'; d: number; text: string }
  | { t: 'fanswer'; text: string }
  | { t: 'vote'; side: 0 | 1 }
  | { t: 'fvote'; picks: number[] }
  | { t: 'next' };

export function parseAction(x: unknown): PDAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'next':
      return { t: 'next' };
    case 'answer': {
      const text = cleanText(x.text, ANSWER_MAX);
      return text !== null && isInt(x.d, 0, 9) ? { t: 'answer', d: x.d, text } : null;
    }
    case 'fanswer': {
      const text = cleanText(x.text, ANSWER_MAX);
      return text !== null ? { t: 'fanswer', text } : null;
    }
    case 'vote':
      return x.side === 0 || x.side === 1 ? { t: 'vote', side: x.side } : null;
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
  /** Write phase: contestants that have written everything. */
  done: boolean[];
  /** Prompt id of the current duel (vote / reveal) or of the final. */
  prompt: number | null;
  /** The two answers (vote / reveal of a duel) or the final answers in display order; null = "(no answer)". */
  answers: (string | null)[] | null;
  /** Votes in so far / people who still can vote (counts only: anonymity). */
  voted: number;
  need: number;
  res: DuelRes | null;
  fres: FinalRes | null;
  scores: number[];
  delta: number[];
  gone: boolean[];
}

/** Private view (tiny, <= 300 bytes in big rooms). */
export type PDPriv =
  | { k: 'w'; w: { d: number; p: number; x: 0 | 1 }[] }
  | { k: 'v'; author: boolean; pick: number }
  | { k: 'f'; own: number; picks: number[] };

export type PDView = PartyView<PDPub, PDPriv>;

const zeros = (n: number): number[] => Array<number>(n).fill(0);
const seatsOf = (n: number): Seat[] => Array.from({ length: n }, (_, i) => i);

function writeDone(s: PDState): boolean[] {
  return seatsOf(s.n).map((i) => {
    if (i >= s.c || s.gone[i]) return false;
    if (s.phase !== 'write') return false;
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
  const elig = voters(s);
  const voted = s.round < 3 ? elig.filter((i) => s.votes[i]! >= 0).length : elig.filter((i) => s.fpicks[i] !== null).length;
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
  const showRes = s.phase === 'reveal' || s.phase === 'over';
  return {
    n: s.n,
    c: s.c,
    round: s.round,
    phase: s.phase,
    duel: s.round < 3 ? Math.max(0, s.cur) : 0,
    duels: s.round < 3 ? s.duels.length : 0,
    timer: s.clock.limitMs > 0 && s.phase !== 'over' ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    done: writeDone(s),
    prompt,
    answers,
    voted,
    need: elig.length,
    res: showRes && s.round < 3 ? s.res : null,
    fres: showRes && s.round === 3 ? s.fres : null,
    scores: s.scores.slice(),
    delta: s.delta.slice(),
    gone: s.gone.slice(),
  };
}

export function privateView(s: PDState, seat: Seat): PDPriv | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || s.phase === 'over') return null;
  if (s.phase === 'write') {
    if (s.round === 3 || seat >= s.c) return null;
    const w: { d: number; p: number; x: 0 | 1 }[] = [];
    s.duels.forEach((d, i) => {
      if (d.a === seat) w.push({ d: i, p: d.prompt, x: d.ans[0] !== null ? 1 : 0 });
      if (d.b === seat) w.push({ d: i, p: d.prompt, x: d.ans[1] !== null ? 1 : 0 });
    });
    return { k: 'w', w };
  }
  if (s.phase === 'vote') {
    if (s.round < 3) {
      const d = s.duels[s.cur]!;
      return { k: 'v', author: seat === d.a || seat === d.b, pick: s.votes[seat] ?? -1 };
    }
    return { k: 'f', own: s.forder.indexOf(seat), picks: s.fpicks[seat] ?? [] };
  }
  return null;
}

const PHASES: Phase[] = ['write', 'vote', 'reveal', 'over'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');
const ansOk = (x: unknown): x is string | null => x === null || (typeof x === 'string' && x.length <= ANSWER_MAX * 4 && x.length > 0);
const pair = (x: unknown, ok: (v: unknown) => boolean): boolean => Array.isArray(x) && x.length === 2 && ok(x[0]) && ok(x[1]);

function parseDuelRes(x: unknown, n: number): DuelRes | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || typeof x.sweep !== 'boolean' || typeof x.forfeit !== 'boolean') return undefined;
  const seat = (v: unknown) => isInt(v, 0, n - 1);
  const cnt = (v: unknown) => isInt(v, 0, 100);
  const pts = (v: unknown) => isInt(v, 0, 20000);
  if (!pair(x.authors, seat) || !pair(x.pts, pts) || !pair(x.cv, cnt) || !pair(x.av, cnt)) return undefined;
  if (!Array.isArray(x.voters) || x.voters.length !== 2 || !x.voters.every((v) => isIntArray(v, null, 0, n - 1) && v.length <= 100)) return undefined;
  return { authors: x.authors as [Seat, Seat], pts: x.pts as [number, number], cv: x.cv as [number, number], av: x.av as [number, number], sweep: x.sweep, forfeit: x.forfeit, voters: x.voters as [Seat[], Seat[]] };
}

function parseFinalRes(x: unknown, n: number): FinalRes | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isIntArray(x.author, null, 0, n - 1) || x.author.length > MAX_CONTESTANTS) return undefined;
  const k = x.author.length;
  if (!isIntArray(x.cv, k, 0, 100) || !isIntArray(x.av, k, 0, 100) || !isIntArray(x.pts, k, 0, 100000)) return undefined;
  return { author: x.author, cv: x.cv, av: x.av, pts: x.pts };
}

export function parseView(x: unknown): PDView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100) || !isInt(p.c, 3, MAX_CONTESTANTS) || p.c > p.n) return null;
  const n = p.n;
  if (!isInt(p.round, 1, 3) || !PHASES.includes(p.phase as Phase) || !isInt(p.duel, 0, 9) || !isInt(p.duels, 0, 10)) return null;
  if (!boolArr(p.done, n) || !boolArr(p.gone, n) || !isIntArray(p.scores, n, -1_000_000, 1_000_000) || !isIntArray(p.delta, n, -100000, 100000)) return null;
  if (!(p.prompt === null || isInt(p.prompt, 0, PROMPTS.length - 1))) return null;
  if (!isInt(p.voted, 0, 100) || !isInt(p.need, 0, 100)) return null;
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
  if (res === undefined || fres === undefined) return null;
  if (fres && answers && fres.author.length !== answers.length) return null;
  const pub: PDPub = { n, c: p.c, round: p.round as 1 | 2 | 3, phase: p.phase as Phase, duel: p.duel, duels: p.duels, timer, done: p.done, prompt: p.prompt as number | null, answers, voted: p.voted, need: p.need, res, fres, scores: p.scores, delta: p.delta, gone: p.gone };
  let priv: PDPriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q)) return null;
    if (q.k === 'w') {
      if (!Array.isArray(q.w) || q.w.length > 4) return null;
      for (const e of q.w) if (!isObj(e) || !isInt(e.d, 0, 9) || !isInt(e.p, 0, PROMPTS.length - 1) || !(e.x === 0 || e.x === 1)) return null;
      priv = { k: 'w', w: q.w as { d: number; p: number; x: 0 | 1 }[] };
    } else if (q.k === 'v') {
      if (typeof q.author !== 'boolean' || !isInt(q.pick, -1, 1)) return null;
      priv = { k: 'v', author: q.author, pick: q.pick };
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

function setClock(s: PDState, limitMs: number, now: number): Clock {
  return { n: s.clock.n + 1, limitMs, endsAt: now + limitMs };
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
  };
  return startRound(base, 1, now);
}

/** Round 1 / 2: ring pairing over a shuffled contestant order. */
function startRound(s: PDState, round: 1 | 2, now: number): PDState {
  const live = liveContestants(s);
  if (live.length < 2) return endMatch(s);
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
    clock: setClock(s, s.settings.writeSec * 1000, now),
  };
}

function startFinal(s: PDState, now: number): PDState {
  if (liveContestants(s).length < 2) return endMatch(s);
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
    clock: setClock(s, s.settings.writeSec * 1000, now),
  };
}

function endMatch(s: PDState): PDState {
  return { ...s, phase: 'over', clock: { ...s.clock, limitMs: 0, endsAt: null } };
}

function writingFinished(s: PDState): boolean {
  if (s.round === 3) return liveContestants(s).every((i) => s.fans[i] !== null);
  return s.duels.every((d) => (s.gone[d.a] || d.ans[0] !== null) && (s.gone[d.b] || d.ans[1] !== null));
}

/** Writing is over: start the first duel / the final vote. */
function closeWriting(s: PDState, now: number): PDState {
  return s.round === 3 ? startFinalVote(s, now) : nextDuel(s, now);
}

function nextDuel(s: PDState, now: number): PDState {
  let cur = s.cur + 1;
  while (cur < s.duels.length) {
    const d = s.duels[cur]!;
    const a = d.ans[0] !== null;
    const b = d.ans[1] !== null;
    const base: PDState = { ...s, cur, votes: Array<number>(s.n).fill(-1), res: null, delta: zeros(s.n) };
    if (a && b) {
      const t: PDState = { ...base, phase: 'vote', clock: setClock(s, s.settings.voteSec * 1000, now) };
      return voters(t).length === 0 ? revealDuel(t, now) : t;
    }
    if (a || b) return revealDuel({ ...base, phase: 'vote' }, now);
    cur++;
  }
  return s.round === 1 ? startRound({ ...s, cur: s.duels.length }, 2, now) : startFinal({ ...s, cur: s.duels.length }, now);
}

function revealDuel(s: PDState, now: number): PDState {
  const d = s.duels[s.cur]!;
  const m = mult(s.round);
  const pot = DUEL_POT * m;
  const cv: [number, number] = [0, 0];
  const av: [number, number] = [0, 0];
  const vs: [Seat[], Seat[]] = [[], []];
  const forfeit = d.ans[0] === null || d.ans[1] === null;
  for (let i = 0; i < s.n; i++) {
    const v = s.votes[i]!;
    if (v < 0) continue;
    (i < s.c ? cv : av)[v]!++;
    vs[v as 0 | 1].push(i);
  }
  const tc = cv[0] + cv[1];
  const ta = av[0] + av[1];
  let pts: [number, number] = [0, 0];
  let sweep = false;
  if (forfeit) {
    pts = d.ans[0] !== null ? [pot, 0] : [0, pot];
  } else {
    const w = tc === 0 ? (ta > 0 ? 1 : 0) : ta > 0 ? AUDIENCE_SHARE : 0;
    for (const side of [0, 1] as const) {
      const cs = tc > 0 ? cv[side] / tc : 0;
      const as = ta > 0 ? av[side] / ta : 0;
      pts[side] = roundTo10(pot * ((1 - w) * cs + w * as));
    }
    const total = tc + ta;
    if (total >= 2 && (cv[0] + av[0] === total || cv[1] + av[1] === total)) {
      sweep = true;
      const side = cv[0] + av[0] === total ? 0 : 1;
      pts[side] += SWEEP_BONUS * m;
    }
  }
  const scores = s.scores.slice();
  const delta = zeros(s.n);
  [d.a, d.b].forEach((seat, side) => {
    scores[seat] = (scores[seat] ?? 0) + pts[side]!;
    delta[seat] = (delta[seat] ?? 0) + pts[side]!;
  });
  const ms = REVEAL_MS + (sweep ? SWEEP_EXTRA_MS : 0);
  return {
    ...s,
    phase: 'reveal',
    scores,
    delta,
    res: { authors: [d.a, d.b], pts, cv, av, sweep, forfeit, voters: vs },
    clock: setClock(s, ms, now),
    minNext: now + MIN_NEXT_MS,
  };
}

function startFinalVote(s: PDState, now: number): PDState {
  // Contestants who answered before leaving still count.
  const all = seatsOf(s.c).filter((i) => s.fans[i] !== null);
  if (all.length === 0) return endMatch(s);
  const rng = makeRng(s.rng);
  const forder = shuffle(all, rng);
  const t: PDState = { ...s, rng: rng.state(), phase: 'vote', forder, fpicks: Array<number[] | null>(s.n).fill(null), delta: zeros(s.n), clock: setClock(s, s.settings.voteSec * 2000, now) };
  return voters(t).length === 0 ? revealFinal(t, now) : t;
}

function revealFinal(s: PDState, now: number): PDState {
  const k = s.forder.length;
  const cv = zeros(k);
  const av = zeros(k);
  for (let i = 0; i < s.n; i++) {
    const picks = s.fpicks[i];
    if (!picks) continue;
    for (const p of picks) (i < s.c ? cv : av)[p]!++;
  }
  const base = cv.map((v) => v * FINAL_VOTE_PTS);
  const pool = base.reduce((a, b) => a + b, 0) * AUDIENCE_SHARE;
  const ta = av.reduce((a, b) => a + b, 0);
  const pts = base.map((b, i) => roundTo10(b + (ta > 0 ? (pool * av[i]!) / ta : 0)));
  const scores = s.scores.slice();
  const delta = zeros(s.n);
  s.forder.forEach((seat, i) => {
    scores[seat] = (scores[seat] ?? 0) + pts[i]!;
    delta[seat] = pts[i]!;
  });
  return { ...s, phase: 'reveal', scores, delta, fres: { author: s.forder.slice(), cv, av, pts }, clock: setClock(s, FINAL_REVEAL_MS, now), minNext: now + MIN_NEXT_MS };
}

function afterReveal(s: PDState, now: number): PDState {
  return s.round === 3 ? endMatch(s) : nextDuel(s, now);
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
      const d = s.duels[a.d];
      if (!d) return null;
      const side = seat === d.a ? 0 : seat === d.b ? 1 : -1;
      const text = cleanText(a.text, ANSWER_MAX);
      if (side < 0 || d.ans[side] !== null || text === null) return null;
      const ans = d.ans.slice();
      ans[side] = text;
      const duels = s.duels.slice();
      duels[a.d] = { ...d, ans };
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
      if (seat === d.a || seat === d.b) return null;
      const votes = s.votes.slice();
      votes[seat] = a.side;
      const t = { ...s, votes };
      return votingFinished(t) ? revealDuel(t, now) : t;
    }
    case 'fvote': {
      if (s.phase !== 'vote' || s.round !== 3 || s.fpicks[seat] !== null) return null;
      const own = s.forder.indexOf(seat);
      if (a.picks.some((p) => p === own || p >= s.forder.length) || a.picks.length > MAX_PICKS || new Set(a.picks).size !== a.picks.length || a.picks.length < 1) return null;
      const fpicks = s.fpicks.slice();
      fpicks[seat] = a.picks.slice();
      const t = { ...s, fpicks };
      return votingFinished(t) ? revealFinal(t, now) : t;
    }
    case 'next':
      return s.phase === 'reveal' && now >= s.minNext ? afterReveal(s, now) : null;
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
      return afterReveal(s, now);
  }
}

/** A player left for good: nothing may wait on them. */
export function leave(s: PDState, seat: Seat, now: number): PDState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat]) return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  const t: PDState = { ...s, gone };
  if (t.phase === 'over') return t;
  if (liveContestants(t).length < 2 && t.phase !== 'reveal') return endMatch(t);
  if (t.phase === 'write') return writingFinished(t) ? closeWriting(t, now) : t;
  if (t.phase === 'vote') {
    // An author who left cannot be outvoted: the duel still runs on its answers.
    return votingFinished(t) ? (t.round === 3 ? revealFinal(t, now) : revealDuel(t, now)) : t;
  }
  return t;
}

export function summary(p: PDPub): ViewSummary {
  const live = seatsOf(p.n).filter((i) => !p.gone[i]);
  let toAct: Seat[] = [];
  const label = p.round === 3 ? 'Final' : `Round ${p.round}`;
  let status = label;
  switch (p.phase) {
    case 'write':
      toAct = live.filter((i) => i < p.c && !p.done[i]);
      status += ' · write your answers';
      break;
    case 'vote':
      // Public-safe: the two authors are not singled out, so everybody is listed.
      toAct = live;
      status += p.round < 3 ? ` · duel ${p.duel + 1} of ${p.duels} · vote!` : ' · vote for your favourites';
      break;
    case 'reveal':
      toAct = live;
      status += ' · reveal';
      break;
    case 'over':
      status = 'Game over';
      break;
  }
  return { toAct, status, scores: p.scores, outcome: p.phase === 'over' ? outcome(p) : null };
}

function outcome(p: PDPub): Outcome {
  const cs = seatsOf(p.c);
  const top = Math.max(...cs.map((i) => p.scores[i]!));
  const winners = cs.filter((i) => p.scores[i] === top);
  return { winners, text: `Top score: ${top} points` };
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
