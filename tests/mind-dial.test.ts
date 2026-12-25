import { describe, expect, it } from 'vitest';
import game from '../src/games/mind-dial';
import { clueProblem } from '../src/games/mind-dial/clue';
import { apply, bestClue, BET_MS, CLUE_MS, init, leave, parseAction, parseSettings, parseView, pointsFor, privateView, publicView, ranksOf, rating, REVEAL_MS, summary, tick, type MDAction, type MDLog, type MDSettings, type MDState } from '../src/games/mind-dial/engine';
import { ADULT_SPECTRA, FAMILY_SPECTRA, SPECTRA } from '../src/games/mind-dial/spectra';
import type { PlayerInfo, PlayMode } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const base: MDSettings = { mode: 'ffa', turns: 1, guessSec: 60, bets: true, adult: false };
const T0 = 1_000_000;

function must(s: MDState, seat: number, a: MDAction, now = T0): MDState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const guessers = (s: MDState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => i !== s.reader && !s.gone[i] && (!s.teams || s.teamOf[i] === s.teamOf[s.reader]));
/** Reader gives a clue. */
const guessing = (n: number, settings = base, seed = 1, mode: PlayMode = 'online'): MDState => {
  const s = init(players(n), settings, seed, T0, mode);
  return must(s, s.reader, { t: 'clue', text: 'soup' });
};

describe('mind dial content', () => {
  it('has a big spectrum bank, original and distinct', () => {
    expect(FAMILY_SPECTRA.length).toBeGreaterThanOrEqual(120);
    expect(ADULT_SPECTRA.length).toBeGreaterThanOrEqual(25);
    expect(new Set(SPECTRA.map((p) => p.join('|'))).size).toBe(SPECTRA.length);
    for (const [l, r] of SPECTRA) expect(l && r && l !== r).toBeTruthy();
  });
  it('family-safe by default: adult spectra only when enabled', () => {
    for (let seed = 0; seed < 60; seed++) expect(init(players(4), base, seed, T0).spec).toBeLessThan(FAMILY_SPECTRA.length);
    let seen = false;
    for (let seed = 0; seed < 200; seed++) if (init(players(4), { ...base, adult: true }, seed, T0).spec >= FAMILY_SPECTRA.length) seen = true;
    expect(seen).toBe(true);
  });
});

