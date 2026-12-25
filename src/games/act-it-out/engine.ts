/**
 * ACT IT OUT engine: charades on your phones in the same room.
 *
 * One player (the actor) privately sees a prompt and acts it out without talking; everybody else shouts guesses.
 *  - FREE-FOR-ALL: one card per turn. "Got it" stops the action (phase `who`) while the actor taps who guessed it:
 *    guesser +1, actor +1. Nobody gets it before the clock ends -> no points.
 *  - TEAMS (needs 4+ players): the actor's team guesses. Speed charades: as many cards as possible before the
 *    clock ends, "Got it" = +1 for the team, "Skip" swaps the card (limited by the skip rule). Teams alternate.
 *    A team with one player left has nobody to guess: on its turn everyone may.
 *
 * Rounds: in one round every player (free-for-all) or every team acts once. The match ends after the chosen number of
 * turns, or earlier when someone has the target score AND the round is complete AND exactly one player / team leads
 * (a tie at the top plays another round while turns remain). Ties after the last turn share the win. Players who left
 * before the end are not ranked as winners.
 *
 * Absent actors: online the actor has READY_MS to look at the card. Not even a peek -> a team-mate takes over (with a
 * new card), and with nobody left to try the turn is skipped.
 *
 * Secrets: the current prompt lives only in privateView(actor) until the turn (or the card) is finished. The public view
 * carries category + word count (if the hint setting is on) and the finished cards of the current turn.
 * Pure and deterministic: seeded rng in the state, `now` passed in, no DOM.
 */
import { pickDistinct } from '../../content/pick';
import { makeRng, shuffle } from '../rng';
import type { GameEngine, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, isStr, pick } from '../util';
import { list, points, studio } from './studios';
import { CAT_NAMES, CARDS, pool, wordCount, type Level } from './cards';

// ---- settings ---------------------------------------------------------------------------------

