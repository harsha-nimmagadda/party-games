import { describe, expect, it } from 'vitest';
import game from '../src/games/clue-grid';
import { botMove, dig, navigate } from '../src/games/clue-grid/bot';
import { apply, AUTO_TIMER_S, clueProblem, CREWS, diggers, HOLD_MS, init, leave, MAX_LOG, MAX_PAST_LOG, members, parseAction, parseView, privateView, publicView, RESULT_MS, SAND, summary, tick, TRAP, type CGAction, type CGSettings, type CGState, type Team } from '../src/games/clue-grid/engine';
import { ADULT_IDS, ENTRIES, FAMILY_IDS } from '../src/games/clue-grid/words';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bots: number[] = [], level: BotLevel = 'normal'): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => (bots.includes(i) ? { seat: i, name: `Bot${i}`, kind: 'bot', botLevel: level } : { seat: i, name: `P${i}`, kind: 'human' }));
const ST: CGSettings = { rounds: 3, timer: 0, giver: 'rotate', teams: 'alternate', adult: false };
const T0 = 1_000_000;

function must(s: CGState, seat: number, a: CGAction, now = T0): CGState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}

/** A clue no map word can clash with. */
const SAFE = 'xyzzy';
const tilesOf = (s: CGState, k: number) => s.key.map((v, i) => (v === k && !s.rev[i] ? i : -1)).filter((i) => i >= 0);
const navigator = (s: CGState) => s.givers[s.turn];
const digger = (s: CGState) => diggers(s, s.turn)[0]!;
/** Give a clue and return the guessing state. */
const clued = (s: CGState, num: number | null = 2) => must(s, navigator(s), { t: 'clue', word: SAFE, num });

describe('clue grid content', () => {
  it('has ~400 original family words with tags, plus a small adult set', () => {
    expect(FAMILY_IDS.length).toBeGreaterThanOrEqual(400);
    expect(ADULT_IDS.length).toBeGreaterThanOrEqual(20);
    const words = ENTRIES.map((e) => e.word);
    expect(new Set(words).size).toBe(words.length);
    for (const e of ENTRIES) {
      expect(e.word).toMatch(/^[A-Z]{3,12}$/);
      expect(e.tags.length, e.word).toBeGreaterThanOrEqual(3);
      expect(e.tags.every((t) => /^[a-z]+$/.test(t))).toBe(true);
    }
  });

  it('family boards never contain adult words; 18+ boards mix a few in', () => {
    for (let seed = 1; seed < 20; seed++) {
      expect(init(players(4), ST, seed, T0).words.every((id) => !ENTRIES[id]!.adult)).toBe(true);
      const a = init(players(4), { ...ST, adult: true }, seed, T0);
      expect(a.words.filter((id) => ENTRIES[id]!.adult).length).toBe(5);
    }
  });
});