describe('mind dial rules', () => {
  it('points by distance', () => {
    expect([0, 4, 5, 9, 10, 14, 15, 50].map(pointsFor)).toEqual([4, 4, 3, 3, 2, 2, 0, 0]);
  });

  it('free for all: only the reader writes the clue; then everyone else guesses', () => {
    const s = init(players(4), base, 3, T0);
    expect(s.phase).toBe('clue');
    expect(s.target).toBeGreaterThanOrEqual(6);
    expect(s.target).toBeLessThanOrEqual(94);
    const other = (s.reader + 1) % 4;
    expect(apply(s, other, { t: 'clue', text: 'x' }, T0)).toBeNull();
    expect(apply(s, s.reader, { t: 'pos', v: 5 }, T0)).toBeNull();
    const t = must(s, s.reader, { t: 'clue', text: '  hot   soup ' });
    expect(t.clue).toBe('hot soup');
    expect(t.phase).toBe('guess');
    expect(apply(t, s.reader, { t: 'lock', v: 10 }, T0)).toBeNull(); // the reader does not guess
    expect(apply(t, s.reader, { t: 'clue', text: 'again' }, T0)).toBeNull();
  });

  it('scores guessers by distance and the reader the rounded average', () => {
    let s = guessing(4);
    const [a, b, c] = guessers(s) as [number, number, number];
    const tg = s.target;
    const at = (d: number) => Math.max(0, Math.min(100, tg + d));
    s = must(s, a, { t: 'lock', v: tg }); // 4
    s = must(s, b, { t: 'lock', v: at(8) > 100 ? tg - 8 : tg + 8 }); // 3
    expect(s.phase).toBe('guess');
    s = must(s, c, { t: 'lock', v: tg + 50 > 100 ? tg - 50 : tg + 50 }); // 0
    expect(s.phase).toBe('reveal');
    expect(s.result!.pts[a]).toBe(4);
    expect(s.result!.pts[b]).toBe(3);
    expect(s.result!.pts[c]).toBe(0);
    expect(s.scores[s.reader]).toBe(Math.round(7 / 3)); // 2
    expect(s.scores[a]).toBe(4);
    expect(s.result!.target).toBe(tg);
  });

  it('a locked-in needle cannot move; positions are replaceable until locked', () => {
    let s = guessing(3);
    const [a] = guessers(s) as [number];
    s = must(s, a, { t: 'pos', v: 10 });
    s = must(s, a, { t: 'pos', v: 20 });
    expect(s.pos[a]).toBe(20);
    s = must(s, a, { t: 'lock' });
    expect(s.locked[a]).toBe(true);
    expect(apply(s, a, { t: 'pos', v: 30 }, T0)).toBeNull();
    expect(apply(s, a, { t: 'lock', v: 30 }, T0)).toBeNull();
  });

  it('lock without any position is illegal; timeout locks everyone and an untouched dial scores 0', () => {
    let s = guessing(4);
    const [a, b] = guessers(s) as [number, number];
    expect(apply(s, a, { t: 'lock' }, T0)).toBeNull();
    s = must(s, a, { t: 'pos', v: s.target });
    expect(tick(s, T0 + 1000)).toBeNull();
    const t = tick(s, T0 + 60_000)!;
    expect(t.phase).toBe('reveal');
    expect(t.result!.pts[a]).toBe(4);
    expect(t.result!.needles[b]).toBe(-1);
    expect(t.result!.pts[b]).toBe(0);
  });

  it('clue timeout skips the reader; rounds run through the order then the match ends', () => {
    let s = init(players(3), base, 5, T0);
    const first = s.reader;
    s = tick(s, T0 + CLUE_MS)!;
    expect(s.skipped).toBe(first);
    expect(s.reader).not.toBe(first);
    expect(s.idx).toBe(1);
    // finish the rest quickly
    for (let r = 1; r < 3; r++) {
      s = must(s, s.reader, { t: 'clue', text: 'c' });
      s = tick(s, T0 + 10 ** 9)!; // guess timeout
      expect(s.phase).toBe('reveal');
      s = must(s, 0, { t: 'next' });
    }
    expect(s.phase).toBe('over');
    expect(summary(publicView(s)).outcome).not.toBeNull();
  });

  it('turns: 2 makes everybody Reader twice (capped at 24 rounds)', () => {
    const s = init(players(5), { ...base, turns: 2 }, 9, T0);
    const counts = Array(5).fill(0);
    s.order.forEach((r) => counts[r]++);
    expect(counts).toEqual([2, 2, 2, 2, 2]);
    expect(init(players(16), { ...base, turns: 2 }, 9, T0).order.length).toBe(24);
    expect(init(players(100), base, 9, T0, 'big').order.length).toBe(24);
  });

  it('the same spectrum is not reused within a match', () => {
    const s = init(players(16), { ...base, turns: 2 }, 11, T0);
    let t = s;
    const seen = new Set<number>([t.spec]);
    for (let r = 1; r < 24; r++) {
      t = must(t, t.reader, { t: 'clue', text: 'a' });
      t = tick(t, T0 + 10 ** 9)!;
      t = must(t, 0, { t: 'next' });
      expect(seen.has(t.spec)).toBe(false);
      seen.add(t.spec);
    }
  });

  it('leave(): the last missing guesser no longer blocks; a reader who leaves is skipped; <2 players ends', () => {
    let s = guessing(4);
    const [a, b, c] = guessers(s) as [number, number, number];
    s = must(s, a, { t: 'lock', v: 50 });
    s = must(s, b, { t: 'lock', v: 50 });
    s = leave(s, c, T0)!;
    expect(s.phase).toBe('reveal');
    expect(s.result!.delta[c]).toBe(0);
    const t = init(players(4), base, 2, T0);
    const u = leave(t, t.reader, T0)!;
    expect(u.reader).not.toBe(t.reader);
    expect(u.skipped).toBe(t.reader);
    let v = init(players(2), base, 2, T0);
    v = leave(v, 1, T0)!;
    expect(v.phase).toBe('over');
  });
});

