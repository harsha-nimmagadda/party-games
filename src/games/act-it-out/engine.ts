/**
 * ACT IT OUT engine: charades on your phones in the same room.
 *
 * One player (the actor) privately sees a prompt and acts it out without talking; everybody else shouts guesses.
 *  - FREE-FOR-ALL: one card per turn. When someone shouts the right answer the actor taps who got it: guesser +1,
 *    actor +1. Nobody gets it before the clock ends -> no points. Everybody takes the same number of turns.
 *  - TEAMS (needs 4+ players): the actor's team guesses. Speed charades: as many cards as possible before the
 *    clock ends, "Got it" = +1 for the team, "Skip" swaps the card (limited by the skip rule). Teams alternate.
 * A match ends after the chosen number of turns each, or as soon as someone reaches the target score.
 *
 * Secrets: the current prompt lives only in privateView(actor). The public view carries category + word count (if
 * the hint setting is on) and the cards of the current turn that are already finished (revealed).
 * Pure and deterministic: seeded rng in the state, `now` passed in, no DOM.
 */
import { pickDistinct } from '../../content/pick';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, isStr, pick } from '../util';
import { teamName } from '../../party/colors';
import { CAT_NAMES, CARDS, pool, wordCount, type Level } from './cards';

// ---- settings ---------------------------------------------------------------------------------

export interface ASettings {
  mode: 'ffa' | 'teams';
  teams: 2 | 3 | 4;
  seconds: 60 | 90 | 120;
  /** Skips per turn; 99 = as many as you like. */
  skips: 0 | 1 | 3 | 99;
  /** Turns per player (free-for-all) or per team = turns x 2 (teams). */
  turns: 1 | 2 | 3;
  /** First to this many points ends the match (0 = play all turns). */
  target: 0 | 5 | 10 | 20;
  level: Level;
  /** Show the category and word count to everyone. */
  hint: boolean;
  adult: boolean;
}

export const DEFAULT_SETTINGS: ASettings = { mode: 'ffa', teams: 2, seconds: 60, skips: 3, turns: 1, target: 0, level: 'mixed', hint: true, adult: false };

export function parseSettings(x: unknown): ASettings {
  const o = isObj(x) ? x : {};
  const d = DEFAULT_SETTINGS;
  return {
    mode: pick(o.mode, ['ffa', 'teams'] as const, d.mode),
    teams: pick(o.teams, [2, 3, 4] as const, d.teams),
    seconds: pick(o.seconds, [60, 90, 120] as const, d.seconds),
    skips: pick(o.skips, [0, 1, 3, 99] as const, d.skips),
    turns: pick(o.turns, [1, 2, 3] as const, d.turns),
    target: pick(o.target, [0, 5, 10, 20] as const, d.target),
    level: pick(o.level, ['easy', 'mixed', 'any'] as const, d.level),
    hint: bool(o.hint, d.hint),
    adult: bool(o.adult, d.adult),
  };
}

// ---- timings ----------------------------------------------------------------------------------

/** Online: the actor has this long to read the card before the clock starts anyway. */
export const READY_MS = 30_000;
/** Online: the recap screen moves on by itself after this long. */
export const RECAP_MS = 20_000;
export const MAX_CARDS = 60;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'ready' | 'play' | 'recap' | 'over';
/** 0 = got it, 1 = skipped, 2 = time ran out / gave up. */
export type CardResult = 0 | 1 | 2;

export interface CardLog {
  w: string;
  c: number;
  r: CardResult;
  /** Who guessed it (free-for-all), else -1. */
  by: number;
}

export interface Clock {
  n: number;
  limitMs: number;
  endsAt: number | null;
}