describe('clue grid rules', () => {
  it('deals 25 distinct words and a 9 / 8 / 7 / 1 key; balanced crews; navigators per crew', () => {
    for (const n of [4, 5, 9, 16, 60]) {
      const s = init(players(n), { ...ST, teams: 'shuffle' }, n, T0);
      expect(new Set(s.words).size).toBe(25);
      const count = (k: number) => s.key.filter((v) => v === k).length;
      expect(count(s.starter)).toBe(9);
      expect(count(1 - s.starter)).toBe(8);
      expect(count(SAND)).toBe(7);
      expect(count(TRAP)).toBe(1);
      expect(s.turn).toBe(s.starter);
      const sizes = [0, 1].map((t) => s.team.filter((x) => x === t).length);
      expect(Math.abs(sizes[0]! - sizes[1]!)).toBeLessThanOrEqual(1);
      expect(s.team[s.givers[0]]).toBe(0);
      expect(s.team[s.givers[1]]).toBe(1);
    }
  });

  it('validates clues: one word, not on the map, not containing / inside a map word', () => {
    const board = ['STARFISH', 'DOG', 'APPLE'];
    expect(clueProblem('ocean', board)).toBeNull();
    expect(clueProblem('dog', board)).not.toBeNull();
    expect(clueProblem('Dogs', board)).not.toBeNull(); // plural
    expect(clueProblem('star', board)).not.toBeNull(); // inside STARFISH
    expect(clueProblem('applepie', board)).not.toBeNull(); // contains APPLE
    expect(clueProblem('two words', board)).toBe('One word only');
    expect(clueProblem('', board)).not.toBeNull();
    expect(clueProblem("rock'n'roll", board)).toBeNull();
    const s = init(players(4), ST, 3, T0);
    const w = ENTRIES[s.words[0]!]!.word;
    expect(apply(s, navigator(s), { t: 'clue', word: w.toLowerCase(), num: 1 }, T0)).toBeNull();
    expect(apply(s, navigator(s), { t: 'clue', word: w + 's', num: 1 }, T0)).toBeNull();
  });

  it('only the navigator on turn gives the clue; only its crew digs', () => {
    const s = init(players(6), ST, 4, T0);
    const other = s.givers[s.turn === 0 ? 1 : 0];
    expect(apply(s, other, { t: 'clue', word: SAFE, num: 1 }, T0)).toBeNull();
    expect(apply(s, digger(s), { t: 'clue', word: SAFE, num: 1 }, T0)).toBeNull();
    expect(apply(s, digger(s), { t: 'reveal', card: 0 }, T0)).toBeNull(); // no clue yet
    const g = clued(s);
    expect(g.phase).toBe('guess');
    expect(apply(g, navigator(g), { t: 'reveal', card: 0 }, T0)).toBeNull(); // navigators never dig
    const enemy = g.team.findIndex((t, i) => t !== g.turn && i !== g.givers[1 - g.turn]);
    expect(apply(g, enemy, { t: 'reveal', card: 0 }, T0)).toBeNull();
    expect(apply(g, enemy, { t: 'point', card: 0 }, T0)).toBeNull();
    expect(apply(g, digger(g), { t: 'pass' }, T0)).toBeNull(); // must dig once first
  });

  it('own tiles keep the turn going up to number + 1 digs; sand / enemy tiles end it', () => {
    let s = clued(init(players(4), ST, 5, T0), 1);
    const own = tilesOf(s, s.turn);
    const team = s.turn;
    s = must(s, digger(s), { t: 'reveal', card: own[0]! });
    expect(s.phase).toBe('guess');
    expect(publicView(s).digs).toBe(1);
    expect(s.clue!.got).toBe(1);
    s = must(s, digger(s), { t: 'reveal', card: own[1]! });
    expect(s.phase).toBe('clue'); // 1 + 1 digs used
    expect(s.turn).toBe(1 - team);
    expect(s.log[s.log.length - 1]!.got).toBe(2);
    // Sand ends the turn at once.
    let t = clued(s, 3);
    t = must(t, digger(t), { t: 'reveal', card: tilesOf(t, SAND)[0]! });
    expect(t.phase).toBe('clue');
    expect(t.turn).toBe(team);
    // Enemy tile: ends the turn and counts for them.
    let u = clued(t, 3);
    const before = publicView(u).left[1 - u.turn]!;
    u = must(u, digger(u), { t: 'reveal', card: tilesOf(u, 1 - u.turn)[0]! });
    expect(publicView(u).left[1 - team === 0 ? 1 : 0]).toBe(before - 1);
    expect(u.turn).toBe(1 - team);
  });

  it('0 or unlimited means no dig limit; ending the turn needs one dig', () => {
    for (const num of [0, null]) {
      let s = clued(init(players(4), ST, 6, T0), num);
      expect(publicView(s).digs).toBeNull();
      for (const c of tilesOf(s, s.turn).slice(0, 5)) s = must(s, digger(s), { t: 'reveal', card: c });
      expect(s.phase).toBe('guess');
      s = must(s, digger(s), { t: 'pass' });
      expect(s.phase).toBe('clue');
    }
  });

  it('pointing: diggers only, unrevealed tiles, -1 clears; pointers reset each turn', () => {
    let s = clued(init(players(6), ST, 7, T0));
    const d = digger(s);
    s = must(s, d, { t: 'point', card: 3 });
    expect(publicView(s).point[d]).toBe(3);
    expect(apply(s, d, { t: 'point', card: 3 }, T0)).toBeNull(); // no change
    s = must(s, d, { t: 'point', card: -1 });
    s = must(s, d, { t: 'point', card: 4 });
    const sand = tilesOf(s, SAND)[0]!;
    s = must(s, d, { t: 'reveal', card: sand });
    expect(s.point.every((p) => p === -1)).toBe(true);
    s = clued(s);
    expect(apply(s, digger(s), { t: 'point', card: sand }, T0)).toBeNull(); // already revealed
  });

  it('the whirlpool loses the round; digging all your treasure wins it', () => {
    let s = clued(init(players(4), ST, 8, T0));
    const team = s.turn;
    s = must(s, digger(s), { t: 'reveal', card: tilesOf(s, TRAP)[0]! });
    expect(s.phase).toBe('result');
    expect(s.result).toMatchObject({ winner: 1 - team, how: 'trap' });
    expect(s.wins[1 - team]).toBe(1);
    // All treasure.
    let t = clued(init(players(4), ST, 9, T0), null);
    const win = t.turn;
    for (const c of tilesOf(t, win)) t = must(t, digger(t), { t: 'reveal', card: c });
    expect(t.result).toMatchObject({ winner: win, how: 'found' });
    // The other crew uncovering your last tile also wins it for you.
    let u = init(players(4), ST, 10, T0);
    const victim = (1 - u.turn) as Team;
    u = { ...u, rev: u.key.map((k, i) => k === victim && i !== tilesOf(u, victim)[0]) };
    u = clued(u);
    u = must(u, digger(u), { t: 'reveal', card: tilesOf(u, victim)[0]! });
    expect(u.result).toMatchObject({ winner: victim, how: 'found' });
  });

  it('best of 3: the match ends once a crew has 2 wins; starting crew alternates; navigators rotate', () => {
    let s = init(players(6), ST, 11, T0);
    const starters: number[] = [];
    const givers: number[][] = [];
    while (s.phase !== 'over') {
      starters.push(s.starter);
      givers.push([...s.givers]);
      // Crew 0 always wins: crew 1 hits the trap or crew 0 digs everything.
      if (s.turn === 1) s = must(clued(s), digger(clued(s)), { t: 'reveal', card: tilesOf(s, TRAP)[0]! });
      else {
        s = clued(s, null);
        for (const c of tilesOf(s, 0)) s = must(s, digger(s), { t: 'reveal', card: c });
      }
      expect(s.phase).toBe('result');
      s = s.wins[0] < 2 ? must(s, 0, { t: 'next' }) : tick(s, T0 + RESULT_MS)!;
    }
    expect(s.wins).toEqual([2, 0]);
    expect(starters[1]).toBe(1 - starters[0]!);
    expect(givers[0]).not.toEqual(givers[1]);
    const sum = summary(publicView(s));
    expect(sum.outcome!.winners).toEqual([0, 2, 4]);
    expect(sum.scores).toEqual([2, 0, 2, 0, 2, 0]);
    // Fixed navigators stay the same.
    const f = init(players(6), { ...ST, giver: 'fixed' }, 11, T0);
    const f2 = must(must(clued(f), digger(clued(f)), { t: 'reveal', card: tilesOf(f, TRAP)[0]! }), 0, { t: 'next' });
    expect(f2.givers).toEqual(f.givers);
  });

  it('turn timer: running out ends the clue or guess phase; off = no timeout', () => {
    const s = init(players(4), { ...ST, timer: 60 }, 12, T0);
    expect(publicView(s).timer).toEqual({ n: s.clock.n, limitMs: 60_000 });
    expect(tick(s, T0 + 59_000)).toBeNull();
    const t = tick(s, T0 + 60_000)!;
    expect(t.turn).toBe(1 - s.turn);
    expect(t.timeout).toBe(true);
    const g = clued(t);
    expect(tick(g, T0 + 120_000)!.phase).toBe('clue');
    expect(tick(init(players(4), ST, 12, T0), T0 + 10 ** 9)).toBeNull();
  });

  it('leave(): the navigator job moves on; an empty crew forfeits and the match ends', () => {
    let s = init(players(6), ST, 13, T0);
    const nav = navigator(s);
    s = leave(s, nav, T0)!;
    expect(navigator(s)).not.toBe(nav);
    expect(s.team[navigator(s)]).toBe(s.turn);
    expect(privateView(s, navigator(s))).not.toBeNull();
    expect(privateView(s, nav)).toBeNull();
    // Everybody in a crew leaves: the other crew wins, whatever the score was.
    let t: CGState = { ...init(players(4), { ...ST, rounds: 5 }, 14, T0), wins: [2, 0] };
    for (const p of members(t, 0)) t = leave(t, p, T0) ?? t;
    expect(t.result).toMatchObject({ winner: 1, how: 'forfeit' });
    t = must(t, members(t, 1)[0]!, { t: 'next' });
    expect(t.phase).toBe('over');
    expect(summary(publicView(t)).outcome!.winners.every((i) => t.team[i] === 1)).toBe(true);
  });

  it('a crew of one gets a digger from the other crew, who never saw the key', () => {
    for (const goes of ['digger', 'navigator'] as const) {
      const s = clued(init(players(6), ST, 21, T0));
      const small = (1 - s.turn) as Team;
      const all = members(s, small);
      const [first, second] = goes === 'digger' ? all.filter((i) => i !== s.givers[small]) : [s.givers[small], all.find((i) => i !== s.givers[small])!];
      const t = leave(leave(s, first!, T0)!, second!, T0)!;
      expect(t.phase).toBe('guess');
      expect(t.moved!.team).toBe(small);
      const mover = t.moved!.seat;
      expect(s.givers).not.toContain(mover);
      expect(members(t, small)).toHaveLength(2);
      expect(members(t, s.turn)).toHaveLength(2);
      expect(privateView(t, mover)).toBeNull();
      expect(diggers(t, small)).toEqual([mover]);
      // Nobody who sees the key can dig, for either crew.
      for (const c of [0, 1] as Team[]) {
        const g: CGState = { ...t, turn: c, phase: 'guess' };
        for (let seat = 0; seat < 6; seat++) if (privateView(g, seat)) expect(apply(g, seat, { t: 'reveal', card: 0 }, T0)).toBeNull();
      }
      expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(t), priv: null })))).not.toBeNull();
    }
  });

  it('a crew of one nobody can join gives up the round and the match ends; its Navigator never digs', () => {
    for (const phase of ['clue', 'guess']) {
      const s0 = init(players(4), ST, 14, T0);
      const s = phase === 'clue' ? s0 : clued(s0);
      const t = leave(s, digger(s), T0)!;
      expect(t.result).toMatchObject({ winner: 1 - s.turn, how: 'forfeit' });
      expect(diggers(t, s.turn)).toEqual([]);
      const o = must(t, members(t, 0)[0]!, { t: 'next' });
      expect(o.phase).toBe('over');
      expect(summary(publicView(o)).outcome!.title).toBe(`${CREWS[1 - s.turn]!.name} wins!`);
    }
    // Somebody leaves while a finished round is on show: there is no next round.
    let r = clued(init(players(4), ST, 14, T0));
    r = must(r, digger(r), { t: 'reveal', card: tilesOf(r, TRAP)[0]! });
    r = leave(r, digger(r), T0)!;
    r = must(r, members(r, 0)[0]!, { t: 'next' });
    expect(r.phase).toBe('over');
    expect(summary(publicView(r)).outcome!.text).toContain('Too few players left');
  });

  it('a digger who becomes Navigator loses the flag', () => {
    let s = clued(init(players(6), ST, 22, T0));
    const [a, b] = diggers(s, s.turn) as [number, number];
    s = must(must(s, a, { t: 'point', card: 1 }), b, { t: 'point', card: 2 });
    const t = leave(s, navigator(s), T0)!;
    expect(t.point[navigator(t)]).toBe(-1);
    expect(apply(t, navigator(t), { t: 'reveal', card: 1 }, T0)).toBeNull();
  });

  it('auto timer: 3 minutes on own phones, none on one device; an absent Navigator only costs the turn', () => {
    const auto: CGSettings = { ...ST, timer: 'auto' };
    expect(game.settings.defaults.timer).toBe('auto');
    for (const mode of ['pass', 'bots'] as const) expect(publicView(init(players(4), auto, 3, T0, mode)).timer).toBeNull();
    for (const mode of ['online', 'big'] as const) {
      const s = init(players(4), auto, 3, T0, mode);
      expect(publicView(s).timer!.limitMs).toBe(AUTO_TIMER_S * 1000);
      expect(tick(s, T0 + AUTO_TIMER_S * 1000)).toMatchObject({ phase: 'clue', turn: 1 - s.turn, timeout: true });
    }
    expect(publicView(init(players(4), ST, 3, T0, 'online')).timer).toBeNull(); // "Off" stays untimed
  });

  it('a dig that ends the turn stays on show: a moment online, until a tap on a shared device', () => {
    const sandDig = (s: CGState) => must(clued(s), digger(clued(s)), { t: 'reveal', card: tilesOf(s, SAND)[0]! });
    const s = sandDig(init(players(4), { ...ST, timer: 60 }, 5, T0));
    expect(s.hold).toBe(1);
    expect(summary(publicView(s))).toMatchObject({ toAct: [], passTo: null });
    expect(publicView(s).timer).toBeNull();
    expect(tick(s, T0 + HOLD_MS - 1)).toBeNull();
    const t = tick(s, T0 + HOLD_MS)!;
    expect(summary(publicView(t)).toAct).toEqual([navigator(t)]);
    expect(t.clock.endsAt).toBe(T0 + HOLD_MS + 60_000);
    const p = sandDig(init(players(4), ST, 5, T0, 'pass'));
    expect(p.hold).toBe(2);
    expect(tick(p, T0 + 10 ** 8)).toBeNull();
    expect(summary(publicView(p)).passTo).toBeNull();
    const q = must(p, 0, { t: 'next' });
    expect(summary(publicView(q)).passTo).toBe(navigator(q));
  });

  it('the log keeps every dig, and all finished rounds are told once the match is over', () => {
    let s = clued(init(players(4), { ...ST, rounds: 1 }, 5, T0), 3);
    const own = tilesOf(s, s.turn)[0]!;
    const sand = tilesOf(s, SAND)[0]!;
    s = must(s, digger(s), { t: 'reveal', card: own });
    s = must(s, digger(s), { t: 'reveal', card: sand });
    expect(s.log[0]).toMatchObject({ got: 1, dug: [own, sand] });
    s = clued(s);
    const trap = tilesOf(s, TRAP)[0]!;
    s = must(s, digger(s), { t: 'reveal', card: trap });
    expect(publicView(s).past).toEqual([]);
    s = must(s, 0, { t: 'next' });
    const [r] = publicView(s).past;
    expect(r!.result.how).toBe('trap');
    expect(r!.log.map((c) => c.dug)).toEqual([[own, sand], [trap]]);
    expect(new Set(r!.dug)).toEqual(new Set([own, sand, trap]));
    expect(r!.key).toEqual(s.key);
  });
});