describe('mind dial teams', () => {
  const tset: MDSettings = { ...base, mode: 'teams' };
  it('splits into two teams (4+ only, online only) and alternates readers by team', () => {
    const s = init(players(6), tset, 4, T0);
    expect(s.teams).toBe(true);
    expect(s.teamOf.filter((t) => t === 0).length).toBe(3);
    for (let i = 1; i < s.order.length; i++) expect(s.teamOf[s.order[i]!]).not.toBe(s.teamOf[s.order[i - 1]!]);
    expect(init(players(3), tset, 4, T0).teams).toBe(false);
    expect(init(players(6), tset, 4, T0, 'big').teams).toBe(false);
    expect(init(players(6), tset, 4, T0, 'pass').teams).toBe(false);
    expect(init(players(5), tset, 4, T0).order.length % 2).toBe(0);
  });

  it('only the reader\'s team guesses; the team dial is the average; the other team bets', () => {
    let s = guessing(6, tset, 8);
    const g = guessers(s);
    expect(g.length).toBe(2);
    const opp = Array.from({ length: 6 }, (_, i) => i).filter((i) => s.teamOf[i] !== s.teamOf[s.reader]);
    expect(apply(s, opp[0]!, { t: 'pos', v: 5 }, T0)).toBeNull();
    // Make the average miss to the right of the target.
    const tg = s.target;
    const lo = Math.min(100, tg + 20);
    s = must(s, g[0]!, { t: 'lock', v: lo });
    s = must(s, g[1]!, { t: 'lock', v: lo });
    expect(s.phase).toBe('bet');
    expect(s.teamAt).toBe(lo);
    expect(apply(s, g[0]!, { t: 'bet', side: 1 }, T0)).toBeNull(); // own team cannot bet
    expect(apply(s, s.reader, { t: 'bet', side: 1 }, T0)).toBeNull();
    for (const o of opp.slice(0, 2)) s = must(s, o, { t: 'bet', side: 1 }); // target is left of the dial: right
    expect(s.phase).toBe('bet');
    s = must(s, opp[2]!, { t: 'bet', side: 1 });
    expect(s.phase).toBe('reveal');
    expect(s.result!.betWon).toBe(true);
    const tm = s.teamOf[s.reader]!;
    expect(s.teamScores[tm]).toBe(0);
    expect(s.teamScores[1 - tm]).toBe(1);
    expect(s.scores[opp[0]!]).toBe(1);
    expect(s.scores[s.reader]).toBe(0);
  });

  it('bullseye gives the team 4 and bets are void; bet phase times out', () => {
    let s = guessing(4, tset, 12);
    const [g] = guessers(s) as [number];
    s = must(s, g, { t: 'lock', v: s.target });
    expect(s.phase).toBe('bet');
    const t = tick(s, T0 + BET_MS)!;
    expect(t.phase).toBe('reveal');
    const tm = t.teamOf[t.reader]!;
    expect(t.teamScores[tm]).toBe(4);
    expect(t.result!.betWon).toBe(false);
    expect(t.scores[g]).toBe(4);
  });

  it('bets off goes straight to the reveal', () => {
    let s = guessing(4, { ...tset, bets: false }, 12);
    for (const g of guessers(s)) s = must(s, g, { t: 'lock', v: 50 });
    expect(s.phase).toBe('reveal');
  });
});

describe('mind dial pass & play', () => {
  it('reader looks alone (passTo), then ONE shared dial: a single lock settles all guessers', () => {
    let s = init(players(4), base, 6, T0, 'pass');
    expect(summary(publicView(s)).passTo).toBe(s.reader);
    expect(publicView(s).timer).toBeNull();
    expect(tick(s, T0 + 10 ** 9)).toBeNull();
    s = must(s, s.reader, { t: 'clue', text: 'toast' });
    expect(summary(publicView(s)).passTo).toBeNull();
    const g = guessers(s);
    s = must(s, g[0]!, { t: 'lock', v: s.target });
    expect(s.phase).toBe('reveal');
    for (const i of g) expect(s.result!.pts[i]).toBe(4);
    expect(tick(s, T0 + 10 ** 9)).toBeNull();
    expect(summary(publicView(s)).passTo).toBeNull();
  });
});