export interface AState {
  n: number;
  pass: boolean;
  settings: ASettings;
  rng: number;
  teamsOn: boolean;
  teamCount: number;
  /** Per seat team index (empty when free-for-all). */
  teamOf: number[];
  /** Shuffled seat order: free-for-all turn order, and the order inside each team. */
  order: Seat[];
  turn: number;
  total: number;
  phase: Phase;
  actor: Seat;
  team: number;
  /** Index into CARDS of the current prompt (secret). -1 when none. */
  card: number;
  cards: CardLog[];
  skipsUsed: number;
  clock: Clock;
  scores: number[];
  teamScores: number[];
  delta: number[];
  teamDelta: number[];
  gone: boolean[];
  used: number[];
  /** Set when this recap is the last one (turns done or target reached). */
  final: boolean;
}

// ---- actions ----------------------------------------------------------------------------------

export type AAction = { t: 'start' } | { t: 'got'; by: number | null } | { t: 'skip' } | { t: 'stop' } | { t: 'next' };

export function parseAction(x: unknown): AAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'start':
    case 'skip':
    case 'stop':
    case 'next':
      return { t: x.t };
    case 'got':
      if (x.by === null || x.by === undefined) return { t: 'got', by: null };
      return isInt(x.by, 0, 99) ? { t: 'got', by: x.by } : null;
    default:
      return null;
  }
}

// ---- views ------------------------------------------------------------------------------------

export interface APub {
  n: number;
  mode: 'ffa' | 'teams';
  phase: Phase;
  turn: number;
  total: number;
  actor: Seat;
  team: number;
  teamOf: number[];
  teamCount: number;
  /** Category (-1 when hints are off) and number of words of the current prompt. null outside ready / play. */
  card: { cat: number; words: number } | null;
  /** Skips left this turn (-1 = unlimited). */
  skipsLeft: number;
  /** Finished cards of the current / last turn (revealed). */
  cards: CardLog[];
  scores: number[];
  teamScores: number[];
  delta: number[];
  teamDelta: number[];
  target: number;
  seconds: number;
  timer: { n: number; limitMs: number } | null;
  gone: boolean[];
  final: boolean;
}

/** The actor's secret: the prompt text and its category. */
export interface APriv {
  w: string;
  c: number;
}

export type AView = PartyView<APub, APriv>;

export function publicView(s: AState): APub {
  const live = s.phase === 'ready' || s.phase === 'play';
  const cd = s.card >= 0 && live ? CARDS[s.card]! : null;
  return {
    n: s.n,
    mode: s.teamsOn ? 'teams' : 'ffa',
    phase: s.phase,
    turn: s.turn,
    total: s.total,
    actor: s.actor,
    team: s.team,
    teamOf: s.teamOf.slice(),
    teamCount: s.teamCount,
    card: cd ? { cat: s.settings.hint ? cd.c : -1, words: s.settings.hint ? wordCount(cd.w) : 0 } : null,
    skipsLeft: s.settings.skips === 99 ? -1 : Math.max(0, s.settings.skips - s.skipsUsed),
    cards: s.cards,
    scores: s.scores.slice(),
    teamScores: s.teamScores.slice(),
    delta: s.delta.slice(),
    teamDelta: s.teamDelta.slice(),
    target: s.settings.target,
    seconds: s.settings.seconds,
    timer: s.clock.endsAt !== null && s.clock.limitMs > 0 ? { n: s.clock.n, limitMs: s.clock.limitMs } : null,
    gone: s.gone.slice(),
    final: s.final,
  };
}

export function privateView(s: AState, seat: Seat): APriv | null {
  if (seat !== s.actor || (s.phase !== 'ready' && s.phase !== 'play') || s.card < 0) return null;
  const c = CARDS[s.card]!;
  return { w: c.w, c: c.c };
}

const PHASES: Phase[] = ['ready', 'play', 'recap', 'over'];
const boolArr = (x: unknown, n: number): x is boolean[] => Array.isArray(x) && x.length === n && x.every((v) => typeof v === 'boolean');

function parseLogs(x: unknown, n: number): CardLog[] | null {
  if (!Array.isArray(x) || x.length > MAX_CARDS) return null;
  const out: CardLog[] = [];
  for (const e of x) {
    if (!isObj(e) || !isStr(e.w, 80) || !isInt(e.c, 0, CAT_NAMES.length - 1) || !isInt(e.r, 0, 2) || !isInt(e.by, -1, n - 1)) return null;
    out.push({ w: e.w, c: e.c, r: e.r as CardResult, by: e.by });
  }
  return out;
}