describe('clue grid views', () => {
  it('redaction: the key reaches only the two navigators until the round ends', () => {
    let s = init(players(8), ST, 15, T0);
    const pub = publicView(s);
    expect(pub.key).toBeNull();
    expect(pub.rev.every((r) => r === -1)).toBe(true);
    expect(JSON.stringify(pub)).not.toContain('"key":[');
    for (let seat = 0; seat < 8; seat++) {
      const priv = privateView(s, seat);
      if (s.givers.includes(seat)) expect(priv).toEqual({ key: s.key });
      else {
        expect(priv).toBeNull();
        expect(JSON.stringify({ pub, priv })).not.toContain('"key":[');
      }
    }
    // Revealed tiles show their kind; the rest stay hidden.
    s = clued(s);
    const c = tilesOf(s, SAND)[0]!;
    s = must(s, digger(s), { t: 'reveal', card: c });
    expect(publicView(s).rev.filter((r) => r >= 0)).toEqual([SAND]);
    // Round over: the key is public, private views are gone.
    s = clued(s);
    s = must(s, digger(s), { t: 'reveal', card: tilesOf(s, TRAP)[0]! });
    expect(publicView(s).key).toEqual(s.key);
    for (let seat = 0; seat < 8; seat++) expect(privateView(s, seat)).toBeNull();
  });

  it('parseView accepts real views and rejects malformed ones', () => {
    let s = clued(init(players(6), ST, 16, T0));
    s = must(s, digger(s), { t: 'point', card: 2 });
    for (let seat = 0; seat < 6; seat++) {
      const v = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) }));
      expect(parseView(v)).toEqual(v);
    }
    const good = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, s.givers[0]) }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.words = v.pub.words.slice(1)));
    bad((v) => (v.pub.rev[0] = 4));
    bad((v) => (v.pub.team[0] = 2));
    bad((v) => (v.pub.point[0] = 25));
    bad((v) => (v.pub.givers = [0, 99]));
    bad((v) => (v.pub.clue.num = 10));
    bad((v) => (v.pub.log = [{ team: 0 }]));
    bad((v) => (v.pub.wins = [1]));
    bad((v) => (v.pub.timer = { n: 1, limitMs: 0 }));
    bad((v) => (v.pub.result = { winner: 2, how: 'found', by: null }));
    bad((v) => (v.priv = { key: [0, 1] }));
    bad((v) => (v.priv = { key: Array(25).fill(5) }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 1, priv: null })).toBeNull();
    // After the match.
    let o = must(s, digger(s), { t: 'reveal', card: tilesOf(s, TRAP)[0]! });
    o = must(o, 0, { t: 'next' });
    expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(o), priv: null })))).not.toBeNull();
  });

  it('parseAction cleans and rejects junk', () => {
    expect(parseAction({ t: 'clue', word: '  Ocean​ ', num: 2 })).toEqual({ t: 'clue', word: 'Ocean', num: 2 });
    expect(parseAction({ t: 'clue', word: 'ocean', num: null })).toEqual({ t: 'clue', word: 'ocean', num: null });
    expect(parseAction({ t: 'point', card: -1 })).toEqual({ t: 'point', card: -1 });
    expect(parseAction({ t: 'pass' })).toEqual({ t: 'pass' });
    for (const x of [null, 3, 'pass', {}, { t: 'nope' }, { t: 'clue', word: 'two words', num: 1 }, { t: 'clue', word: '', num: 1 }, { t: 'clue', word: 'ok', num: 10 }, { t: 'clue', word: 'ok' }, { t: 'clue', word: 5, num: 1 }, { t: 'reveal', card: -1 }, { t: 'reveal', card: 25 }, { t: 'point', card: 1.5 }]) {
      expect(parseAction(x)).toBeNull();
    }
  });

  it('big room (60 players): public view <= 24 KB with a full log and everyone pointing; private <= 300 bytes', () => {
    let s = clued(init(players(60), { ...ST, timer: 120 }, 17, T0));
    const long = 'x'.repeat(24);
    s = { ...s, log: Array.from({ length: MAX_LOG }, () => ({ team: 0 as Team, word: long, num: null, by: 59, got: 9, dug: [1, 2, 3, 4, 5, 6, 7, 8, 9] })), clue: { team: s.turn, word: long, num: 9, by: 59, got: 0, dug: [] }, point: s.point.map(() => 24) };
    s = { ...s, last: { card: 24, by: 59, kind: 3 } };
    expect(jsonSize(publicView(s))).toBeLessThanOrEqual(24 * 1024);
    // The end of a best of 5 with full logs in every round.
    const past = Array.from({ length: 5 }, () => ({ words: Array(25).fill('MARSHMALLOWS'), key: s.key, dug: s.key.map((_, i) => i), log: s.log.slice(-MAX_PAST_LOG), result: { winner: 0 as Team, how: 'trap' as const, by: 59 } }));
    expect(jsonSize(publicView({ ...s, phase: 'over', past }))).toBeLessThanOrEqual(24 * 1024);
    for (let seat = 0; seat < 60; seat++) expect(jsonSize(privateView(s, seat))).toBeLessThanOrEqual(300);
    expect(jsonSize({ t: 'clue', word: long, num: 9 })).toBeLessThan(4096);
  });

  it('game definition flags and settings', () => {
    expect(game.minPlayers).toBe(4);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBe(60);
    expect(game.passAndPlay).toBe(false);
    expect(game.hiddenInfo).toBe(true);
    expect(typeof game.engine.bot).toBe('function');
    expect(game.settings.parse({ rounds: 4, timer: 30, giver: 'x', teams: 1, adult: 'yes' })).toEqual(game.settings.defaults);
    expect(game.settings.parse({ rounds: 5, timer: 90, giver: 'fixed', teams: 'alternate', adult: true })).toEqual({ rounds: 5, timer: 90, giver: 'fixed', teams: 'alternate', adult: true });
  });
});