describe('mind dial views', () => {
  it('redaction: the target and needles never appear in the public view during play', () => {
    let s = guessing(5, base, 21);
    const [a, b] = guessers(s) as [number, number];
    s = must(s, a, { t: 'pos', v: 37 });
    const pub = publicView(s);
    const json = JSON.stringify(pub);
    expect(json).not.toContain('"target"');
    expect(json).not.toContain('"pos"');
    expect(pub.result).toBeNull();
    expect(pub.done).toBe('00000');
    s = must(s, b, { t: 'lock', v: 41 });
    expect(publicView(s).done[b]).toBe('1');
    expect(JSON.stringify(publicView(s))).not.toContain('41');
    // Only the reader sees the target; a guesser sees only their own needle.
    expect(privateView(s, s.reader)).toEqual({ target: s.target });
    expect(privateView(s, a)).toEqual({ pos: 37 });
    expect(privateView(s, (a + 1) % 5 === s.reader ? b : b)).toEqual({ pos: 41 });
    for (let seat = 0; seat < 5; seat++) {
      if (seat === s.reader) continue;
      expect(JSON.stringify(privateView(s, seat))).not.toContain('target');
    }
    // Clue phase: the target is only in the reader's private view.
    const c = init(players(5), base, 21, T0);
    expect(JSON.stringify(publicView(c))).not.toContain('target');
    expect(privateView(c, (c.reader + 1) % 5)).toBeNull();
    // After the round the reveal shows everything.
    for (const i of guessers(s)) if (!s.locked[i]) s = must(s, i, { t: 'lock', v: 50 });
    expect(publicView(s).result!.target).toBe(s.target);
  });

  it('teams bets are hidden until the reveal', () => {
    let s = guessing(6, { ...base, mode: 'teams' }, 8);
    for (const g of guessers(s)) s = must(s, g, { t: 'lock', v: 20 });
    const opp = Array.from({ length: 6 }, (_, i) => i).filter((i) => s.teamOf[i] !== s.teamOf[s.reader]);
    s = must(s, opp[0]!, { t: 'bet', side: 2 });
    const pub = publicView(s);
    expect(pub.phase).toBe('bet');
    expect(pub.done[opp[0]!]).toBe('1');
    expect(JSON.stringify(pub)).not.toContain('bets');
    expect(summary(pub).toAct).not.toContain(opp[0]!);
  });

  it('parseView round-trips real views and rejects malformed ones', () => {
    const s = guessing(6, base, 4);
    const t = must(s, guessers(s)[0]!, { t: 'pos', v: 12 });
    for (let seat = 0; seat < 6; seat++) {
      const v = JSON.parse(JSON.stringify({ pub: publicView(t), priv: privateView(t, seat) }));
      expect(parseView(v)).toEqual(v);
    }
    let r = t;
    for (const i of guessers(t)) r = must(r, i, { t: 'lock', v: 40 });
    const rv = JSON.parse(JSON.stringify({ pub: publicView(r), priv: null }));
    expect(parseView(rv)).toEqual(rv);
    const good = JSON.parse(JSON.stringify({ pub: publicView(t), priv: privateView(t, t.reader) }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.done = '01'));
    bad((v) => (v.pub.done = 'xxxxxx'));
    bad((v) => (v.pub.spec = 9999));
    bad((v) => (v.pub.n = 1));
    bad((v) => (v.pub.scores[0] = 'x'));
    bad((v) => (v.pub.reader = 6));
    bad((v) => (v.priv = { target: 500 }));
    bad((v) => (v.priv = { foo: 1 }));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 5 }));
    bad((v) => (v.pub.teams = true));
    const rbad = (f: (v: any) => void) => {
      const v = structuredClone(rv);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    rbad((v) => (v.pub.result.needles = [1]));
    rbad((v) => (v.pub.result.target = 101));
    rbad((v) => (v.pub.result.pts[0] = 9));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans and rejects junk', () => {
    expect(parseAction({ t: 'clue', text: '  a​   very\nhot  ' })).toEqual({ t: 'clue', text: 'a very hot' });
    expect(parseAction({ t: 'clue', text: 'x'.repeat(100) })).toEqual({ t: 'clue', text: 'x'.repeat(40) });
    expect(parseAction({ t: 'pos', v: 0 })).toEqual({ t: 'pos', v: 0 });
    expect(parseAction({ t: 'lock' })).toEqual({ t: 'lock' });
    expect(parseAction({ t: 'lock', v: 100 })).toEqual({ t: 'lock', v: 100 });
    expect(parseAction({ t: 'bet', side: 2 })).toEqual({ t: 'bet', side: 2 });
    for (const x of [null, 3, 'lock', {}, { t: 'x' }, { t: 'clue', text: '   ' }, { t: 'clue', text: 5 }, { t: 'pos', v: 101 }, { t: 'pos', v: -1 }, { t: 'pos', v: 1.5 }, { t: 'pos', v: '5' }, { t: 'lock', v: NaN }, { t: 'bet', side: 3 }, { t: 'bet' }]) {
      expect(parseAction(x)).toBeNull();
    }
  });

  it('settings parse clamps garbage', () => {
    expect(parseSettings({ mode: 'x', turns: 9, guessSec: 1, bets: 'no', adult: 1 })).toEqual(base);
    expect(game.settings.parse(undefined)).toEqual(game.settings.defaults);
  });

  it('flags', () => {
    expect(game.minPlayers).toBe(2);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBe(100);
    expect(game.passAndPlay).toBe(true);
    expect(game.engine.bot).toBeUndefined();
  });

  it('size budgets at 100 players (big room)', () => {
    let s = guessing(100, base, 3, 'big');
    const check = (st: MDState) => {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 100; seat++) expect(jsonSize(privateView(st, seat))).toBeLessThanOrEqual(300);
    };
    check(s);
    for (const g of guessers(s)) s = must(s, g, { t: 'pos', v: 33 });
    check(s);
    for (const g of guessers(s)) s = must(s, g, { t: 'lock' });
    expect(s.phase).toBe('reveal');
    check(s);
    expect(jsonSize(publicView(s))).toBeLessThan(6000);
    expect(jsonSize(parseAction({ t: 'clue', text: 'x'.repeat(40) }))).toBeLessThan(4096);
  });
});