export function parseView(x: unknown): AView | null {
  if (!isObj(x) || !isObj(x.pub)) return null;
  const p = x.pub;
  if (!isInt(p.n, 3, 100)) return null;
  const n = p.n;
  if ((p.mode !== 'ffa' && p.mode !== 'teams') || !PHASES.includes(p.phase as Phase)) return null;
  if (!isInt(p.turn, 0, 1000) || !isInt(p.total, 1, 1000) || !isInt(p.actor, 0, n - 1) || !isInt(p.teamCount, 0, 4) || !isInt(p.team, -1, 3)) return null;
  const teams = p.mode === 'teams';
  if (teams ? !isIntArray(p.teamOf, n, 0, 3) || p.teamCount < 2 : !Array.isArray(p.teamOf) || p.teamOf.length !== 0 || p.teamCount !== 0) return null;
  if (teams && (p.teamOf as number[]).some((t) => t >= (p.teamCount as number))) return null;
  const tc = p.teamCount;
  let card: APub['card'] = null;
  if (p.card !== null) {
    const c = p.card;
    if (!isObj(c) || !isInt(c.cat, -1, CAT_NAMES.length - 1) || !isInt(c.words, 0, 20)) return null;
    card = { cat: c.cat, words: c.words };
  }
  if (!isInt(p.skipsLeft, -1, 99) || !isIntArray(p.scores, n, -1000, 10000) || !isIntArray(p.delta, n, -1000, 1000)) return null;
  if (!isIntArray(p.teamScores, tc, 0, 10000) || !isIntArray(p.teamDelta, tc, 0, 1000)) return null;
  if (!isInt(p.target, 0, 100) || !isInt(p.seconds, 10, 600) || typeof p.final !== 'boolean' || !boolArr(p.gone, n)) return null;
  const cards = parseLogs(p.cards, n);
  if (!cards) return null;
  let timer: APub['timer'] = null;
  if (p.timer !== null) {
    const t = p.timer;
    if (!isObj(t) || !isInt(t.n, 0, 1e9) || !isInt(t.limitMs, 0, 3_600_000)) return null;
    timer = { n: t.n, limitMs: t.limitMs };
  }
  const pub: APub = {
    n,
    mode: p.mode,
    phase: p.phase as Phase,
    turn: p.turn,
    total: p.total,
    actor: p.actor,
    team: p.team,
    teamOf: p.teamOf as number[],
    teamCount: tc,
    card,
    skipsLeft: p.skipsLeft,
    cards,
    scores: p.scores,
    teamScores: p.teamScores,
    delta: p.delta,
    teamDelta: p.teamDelta,
    target: p.target,
    seconds: p.seconds,
    timer,
    gone: p.gone,
    final: p.final,
  };
  let priv: APriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || !isStr(q.w, 80) || q.w.length === 0 || !isInt(q.c, 0, CAT_NAMES.length - 1)) return null;
    priv = { w: q.w, c: q.c };
  }
  return { pub, priv };
}

export function summary(p: APub): ViewSummary {
  const teams = p.mode === 'teams';
  const over = p.phase === 'over';
  let outcome: Outcome | null = null;
  if (over) {
    if (teams) {
      const top = Math.max(...p.teamScores);
      const best = p.teamScores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
      outcome = {
        winners: top > 0 ? p.teamOf.map((t, seat) => (best.includes(t) ? seat : -1)).filter((x) => x >= 0) : [],
        text: top > 0 ? `${best.map((t) => `${teamName(t)} team`).join(' and ')} ${best.length > 1 ? 'tie' : 'wins'} with ${top}` : 'Nobody scored',
      };
    } else {
      const top = Math.max(...p.scores);
      outcome = { winners: top > 0 ? p.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0) : [], text: top > 0 ? `Top score: ${top}` : 'Nobody scored' };
    }
  }
  const live = p.gone.map((g, i) => (g ? -1 : i)).filter((i) => i >= 0);
  const acting = p.phase === 'ready' || p.phase === 'play';
  return {
    toAct: p.phase === 'recap' ? live : acting ? [p.actor] : [],
    scores: teams ? p.teamOf.map((t) => p.teamScores[t] ?? 0) : p.scores,
    teams: teams ? p.teamOf : undefined,
    status: over ? 'Final scores' : `Turn ${p.turn + 1} of ${p.total} · ${p.phase === 'recap' ? 'recap' : p.phase === 'ready' ? 'get ready' : 'acting'}`,
    outcome,
    passTo: acting ? p.actor : null,
  };
}