// ---- bots ---------------------------------------------------------------------------------------

/** Plays one round between two all-bot crews (2 per crew); returns the winner. */
function botRound(levels: [BotLevel, BotLevel], seed: number): { winner: number; how: string } {
  let s = init(players(4, [0, 1, 2, 3]), { ...ST, rounds: 1 }, seed, 0);
  const rng = makeRng(seed * 977 + 1);
  let now = 0;
  for (let guard = 0; guard < 400 && s.phase !== 'result'; guard++) {
    if (s.hold) {
      now += HOLD_MS;
      s = tick(s, now)!;
      continue;
    }
    const sum = summary(publicView(s));
    let moved = false;
    for (const seat of sum.toAct) {
      const a = botMove(s, seat, levels[s.team[seat]!]!, rng);
      if (!a) continue;
      const t = apply(s, seat, a, 0);
      expect(t, `bot action ${JSON.stringify(a)}`).not.toBeNull();
      s = t!;
      moved = true;
      break;
    }
    expect(moved).toBe(true);
  }
  return { winner: s.result!.winner, how: s.result!.how };
}

describe('clue grid bots', () => {
  it('bot diggers never use the key: shuffling the hidden tiles does not change their move', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = clued(init(players(4, [0, 1, 2, 3]), ST, seed, T0), 2);
      const hidden = s.key.map((_, i) => i).filter((i) => !s.rev[i]);
      const perm = makeRng(seed).next() < 2 ? hidden.slice().reverse() : hidden;
      const key2 = s.key.slice();
      hidden.forEach((i, j) => (key2[i] = s.key[perm[j]!]!));
      const s2 = { ...s, key: key2 };
      for (const level of ['easy', 'normal', 'hard'] as BotLevel[]) {
        const a = dig(publicView(s), digger(s), level, makeRng(seed));
        const b = botMove(s2, digger(s), level, makeRng(seed));
        expect(b).toEqual(a);
      }
    }
  });

  it('bot navigators always give legal clues that point at their own tiles (hard: never the whirlpool first)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = init(players(4, [0, 1, 2, 3]), { ...ST, adult: seed % 2 === 0 }, seed, T0);
      for (const level of ['easy', 'normal', 'hard'] as BotLevel[]) {
        const a = navigate(publicView(s), s.key, level, makeRng(seed));
        expect(a.t).toBe('clue');
        if (a.t !== 'clue') continue;
        expect(clueProblem(a.word, publicView(s).words)).toBeNull();
        expect(apply(s, navigator(s), a, T0)).not.toBeNull();
        if (level === 'hard') {
          const g = must(s, navigator(s), a);
          const pick = dig(publicView(g), digger(g), 'hard', makeRng(1));
          expect(pick).toMatchObject({ t: 'reveal' });
          if (pick?.t === 'reveal') expect(g.key[pick.card]).toBe(g.turn);
        }
      }
    }
  });

  it('a bot digger with human crewmates only points (suggests) and never digs or ends the turn', () => {
    // 6 players: seats 0, 2, 4 are crew 0. Make every seat but 0 a bot.
    let s = init(players(6, [1, 2, 3, 4, 5]), ST, 18, T0);
    if (s.turn !== 0) s = tick({ ...s, settings: { ...s.settings, timer: 60 }, clock: { ...s.clock, endsAt: T0 } }, T0)!;
    s = { ...s, givers: [2, s.givers[1]] };
    s = clued(s, 2);
    const bot = diggers(s, 0).find((i) => i !== 0)!;
    const a = botMove(s, bot, 'hard', makeRng(1));
    expect(a?.t).toBe('point');
    const t = must(s, bot, a!);
    expect(botMove(t, bot, 'hard', makeRng(1))).toBeNull();
  });

  // Measured over 1000 rounds each: hard beats normal in 90%, normal beats easy in 97%.
  it('hard beats normal and normal beats easy (same maps, sides swapped)', () => {
    const wins = (a: BotLevel, b: BotLevel, maps: number) => {
      let w = 0;
      for (let i = 1; i <= maps; i++) w += (botRound([a, b], i).winner === 0 ? 1 : 0) + (botRound([b, a], i).winner === 1 ? 1 : 0);
      return w / (2 * maps);
    };
    expect(wins('hard', 'normal', 25)).toBeGreaterThan(0.7);
    expect(wins('normal', 'easy', 25)).toBeGreaterThan(0.8);
  }, 60_000);

  it('hard opens with clues for two or more tiles, and its crew finds exactly those', () => {
    let sum = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let s = init(players(4, [0, 1, 2, 3]), ST, seed, T0);
      const a = navigate(publicView(s), s.key, 'hard', makeRng(seed)) as { num: number } & CGAction;
      sum += a.num;
      s = must(s, navigator(s), a);
      for (let k = 0; k < a.num; k++) s = must(s, digger(s), dig(publicView(s), digger(s), 'hard', makeRng(1))!);
      expect(s.log[0]!.got).toBe(a.num);
    }
    expect(sum / 30).toBeGreaterThan(1.8);
  });
});