describe('mind dial full matches (MatchRunner, manual mode)', () => {
  const run = (n: number, mode: PlayMode, settings: Partial<MDSettings>, seed: number) => {
    let clock = T0;
    const r = new MatchRunner(game, players(n), { ...base, ...settings }, { manual: true, now: () => clock, seed, mode });
    const st = () => r.state as MDState;
    let guard = 0;
    while (!r.over && guard++ < 3000) {
      const s = st();
      const sum = game.engine.summary((r.view(null) as any).pub);
      for (const seat of [0, s.reader, n - 1]) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
      switch (s.phase) {
        case 'clue':
          if (s.idx % 5 === 4 && mode !== 'pass') {
            clock += CLUE_MS; // a reader dozes off
            r.tick();
          } else expect(r.submit(sum.toAct[0]!, { t: 'clue', text: `clue ${'abcdefghijklmnopqrstuvwxyz'[s.idx]}` })).toBe(true);
          break;
        case 'guess':
          if (s.idx % 3 === 0 || mode === 'pass') {
            for (const g of sum.toAct) r.submit(g, { t: 'pos', v: (s.target + g * 3) % 101 });
            for (const g of sum.toAct) r.submit(g, { t: 'lock', v: Math.min(100, Math.max(0, s.target + ((g * 7) % 25) - 12)) });
          } else {
            for (const g of sum.toAct.slice(0, -1)) r.submit(g, { t: 'lock', v: 50 });
            clock += 60_000;
            r.tick();
          }
          break;
        case 'bet':
          for (const o of sum.toAct) r.submit(o, { t: 'bet', side: (o % 2) + 1 });
          break;
        case 'reveal':
          if (s.idx % 2 || mode === 'pass') expect(r.submit(0, { t: 'next' })).toBe(true);
          else {
            clock += REVEAL_MS;
            r.tick();
          }
          break;
        case 'over':
          break;
      }
    }
    expect(r.over).toBe(true);
    const out = r.summary().outcome!;
    if (mode !== 'pass') expect(out.winners.length).toBeGreaterThan(0);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(null))))).toEqual(JSON.parse(JSON.stringify(r.view(null))));
    expect(jsonSize(r.view(null))).toBeLessThan(24 * 1024);
    for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
    const fin = st();
    if (mode !== 'pass') expect(fin.scores.some((x) => x > 0)).toBe(true);
    r.stop();
    return fin;
  };

  it('2 players', () => void run(2, 'online', {}, 1));
  it('5 players, 2 turns', () => void run(5, 'online', { turns: 2 }, 2));
  it('8 players teams with bets', () => {
    const f = run(8, 'online', { mode: 'teams' }, 3);
    expect(f.teams).toBe(true);
    expect(f.teamScores[0] + f.teamScores[1]).toBeGreaterThan(0);
  });
  it('7 players teams without bets', () => void run(7, 'online', { mode: 'teams', bets: false, turns: 2 }, 4));
  it('16 players', () => void run(16, 'online', { turns: 2, adult: true }, 5));
  it('100 players in a big room', () => void run(100, 'big', {}, 6));
  it('pass & play with 4 players', () => void run(4, 'pass', {}, 7));
});