// ---- rules ------------------------------------------------------------------------------------

const zeros = (k: number): number[] => Array<number>(k).fill(0);
const liveSeats = (s: AState): Seat[] => s.order.filter((x) => !s.gone[x]).sort((a, b) => a - b);
const members = (s: AState, team: number): Seat[] => s.order.filter((x) => s.teamOf[x] === team);

/** Who acts in turn `t` (null when that player is gone: the turn is skipped). */
function actorFor(s: AState, t: number): { actor: Seat; team: number } | null {
  if (s.teamsOn) {
    const team = t % s.teamCount;
    const live = members(s, team).filter((x) => !s.gone[x]);
    return live.length ? { actor: live[Math.floor(t / s.teamCount) % live.length]!, team } : null;
  }
  const actor = s.order[t % s.n]!;
  return s.gone[actor] ? null : { actor, team: -1 };
}

function playable(s: AState): boolean {
  const live = liveSeats(s);
  if (live.length < 2) return false;
  if (!s.teamsOn) return true;
  return new Set(live.map((x) => s.teamOf[x])).size >= 2;
}

function newClock(s: AState, now: number, limitMs: number): Clock {
  return { n: s.clock.n + 1, limitMs, endsAt: limitMs > 0 ? now + limitMs : null };
}

function toOver(s: AState): AState {
  return { ...s, phase: 'over', card: -1, clock: { ...s.clock, limitMs: 0, endsAt: null } };
}

function drawCard(s: AState): { rng: number; card: number; used: number[] } {
  const rng = makeRng(s.rng);
  const p = pool(s.settings.level, s.settings.adult);
  let used = s.used;
  let got = pickDistinct(rng, p, 1, used);
  if (!got.length) {
    used = [];
    got = pickDistinct(rng, p, 1);
  }
  return { rng: rng.state(), card: got[0]!, used: [...used, got[0]!] };
}

/** Move to the next playable turn (or the end of the match). */
function advance(s: AState, now: number): AState {
  if (!playable(s)) return toOver(s);
  for (let t = s.turn + 1; t < s.total; t++) {
    const a = actorFor(s, t);
    if (!a) continue;
    const d = drawCard(s);
    return {
      ...s,
      rng: d.rng,
      used: d.used,
      card: d.card,
      turn: t,
      actor: a.actor,
      team: a.team,
      phase: 'ready',
      cards: [],
      skipsUsed: 0,
      delta: zeros(s.n),
      teamDelta: zeros(s.teamCount),
      final: false,
      clock: newClock(s, now, s.pass ? 0 : READY_MS),
    };
  }
  return toOver(s);
}

export function init(players: PlayerInfo[], settings: ASettings, seed: number, now: number, mode: PlayMode = 'online'): AState {
  const n = players.length;
  const rng = makeRng(seed);
  const order = shuffle(Array.from({ length: n }, (_, i) => i), rng);
  const teamsOn = settings.mode === 'teams' && n >= 4;
  const tc = teamsOn ? Math.min(settings.teams, Math.floor(n / 2)) : 0;
  const teamOf = teamsOn ? zeros(n) : [];
  if (teamsOn) order.forEach((seat, i) => (teamOf[seat] = i % tc));
  const total = teamsOn ? tc * settings.turns * 2 : n * settings.turns;
  const base: AState = {
    n,
    pass: mode === 'pass',
    settings,
    rng: rng.state(),
    teamsOn,
    teamCount: tc,
    teamOf,
    order,
    turn: -1,
    total,
    phase: 'recap',
    actor: 0,
    team: -1,
    card: -1,
    cards: [],
    skipsUsed: 0,
    clock: { n: 0, limitMs: 0, endsAt: null },
    scores: zeros(n),
    teamScores: zeros(tc),
    delta: zeros(n),
    teamDelta: zeros(tc),
    gone: Array<boolean>(n).fill(false),
    used: [],
    final: false,
  };
  return advance(base, now);
}