// ---- full matches -------------------------------------------------------------------------------

describe('clue grid full matches (MatchRunner, manual mode)', () => {
  for (const n of [4, 8, 16]) {
    it(`${n} humans, best of 3`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { ...ST, timer: 60, teams: 'shuffle' }, { manual: true, now: () => clock, seed: n * 13 });
      const st = () => r.state as CGState;
      let guard = 0;
      while (!r.over && guard++ < 2000) {
        const s = st();
        if (s.hold) {
          clock += HOLD_MS;
          r.tick();
          continue;
        }
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        const sum = r.summary();
        switch (s.phase) {
          case 'clue':
            // Round 2: let the clock run out once.
            if (s.round === 2 && s.log.length === 0 && !s.timeout) {
              clock += 60_000;
              r.tick();
            } else expect(r.submit(sum.toAct[0]!, { t: 'clue', word: SAFE, num: 2 })).toBe(true);
            break;
          case 'guess': {
            const d = sum.toAct[sum.toAct.length - 1]!;
            const own = tilesOf(s, s.turn);
            // Round 1: crews dig their own tiles. Round 2+: crew 1 finds the whirlpool on its first turn.
            const target = s.round >= 2 && s.turn === 1 ? tilesOf(s, TRAP)[0]! : s.made >= 1 && s.round === 1 && s.turn === 0 ? -1 : own[0]!;
            if (target < 0) expect(r.submit(d, { t: 'pass' })).toBe(true);
            else {
              expect(r.submit(d, { t: 'point', card: target })).toBe(true);
              expect(r.submit(d, { t: 'reveal', card: target })).toBe(true);
            }
            break;
          }
          case 'result':
            expect(r.submit(sum.toAct[0]!, { t: 'next' })).toBe(true);
            break;
          case 'over':
            break;
        }
      }
      expect(r.over).toBe(true);
      const out = r.summary().outcome!;
      expect(out.winners.length).toBeGreaterThan(0);
      expect(Math.max(...st().wins)).toBe(2);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      expect((r.view(null).pub as { key: unknown }).key).not.toBeNull();
      r.stop();
    });
  }

  it('vs computer: 1 human + 3 bots plays to the end', async () => {
    let clock = T0;
    const ps = players(4, [1, 2, 3], 'hard');
    const r = new MatchRunner(game, ps, { ...ST, rounds: 1, teams: 'alternate' }, { manual: true, now: () => clock, seed: 99, mode: 'bots' });
    const st = () => r.state as CGState;
    const flush = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    let guard = 0;
    while (!r.over && guard++ < 500) {
      await flush();
      const s = st();
      const sum = r.summary();
      if (s.phase === 'result') r.submit(0, { t: 'next' });
      else if (sum.toAct.includes(0)) {
        if (s.phase === 'clue') r.submit(0, { t: 'clue', word: SAFE, num: 1 });
        else if (s.made >= 1) r.submit(0, { t: 'pass' });
        else r.submit(0, { t: 'reveal', card: tilesOf(s, s.turn)[0]! });
      } else {
        clock += 1000;
        r.tick();
      }
    }
    expect(r.over).toBe(true);
    r.stop();
  });
});