describe('mind dial: no numbers in clues', () => {
  it('refuses digits, percentages and spelled-out numbers', () => {
    const bad = ['93', 'about 93', '９３', '½', '⑨', 'R2-D2', '4x4', '50%', '💯', '🔟', 'fifty percent', 'per cent', 'ninety three', 'ninety-three', 'NinetyThree', 'ninety-third', 'ninetieth birthday',
      'fourty', 'sixtyish', 'two', 'World War Two', 'ten out of ten', 'a hundred', 'zero', 'twelve', 'n i n e', 'n-i-n-e', 'XCIII', 'LXV', 'fífty', 'fifty-fifty'];
    for (const c of bad) expect(clueProblem(c), c).not.toBeNull();
  });
  it('refuses number-like words only when nothing else is said', () => {
    for (const c of ['the sixties', 'mid sixties', 'Sixties', 'half', 'about halfway', 'a third', 'one quarter', 'a dozen', 'one', 'in the late eighties']) expect(clueProblem(c), c).not.toBeNull();
    for (const c of ['sixties music', 'disco in the seventies', 'half asleep', 'third wheel', 'seventh heaven', 'a dozen eggs', 'million dollar baby', 'dressed to the nines', 'thousand island dressing']) expect(clueProblem(c), c).toBeNull();
  });
  it('leaves ordinary words alone', () => {
    for (const c of ['someone', 'no one', 'the one ring', 'often', 'tent', 'weight', 'freight train', 'canine', 'phone', 'height', 'attention', 'Tennessee', 'heightened', 'first date', 'second-hand sofa', 'soup', 'won', 'for ever', 'LIVE', 'DVD', 'MIX', 'XXL', 'горячий суп', 'crème brûlée', '🍲', 'a or b'])
      expect(clueProblem(c), c).toBeNull();
  });
  it('the host refuses such a clue and the reader can try again', () => {
    const s = init(players(4), base, 3, T0);
    expect(apply(s, s.reader, { t: 'clue', text: String(s.target) }, T0)).toBeNull();
    expect(apply(s, s.reader, { t: 'clue', text: 'ninety three' }, T0)).toBeNull();
    expect(must(s, s.reader, { t: 'clue', text: 'someone often in a tent' }).phase).toBe('guess');
  });
});