function log(s: AState, r: CardResult, by: number): CardLog[] {
  const c = CARDS[s.card]!;
  return [...s.cards, { w: c.w, c: c.c, r, by }].slice(-MAX_CARDS);
}

function endTurn(s: AState, now: number, finished = false): AState {
  const cards = s.card >= 0 && !finished ? log(s, 2, -1) : s.cards;
  const t = s.settings.target;
  const best = Math.max(0, ...(s.teamsOn ? s.teamScores : s.scores));
  const final = (t > 0 && best >= t) || s.turn + 1 >= s.total;
  return { ...s, phase: 'recap', card: -1, cards, final, clock: newClock(s, now, s.pass ? 0 : RECAP_MS) };
}

function startPlay(s: AState, now: number): AState {
  return { ...s, phase: 'play', clock: newClock(s, now, s.settings.seconds * 1000) };
}

export function apply(s: AState, seat: Seat, a: AAction, now: number): AState | null {
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.n || s.gone[seat]) return null;
  switch (a.t) {
    case 'start':
      return s.phase === 'ready' && seat === s.actor ? startPlay(s, now) : null;
    case 'skip': {
      if (s.phase !== 'play' || seat !== s.actor) return null;
      if (s.settings.skips !== 99 && s.skipsUsed >= s.settings.skips) return null;
      const d = drawCard({ ...s, used: s.used });
      return { ...s, cards: log(s, 1, -1), skipsUsed: s.skipsUsed + 1, card: d.card, used: d.used, rng: d.rng };
    }
    case 'stop':
      return s.phase === 'play' && seat === s.actor ? endTurn(s, now) : null;
    case 'got': {
      if (s.phase !== 'play' || seat !== s.actor) return null;
      if (!s.teamsOn) {
        const by = a.by;
        if (by === null || by === s.actor || !Number.isInteger(by) || by < 0 || by >= s.n || s.gone[by]) return null;
        const scores = s.scores.slice();
        const delta = s.delta.slice();
        scores[by]!++;
        scores[s.actor]!++;
        delta[by]!++;
        delta[s.actor]!++;
        return endTurn({ ...s, scores, delta, cards: log(s, 0, by) }, now, true);
      }
      const teamScores = s.teamScores.slice();
      const teamDelta = s.teamDelta.slice();
      teamScores[s.team]!++;
      teamDelta[s.team]!++;
      const scores = s.scores.slice();
      scores[s.actor]!++;
      const t = { ...s, teamScores, teamDelta, scores, cards: log(s, 0, -1) };
      if (s.settings.target > 0 && teamScores[s.team]! >= s.settings.target) return endTurn(t, now, true);
      const d = drawCard(t);
      return { ...t, card: d.card, used: d.used, rng: d.rng };
    }
    case 'next':
      return s.phase === 'recap' ? (s.final ? toOver(s) : advance(s, now)) : null;
  }
}

export function tick(s: AState, now: number): AState | null {
  if (s.clock.endsAt === null || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'ready':
      return startPlay(s, now);
    case 'play':
      return endTurn(s, now);
    case 'recap':
      return s.final ? toOver(s) : advance(s, now);
    default:
      return null;
  }
}

export function leave(s: AState, seat: Seat, now: number): AState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || s.phase === 'over') return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  let t: AState = { ...s, gone };
  if (!playable(t)) return toOver(t);
  if (seat === s.actor && (s.phase === 'ready' || s.phase === 'play')) t = endTurn(t, now);
  return t;
}

export const engine: GameEngine<AState, AAction, APub, APriv, ASettings> = {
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