export interface ASettings {
  mode: 'ffa' | 'teams';
  teams: 2 | 3 | 4;
  seconds: 60 | 90 | 120;
  /** Skips per turn; 99 = as many as you like. */
  skips: 0 | 1 | 3 | 99;
  /** Turns for every player (in teams: the largest team decides how many turns each team gets). */
  turns: 1 | 2 | 3;
  /** Stop early, at the end of the round, once someone leads with at least this many points (0 = play all turns). */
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

/** Online: the actor has this long to read the card before the clock starts anyway (or the turn is passed on). */
export const READY_MS = 30_000;
/** Online: the recap screen moves on by itself after this long. */
export const RECAP_MS = 20_000;
/** Online: this long to say who guessed it. */
export const WHO_MS = 30_000;
export const MAX_CARDS = 60;

// ---- state ------------------------------------------------------------------------------------

export type Phase = 'ready' | 'play' | 'who' | 'recap' | 'over';
/** Why the last turn ended. '' while it runs. */
export type TurnEnd = '' | 'got' | 'time' | 'stop' | 'away' | 'left';
/** Why the match ended. */
export type Why = '' | 'turns' | 'target' | 'left';
const ENDS: TurnEnd[] = ['', 'got', 'time', 'stop', 'away', 'left'];
const WHYS: Why[] = ['', 'turns', 'target', 'left'];
/** 0 = got it, 1 = skipped, 2 = time ran out / gave up. */
export type CardResult = 0 | 1 | 2;

export interface CardLog {
  w: string;
  c: number;
  r: CardResult;
  /** Who guessed it (free-for-all), else -1. */
  by: number;
}

/** A player's best scene as the actor: their quickest guessed card, else one they gave their all for. */
export interface Scene {
  w: string;
  c: number;
  /** Time from seeing the card to "Got it" (ok) or to the end (not ok). */
  ms: number;
  by: number;
  ok: boolean;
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
  /** Slot in the running order (0..total-1); slots of people who left are skipped. */
  turn: number;
  total: number;
  /** Turns begun so far. */
  played: number;
  /** Turns begun per seat (teams send whoever acted least). */
  acted: number[];
  /** Seats already tried this turn (absent actors). */
  tried: Seat[];
  /** The actor has looked at the card (or started): somebody is there. */
  here: boolean;
  phase: Phase;
  actor: Seat;
  team: number;
  /** When the current card was dealt / the clock started. */
  since: number;
  /** When the acting clock runs out (also while choosing who guessed it). */
  playEnds: number;
  /** How long the guess took, while the actor says who it was. */
  gotMs: number;
  end: TurnEnd;
  why: Why;
  /** Left before the match was decided. */
  early: boolean[];
  best: (Scene | null)[];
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

export type AAction = { t: 'here' } | { t: 'start' } | { t: 'got'; by: number | null } | { t: 'back' } | { t: 'skip' } | { t: 'stop' } | { t: 'next' };

export function parseAction(x: unknown): AAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'here':
    case 'start':
    case 'back':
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
  /** Number of this turn (from 0) and how many there will be, leavers left out. */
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
  /** Left before the match was decided: not among the winners. */
  early: boolean[];
  final: boolean;
  /** The actor has looked at the card. */
  here: boolean;
  /** Who acts next (-1 = nobody). */
  next: Seat;
  /** Turns left in this round after this one. */
  roundLeft: number;
  end: TurnEnd;
  why: Why;
  /** Best scenes for the closing credits; null until the match is over. */
  best: (Scene | null)[] | null;
}

/** The actor's secret: the prompt text and its category. */
export interface APriv {
  w: string;
  c: number;
}

export type AView = PartyView<APub, APriv>;

export function publicView(s: AState): APub {
  const live = s.phase === 'ready' || s.phase === 'play' || s.phase === 'who';
  const rest = slotsAfter(s);
  const next = s.final || s.phase === 'over' || !rest.length ? null : actorFor(s, rest[0]!);
  const cd = s.card >= 0 && live ? CARDS[s.card]! : null;
  return {
    n: s.n,
    mode: s.teamsOn ? 'teams' : 'ffa',
    phase: s.phase,
    turn: Math.max(0, s.played - 1),
    total: Math.max(1, s.played + rest.length),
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
    early: s.early.slice(),
    final: s.final,
    here: s.here,
    next: next ? next.actor : -1,
    roundLeft: rest.filter((t) => sameRound(s, t)).length,
    end: s.end,
    why: s.why,
    best: s.phase === 'over' ? s.best : null,
  };
}

export function privateView(s: AState, seat: Seat): APriv | null {
  if (seat !== s.actor || (s.phase !== 'ready' && s.phase !== 'play' && s.phase !== 'who') || s.card < 0) return null;
  const c = CARDS[s.card]!;
  return { w: c.w, c: c.c };
}

const PHASES: Phase[] = ['ready', 'play', 'who', 'recap', 'over'];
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

function parseBest(x: unknown, n: number): (Scene | null)[] | null {
  if (!Array.isArray(x) || x.length !== n) return null;
  const out: (Scene | null)[] = [];
  for (const e of x) {
    if (e === null) {
      out.push(null);
      continue;
    }
    if (!isObj(e) || !isStr(e.w, 80) || !isInt(e.c, 0, CAT_NAMES.length - 1) || !isInt(e.ms, 0, 3_600_000) || !isInt(e.by, -1, n - 1) || typeof e.ok !== 'boolean') return null;
    out.push({ w: e.w, c: e.c, ms: e.ms, by: e.by, ok: e.ok });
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
  if (!isInt(p.target, 0, 100) || !isInt(p.seconds, 10, 600) || typeof p.final !== 'boolean' || !boolArr(p.gone, n) || !boolArr(p.early, n)) return null;
  if (typeof p.here !== 'boolean' || !isInt(p.next, -1, n - 1) || !isInt(p.roundLeft, 0, 1000) || !ENDS.includes(p.end as TurnEnd) || !WHYS.includes(p.why as Why)) return null;
  const best = p.best === null ? null : parseBest(p.best, n);
  if (p.best !== null && !best) return null;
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
    early: p.early,
    final: p.final,
    here: p.here,
    next: p.next,
    roundLeft: p.roundLeft,
    end: p.end as TurnEnd,
    why: p.why as Why,
    best,
  };
  let priv: APriv | null = null;
  if (x.priv !== null && x.priv !== undefined) {
    const q = x.priv;
    if (!isObj(q) || !isStr(q.w, 80) || q.w.length === 0 || !isInt(q.c, 0, CAT_NAMES.length - 1)) return null;
    priv = { w: q.w, c: q.c };
  }
  return { pub, priv };
}

/** Seats still here per team. */
export const liveMembers = (p: Pick<APub, 'teamOf' | 'gone'>, team: number): Seat[] => p.teamOf.map((t, i) => (t === team && !p.gone[i] ? i : -1)).filter((i) => i >= 0);
/** A team with a single player left has nobody to guess for them: everyone may. */
export const openGuessing = (p: APub): boolean => p.mode === 'teams' && p.team >= 0 && liveMembers(p, p.team).length < 2;

/** Winning teams / seats (several = tie). Nobody wins with 0 points, and people who left early are out. */
export function winners(p: APub): number[] {
  const teams = p.mode === 'teams';
  const inIt = (i: number) => (teams ? p.teamOf.some((t, seat) => t === i && !p.early[seat]) : !p.early[i]);
  const sc = teams ? p.teamScores : p.scores;
  const top = Math.max(0, ...sc.filter((_, i) => inIt(i)));
  return top > 0 ? sc.map((v, i) => (v === top && inIt(i) ? i : -1)).filter((i) => i >= 0) : [];
}

export function summary(p: APub): ViewSummary {
  const teams = p.mode === 'teams';
  const over = p.phase === 'over';
  let outcome: Outcome | null = null;
  if (over) {
    const w = winners(p);
    const top = w.length ? (teams ? p.teamScores : p.scores)[w[0]!]! : 0;
    const why = p.why === 'left' ? 'Too few players left to go on. ' : '';
    const tied = w.length > 1 && teams ? `${list(w.map((t) => studio(t).name))} share the win with ${points(top)}` : w.length > 1 ? `A tie at the top with ${points(top)} each` : `Top score: ${points(top)}`;
    outcome = {
      winners: teams ? p.teamOf.map((t, seat) => (w.includes(t) ? seat : -1)).filter((x) => x >= 0) : w,
      text: `${why}${w.length ? tied : 'Nobody scored'}.`,
    };
  }
  const live = p.gone.map((g, i) => (g ? -1 : i)).filter((i) => i >= 0);
  const acting = p.phase === 'ready' || p.phase === 'play' || p.phase === 'who';
  const what: Record<Phase, string> = { ready: 'get ready', play: 'acting', who: 'who got it?', recap: 'the result', over: '' };
  return {
    toAct: p.phase === 'recap' ? live : acting ? [p.actor] : [],
    scores: teams ? p.teamOf.map((t) => p.teamScores[t] ?? 0) : p.scores,
    teams: teams ? p.teamOf : undefined,
    status: over ? 'The End' : `Scene ${p.turn + 1} of ${p.total} · ${what[p.phase]}`,
    outcome,
    passTo: acting ? p.actor : null,
    quiet: p.phase === 'recap',
    turnText: acting ? 'You are on!' : undefined,
    endMs: 3200,
  };
}

// ---- rules ------------------------------------------------------------------------------------

const zeros = (k: number): number[] => Array<number>(k).fill(0);
const liveSeats = (s: AState): Seat[] => s.order.filter((x) => !s.gone[x]).sort((a, b) => a - b);
const members = (s: AState, team: number): Seat[] => s.order.filter((x) => s.teamOf[x] === team);

/** Who acts in slot `t` (null when that player or team is gone). Teams send whoever has acted least. */
function actorFor(s: AState, t: number): { actor: Seat; team: number } | null {
  if (s.teamsOn) {
    const team = t % s.teamCount;
    const live = members(s, team).filter((x) => !s.gone[x]);
    if (!live.length) return null;
    return { actor: live.reduce((a, b) => (s.acted[b]! < s.acted[a]! ? b : a)), team };
  }
  const actor = s.order[t % s.n]!;
  return s.gone[actor] ? null : { actor, team: -1 };
}

const roundLen = (s: AState): number => (s.teamsOn ? s.teamCount : s.n);
const sameRound = (s: AState, t: number): boolean => Math.floor(t / roundLen(s)) === Math.floor(Math.max(0, s.turn) / roundLen(s));
/** Slots still to come that somebody can play. */
function slotsAfter(s: AState): number[] {
  const out: number[] = [];
  for (let t = s.turn + 1; t < s.total; t++) if (actorFor(s, t)) out.push(t);
  return out;
}

/** Is the match decided once the current turn is done? Only ever after a complete round (equal turns for all). */
function decided(s: AState): Why {
  const rest = slotsAfter(s);
  if (!rest.length) return 'turns';
  if (!s.settings.target || rest.some((t) => sameRound(s, t))) return '';
  const sc = s.teamsOn ? s.teamScores.filter((_, t) => members(s, t).some((x) => !s.early[x])) : s.scores.filter((_, i) => !s.early[i]);
  const top = Math.max(0, ...sc);
  return top >= s.settings.target && sc.filter((v) => v === top).length === 1 ? 'target' : '';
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

function toOver(s: AState, why: Why = s.why || 'turns'): AState {
  return { ...s, phase: 'over', why, card: -1, clock: { ...s.clock, limitMs: 0, endsAt: null } };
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

/** `actor` steps on stage with a fresh card. */
function begin(s: AState, now: number, actor: Seat, team: number): AState {
  const d = drawCard(s);
  const acted = s.acted.slice();
  acted[actor]!++;
  return { ...s, rng: d.rng, used: d.used, card: d.card, actor, team, acted, here: false, tried: [...s.tried, actor], phase: 'ready', clock: newClock(s, now, s.pass ? 0 : READY_MS) };
}

/** Move to the next playable turn (or the end of the match). */
function advance(s: AState, now: number): AState {
  if (!playable(s)) return toOver(s, 'left');
  const t = slotsAfter(s)[0];
  if (s.final || t === undefined) return toOver(s);
  const a = actorFor(s, t)!;
  return begin({ ...s, turn: t, played: s.played + 1, cards: [], skipsUsed: 0, delta: zeros(s.n), teamDelta: zeros(s.teamCount), final: false, end: '', tried: [] }, now, a.actor, a.team);
}

/** The actor never showed up: a team-mate takes the turn over (with a new card), else it is skipped. */
function standIn(s: AState, now: number, end: 'away' | 'left'): AState {
  const mates = s.teamsOn ? members(s, s.team).filter((x) => !s.gone[x] && !s.tried.includes(x)) : [];
  if (mates.length) return begin(s, now, mates.reduce((a, b) => (s.acted[b]! < s.acted[a]! ? b : a)), s.team);
  return endTurn({ ...s, card: -1 }, now, end);
}

export function init(players: PlayerInfo[], settings: ASettings, seed: number, now: number, mode: PlayMode = 'online'): AState {
  const n = players.length;
  const rng = makeRng(seed);
  const order = shuffle(Array.from({ length: n }, (_, i) => i), rng);
  const teamsOn = settings.mode === 'teams' && n >= 4;
  const tc = teamsOn ? Math.min(settings.teams, Math.floor(n / 2)) : 0;
  const teamOf = teamsOn ? zeros(n) : [];
  if (teamsOn) order.forEach((seat, i) => (teamOf[seat] = i % tc));
  const total = teamsOn ? tc * Math.ceil(n / tc) * settings.turns : n * settings.turns;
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
    played: 0,
    acted: zeros(n),
    tried: [],
    here: false,
    since: now,
    playEnds: 0,
    gotMs: 0,
    end: '',
    why: '',
    early: Array<boolean>(n).fill(false),
    best: Array<Scene | null>(n).fill(null),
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

/** Keep the actor's best scene: guessed beats unguessed, then the quickest guess. */
function scene(s: AState, took: number, ok: boolean, by: number): AState['best'] {
  const old = s.best[s.actor] ?? null;
  const ms = Math.min(3_600_000, Math.max(0, Math.round(took)));
  if (s.card < 0 || (old && (!ok || (old.ok && old.ms <= ms)))) return s.best;
  const c = CARDS[s.card]!;
  const best = s.best.slice();
  best[s.actor] = { w: c.w, c: c.c, ms, by, ok };
  return best;
}

/** The turn is over: reveal the card that was still open (if any) and see whether the match is decided. */
function endTurn(s: AState, now: number, end: TurnEnd): AState {
  const open = s.card >= 0;
  const t: AState = { ...s, phase: 'recap', card: -1, end, cards: open ? log(s, 2, -1) : s.cards, best: open ? scene(s, now - s.since, false, -1) : s.best, clock: newClock(s, now, s.pass ? 0 : RECAP_MS) };
  const why = decided(t);
  return { ...t, final: why !== '', why };
}

function startPlay(s: AState, now: number): AState {
  const clock = newClock(s, now, s.settings.seconds * 1000);
  return { ...s, phase: 'play', here: true, since: now, clock, playEnds: clock.endsAt! };
}

export function apply(s: AState, seat: Seat, a: AAction, now: number): AState | null {
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.n || s.gone[seat]) return null;
  if (a.t === 'next') return s.phase === 'recap' ? advance(s, now) : null;
  if (seat !== s.actor) return null;
  switch (a.t) {
    case 'here':
      return s.phase === 'ready' && !s.here ? { ...s, here: true } : null;
    case 'start':
      return s.phase === 'ready' ? startPlay(s, now) : null;
    case 'skip': {
      if (s.phase !== 'play') return null;
      if (s.settings.skips !== 99 && s.skipsUsed >= s.settings.skips) return null;
      const d = drawCard(s);
      return { ...s, cards: log(s, 1, -1), skipsUsed: s.skipsUsed + 1, card: d.card, used: d.used, rng: d.rng, since: now };
    }
    case 'stop':
      return s.phase === 'play' ? endTurn(s, now, 'stop') : null;
    case 'got': {
      if (!s.teamsOn) {
        // First tap: somebody has it, the clock cannot run out any more. Then: who?
        if (a.by === null) return s.phase === 'play' ? { ...s, phase: 'who', gotMs: now - s.since, clock: newClock(s, now, s.pass ? 0 : WHO_MS) } : null;
        const by = a.by;
        if (s.phase !== 'who' || by === s.actor || by >= s.n || s.gone[by]) return null;
        const scores = s.scores.slice();
        const delta = s.delta.slice();
        for (const x of [by, s.actor]) {
          scores[x]!++;
          delta[x]!++;
        }
        return endTurn({ ...s, scores, delta, best: scene(s, s.gotMs, true, by), cards: log(s, 0, by), card: -1 }, now, 'got');
      }
      if (s.phase !== 'play') return null;
      const teamScores = s.teamScores.slice();
      const teamDelta = s.teamDelta.slice();
      teamScores[s.team]!++;
      teamDelta[s.team]!++;
      const scores = s.scores.slice();
      scores[s.actor]!++;
      const t = { ...s, teamScores, teamDelta, scores, cards: log(s, 0, -1), best: scene(s, now - s.since, true, -1), since: now };
      const d = drawCard(t);
      return { ...t, card: d.card, used: d.used, rng: d.rng };
    }
    case 'back': {
      // A slip of the finger. The time spent choosing is not given back, so this is no way to stop the clock.
      if (s.phase !== 'who') return null;
      if (now >= s.playEnds) return endTurn(s, now, 'time');
      return { ...s, phase: 'play', clock: { n: s.clock.n + 1, limitMs: s.playEnds - now, endsAt: s.playEnds } };
    }
  }
}

export function tick(s: AState, now: number): AState | null {
  if (s.clock.endsAt === null || now < s.clock.endsAt) return null;
  switch (s.phase) {
    case 'ready':
      return s.here ? startPlay(s, now) : standIn(s, now, 'away');
    case 'play':
      return endTurn(s, now, 'time');
    case 'who':
      // Guessed, but nobody was named: no points.
      return endTurn({ ...s, best: scene(s, s.gotMs, true, -1), cards: log(s, 0, -1), card: -1 }, now, 'got');
    case 'recap':
      return advance(s, now);
    default:
      return null;
  }
}

export function leave(s: AState, seat: Seat, now: number): AState | null {
  if (seat < 0 || seat >= s.n || s.gone[seat] || s.phase === 'over') return null;
  const gone = s.gone.slice();
  gone[seat] = true;
  // Once the last turn is done the result stands, whoever hangs up during the recap.
  const early = s.final ? s.early : s.early.map((e, i) => e || i === seat);
  const t: AState = { ...s, gone, early };
  if (s.final) return t;
  if (!playable(t)) return toOver(t, 'left');
  if (s.phase === 'recap') {
    const why = decided(t);
    return { ...t, final: why !== '', why };
  }
  if (seat !== s.actor) return t;
  if (s.phase === 'ready') return standIn(t, now, 'left');
  // Mid-scene: the card is revealed and the turn ends, nobody else ever takes over the same card.
  return endTurn(s.phase === 'who' ? { ...t, cards: log(t, 0, -1), card: -1 } : t, now, 'left');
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