describe('mind dial: drafts, co-op and results', () => {
  it('a draft counts at time-out and is invisible to everybody else', () => {
    const s = guessing(5);
    const [a, b] = guessers(s) as [number, number];
    const t = must(s, a, { t: 'pos', v: s.target });
    expect(publicView(t)).toEqual(publicView(s));
    for (let seat = 0; seat < 5; seat++) if (seat !== a) expect(privateView(t, seat)).toEqual(privateView(s, seat));
    const u = tick(t, T0 + 60_000)!;
    expect(u.result!.pts[a]).toBe(4);
    expect(u.result!.needles[b]).toBe(-1); // never touched: no guess, not a guess in the middle
  });

  it('one phone is co-op: one shared score, a rating, no ranking and no per-player scores', () => {
    let s = init(players(5), base, 6, T0, 'pass');
    const play = (d: number) => {
      s = must(s, s.reader, { t: 'clue', text: 'toast' });
      const v = s.target + d <= 100 ? s.target + d : s.target - d;
      s = must(s, guessers(s)[0]!, { t: 'lock', v });
      expect(s.result!.teamAt).toBe(v);
    };
    play(0);
    expect(publicView(s).coop).toEqual({ score: 4, max: 4 });
    expect(s.scores).toEqual([0, 0, 0, 0, 0]);
    expect(summary(publicView(s)).scores).toBeUndefined();
    for (const d of [6, 12, 0, 40]) {
      s = must(s, 0, { t: 'next' });
      play(d);
    }
    s = must(s, 0, { t: 'next' });
    const pub = publicView(s);
    expect(pub.coop).toEqual({ score: 13, max: 20 });
    const out = summary(pub).outcome!;
    expect(out.noRanking).toBe(true);
    expect(out.title).toBe('Strong signal!');
    expect(out.text).toContain('13 of 20 points');
    expect(pub.log!.map((e) => e.pts / 10)).toEqual([4, 3, 2, 4, 0]);
    expect(rating(0, 20).level).toBe(1);
    expect(rating(20, 20).level).toBe(5);
  });

  it('average miss and best clue, only told once the match is over', () => {
    let s = init(players(2), base, 5, T0);
    s = must(s, s.reader, { t: 'clue', text: 'soup' });
    const g1 = guessers(s)[0]!;
    const off = (d: number) => (s.target + d <= 100 ? s.target + d : s.target - d);
    s = must(s, g1, { t: 'lock', v: off(7) });
    expect(publicView(s).miss).toBeNull();
    expect(publicView(s).log).toBeNull();
    s = must(s, 0, { t: 'next' });
    s = must(s, s.reader, { t: 'clue', text: 'ice' });
    s = tick(s, T0 + 60_000)!; // the other one never touches the needle
    s = must(s, 0, { t: 'next' });
    const pub = publicView(s);
    expect(pub.miss![g1]).toBe(70);
    expect(pub.miss![1 - g1]).toBe(-1);
    expect(bestClue(pub.log!)!.clue).toBe('soup');
    expect(pub.log![1]!.at).toBe(-1);
    const e = (pts: number, miss: number, clue: string): MDLog => ({ reader: 0, spec: 0, clue, target: 50, at: 50, pts, miss });
    expect(bestClue([e(20, 90, 'a'), e(30, 60, 'b'), e(30, 50, 'c'), e(30, 50, 'd')])!.clue).toBe('c');
    expect(bestClue([e(0, 300, 'a')])).toBeNull();
  });

  it('equal scores share a rank', () => {
    expect(ranksOf([5, 9, 5, 9, 1])).toEqual([3, 1, 3, 1, 5]);
  });

  it('nobody scored: nobody wins', () => {
    let s = init(players(3), base, 5, T0);
    for (let i = 0; i < 3; i++) s = tick(s, T0 + CLUE_MS * (i + 1) * 2)!;
    const out = summary(publicView(s)).outcome!;
    expect(out.winners).toEqual([]);
    expect(out.title).toBe('Nothing but static');
  });

  it('own team names, "1 point"', () => {
    const s = { ...init(players(4), { ...base, mode: 'teams' }, 4, T0), phase: 'over' as const, teamScores: [1, 0], log: [] };
    expect(summary(publicView(s)).outcome!.text).toBe('Team AM has 1 point');
    expect(game.teamStyle!.map((t) => t.name)).toEqual(['Team AM', 'Team FM']);
  });
});
