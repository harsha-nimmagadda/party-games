import { describe, expect, it } from 'vitest';
import game from '../src/games/act-it-out';
import { CARDS, CAT_NAMES, pool, wordCount } from '../src/games/act-it-out/cards';
import { apply, DEFAULT_SETTINGS, init, leave, parseAction, parseSettings, parseView, privateView, publicView, READY_MS, RECAP_MS, summary, tick, type AAction, type ASettings, type AState } from '../src/games/act-it-out/engine';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const T0 = 1_000_000;
const ffa: ASettings = { ...DEFAULT_SETTINGS };
const teams: ASettings = { ...DEFAULT_SETTINGS, mode: 'teams', teams: 2, turns: 1 };

function must(s: AState, seat: number, a: AAction, now = T0): AState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const word = (s: AState) => CARDS[s.card]!.w;

describe('content', () => {
  it('has plenty of original cards and an adult list of about 60', () => {
    expect(CARDS.length).toBeGreaterThan(800);
    expect(CARDS.filter((c) => c.adult).length).toBeGreaterThanOrEqual(55);
    expect(new Set(CARDS.map((c) => c.w.toLowerCase())).size).toBe(CARDS.length);
    expect(pool('mixed', false).some((i) => CARDS[i]!.adult)).toBe(false);
    expect(pool('mixed', true).some((i) => CARDS[i]!.adult)).toBe(true);
    expect(pool('easy', false).length).toBeGreaterThan(200);
    expect(wordCount('hot air balloon')).toBe(3);
    for (const c of CARDS) expect(c.c).toBeLessThan(CAT_NAMES.length);
  });
});

describe('act it out rules: free-for-all', () => {
  it('actor gets the prompt privately; others only see a hint', () => {
    const s = init(players(5), ffa, 7, T0);
    expect(s.phase).toBe('ready');
    const priv = privateView(s, s.actor)!;
    expect(priv.w).toBe(word(s));
    for (let i = 0; i < 5; i++) if (i !== s.actor) expect(privateView(s, i)).toBeNull();
    const pub = publicView(s);
    expect(JSON.stringify(pub)).not.toContain(word(s));
    expect(pub.card!.words).toBe(wordCount(word(s)));
    expect(summary(pub).passTo).toBe(s.actor);
  });

  it('only the actor starts; guess scores guesser and actor; turn moves on', () => {
    let s = init(players(4), ffa, 3, T0);
    const other = (s.actor + 1) % 4;
    expect(apply(s, other, { t: 'start' }, T0)).toBeNull();
    expect(apply(s, s.actor, { t: 'got', by: other }, T0)).toBeNull(); // not playing yet
    s = must(s, s.actor, { t: 'start' });
    expect(s.phase).toBe('play');
    expect(apply(s, other, { t: 'got', by: s.actor }, T0)).toBeNull();
    expect(apply(s, s.actor, { t: 'got', by: s.actor }, T0)).toBeNull(); // cannot guess own
    expect(apply(s, s.actor, { t: 'got', by: null }, T0)).toBeNull();
    expect(apply(s, s.actor, { t: 'got', by: 9 }, T0)).toBeNull();
    const w = word(s);
    const actor = s.actor;
    const t = must(s, actor, { t: 'got', by: other });
    expect(t.phase).toBe('recap');
    expect(t.scores[other]).toBe(1);
    expect(t.scores[actor]).toBe(1);
    expect(publicView(t).cards).toEqual([{ w, c: CARDS[s.card]!.c, r: 0, by: other }]);
    expect(privateView(t, actor)).toBeNull();
    const u = must(t, 3, { t: 'next' });
    expect(u.phase).toBe('ready');
    expect(u.turn).toBe(1);
    expect(u.actor).not.toBe(actor);
  });

  it('skips are limited and swap the card; time out reveals the word with no points', () => {
    let s = must(init(players(3), { ...ffa, skips: 1 }, 5, T0), 0 + init(players(3), ffa, 5, T0).actor, { t: 'start' });
    const a = s.actor;
    const first = word(s);
    s = must(s, a, { t: 'skip' });
    expect(word(s)).not.toBe(first);
    expect(publicView(s).skipsLeft).toBe(0);
    expect(apply(s, a, { t: 'skip' }, T0)).toBeNull();
    const second = word(s);
    expect(tick(s, T0 + 1000)).toBeNull();
    const t = tick(s, T0 + 60_000)!;
    expect(t.phase).toBe('recap');
    expect(t.scores.every((x) => x === 0)).toBe(true);
    expect(publicView(t).cards.map((c) => [c.w, c.r])).toEqual([[first, 1], [second, 2]]);
    const none = init(players(3), { ...ffa, skips: 0 }, 5, T0);
    expect(apply(must(none, none.actor, { t: 'start' }), none.actor, { t: 'skip' }, T0)).toBeNull();
  });

  it('the clock starts by itself if the actor dithers (online), but never in pass & play', () => {
    const s = init(players(4), ffa, 9, T0);
    expect(tick(s, T0 + READY_MS - 1)).toBeNull();
    expect(tick(s, T0 + READY_MS)!.phase).toBe('play');
    const p = init(players(4), ffa, 9, T0, 'pass');
    expect(tick(p, T0 + 10 * READY_MS)).toBeNull();
    expect(publicView(p).timer).toBeNull();
    const r = must(must(p, p.actor, { t: 'start' }), p.actor, { t: 'stop' });
    expect(r.phase).toBe('recap');
    expect(tick(r, T0 + 10 * RECAP_MS)).toBeNull();
  });

  it('every player acts `turns` times, then the top scorers win', () => {
    let s = init(players(3), { ...ffa, turns: 2 }, 11, T0);
    const actors: number[] = [];
    while (s.phase !== 'over') {
      actors.push(s.actor);
      s = must(s, s.actor, { t: 'start' });
      s = must(s, s.actor, { t: 'got', by: (s.actor + 1) % 3 });
      s = must(s, 0, { t: 'next' });
    }
    expect(actors.length).toBe(6);
    expect([0, 1, 2].every((p) => actors.filter((a) => a === p).length === 2)).toBe(true);
    const sum = summary(publicView(s));
    expect(sum.outcome!.winners).toEqual([0, 1, 2]);
    expect(sum.toAct).toEqual([]);
  });

  it('target score ends the match after the turn', () => {
    let s = init(players(3), { ...ffa, turns: 3, target: 5 }, 12, T0);
    let guard = 0;
    while (s.phase !== 'over' && guard++ < 50) {
      s = must(s, s.actor, { t: 'start' });
      s = must(s, s.actor, { t: 'got', by: (s.actor + 1) % 3 });
      if (s.phase === 'recap' && Math.max(...s.scores) >= 5) expect(s.final).toBe(true);
      s = must(s, 0, { t: 'next' });
    }
    expect(s.phase).toBe('over');
    expect(s.turn + 1).toBeLessThan(9);
    expect(Math.max(...s.scores)).toBeGreaterThanOrEqual(5);
  });

  it('leave(): the actor leaving ends the turn; too few players ends the match', () => {
    const s = init(players(4), ffa, 4, T0);
    const t = leave(s, s.actor, T0)!;
    expect(t.phase).toBe('recap');
    expect(publicView(t).gone[s.actor]).toBe(true);
    const u = must(t, (s.actor + 1) % 4, { t: 'next' });
    expect(u.actor).not.toBe(s.actor);
    expect(apply(u, s.actor, { t: 'start' }, T0)).toBeNull();
    let v = leave(init(players(3), ffa, 4, T0), 0, T0)!;
    v = leave(v, 1, T0)!;
    expect(v.phase).toBe('over');
    expect(leave(v, 2, T0)).toBeNull();
  });
});

describe('act it out rules: teams', () => {
  it('splits into teams, scores speed cards for the team, alternates teams', () => {
    let s = init(players(6), teams, 21, T0);
    expect(s.teamsOn).toBe(true);
    expect(s.teamOf.filter((t) => t === 0).length).toBe(3);
    expect(s.total).toBe(4);
    s = must(s, s.actor, { t: 'start' });
    const team = s.team;
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      seen.add(word(s));
      s = must(s, s.actor, { t: 'got', by: null });
    }
    s = must(s, s.actor, { t: 'skip' });
    expect(s.teamScores[team]).toBe(4);
    expect(s.teamScores[1 - team]).toBe(0);
    expect(seen.size).toBe(4);
    const r = tick(s, T0 + 60_000)!;
    expect(r.phase).toBe('recap');
    expect(publicView(r).cards.length).toBe(6);
    const u = must(r, 0, { t: 'next' });
    expect(u.team).toBe(1 - team);
    const sum = summary(publicView(r));
    expect(sum.teams).toEqual(r.teamOf);
    expect(sum.scores!.every((v, seat) => v === r.teamScores[r.teamOf[seat]!])).toBe(true);
  });

  it('falls back to free-for-all under 4 players; caps teams by size', () => {
    expect(init(players(3), teams, 1, T0).teamsOn).toBe(false);
    expect(init(players(5), { ...teams, teams: 4 }, 1, T0).teamCount).toBe(2);
    expect(init(players(8), { ...teams, teams: 4 }, 1, T0).teamCount).toBe(4);
  });

  it('winner team and target ending', () => {
    let s = init(players(4), { ...teams, target: 5 }, 22, T0);
    s = must(s, s.actor, { t: 'start' });
    for (let i = 0; i < 5; i++) s = must(s, s.actor, { t: 'got', by: null });
    expect(s.phase).toBe('recap');
    expect(s.final).toBe(true);
    const o = must(s, 0, { t: 'next' });
    expect(o.phase).toBe('over');
    const out = summary(publicView(o)).outcome!;
    expect(out.winners.sort()).toEqual(o.teamOf.map((t, i) => (t === s.team ? i : -1)).filter((i) => i >= 0));
  });
});

describe('act it out views', () => {
  it('redaction: only the actor ever holds the prompt; it is revealed after each card', () => {
    let s = init(players(6), teams, 31, T0);
    s = must(s, s.actor, { t: 'start' });
    const w = word(s);
    for (let seat = 0; seat < 6; seat++) {
      const json = JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) });
      if (seat === s.actor) expect(json).toContain(JSON.stringify(w));
      else expect(json).not.toContain(JSON.stringify(w));
    }
    s = must(s, s.actor, { t: 'got', by: null });
    expect(JSON.stringify(publicView(s))).toContain(JSON.stringify(w)); // revealed once played
    expect(JSON.stringify(publicView(s))).not.toContain(JSON.stringify(word(s)));
  });

  it('hint off hides category and word count', () => {
    const s = init(players(4), { ...ffa, hint: false }, 5, T0);
    expect(publicView(s).card).toEqual({ cat: -1, words: 0 });
  });

  it('parseView round-trips and rejects malformed views', () => {
    let s = init(players(6), teams, 41, T0);
    s = must(s, s.actor, { t: 'start' });
    s = must(s, s.actor, { t: 'got', by: null });
    for (const st of [init(players(5), ffa, 2, T0), s, tick(s, T0 + 60_000)!]) {
      for (let seat = 0; seat < st.n; seat++) {
        const v = JSON.parse(JSON.stringify({ pub: publicView(st), priv: privateView(st, seat) }));
        expect(parseView(v)).toEqual(v);
      }
    }
    const good = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, s.actor) }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.pub.scores = [1]));
    bad((v) => (v.pub.teamOf = [0, 1]));
    bad((v) => (v.pub.teamOf[0] = 7));
    bad((v) => (v.pub.actor = 99));
    bad((v) => (v.pub.card = { cat: 99, words: 1 }));
    bad((v) => (v.pub.cards = [{ w: 'x', c: 0, r: 5, by: -1 }]));
    bad((v) => (v.pub.cards = Array(61).fill({ w: 'x', c: 0, r: 0, by: -1 })));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 5 }));
    bad((v) => (v.priv = { w: '', c: 0 }));
    bad((v) => (v.priv = { w: 'x', c: 99 }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction rejects junk', () => {
    expect(parseAction({ t: 'start' })).toEqual({ t: 'start' });
    expect(parseAction({ t: 'got', by: 2 })).toEqual({ t: 'got', by: 2 });
    expect(parseAction({ t: 'got' })).toEqual({ t: 'got', by: null });
    for (const x of [null, 3, 'start', {}, { t: 'nope' }, { t: 'got', by: -1 }, { t: 'got', by: 1.5 }, { t: 'got', by: 'a' }]) expect(parseAction(x)).toBeNull();
  });

  it('settings parse clamps; flags', () => {
    expect(parseSettings({ mode: 'x', seconds: 5, skips: 'a', adult: 'yes' })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ mode: 'teams', seconds: 120, adult: true }).adult).toBe(true);
    expect(game.minPlayers).toBe(3);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBeUndefined();
    expect(game.passAndPlay).toBe(true);
    expect(game.engine.bot).toBeUndefined();
  });

  it('size budgets at 16 players (public <= 24 KB, private <= 4 KB)', () => {
    let s = init(players(16), { ...teams, teams: 4, skips: 99 }, 51, T0);
    s = must(s, s.actor, { t: 'start' });
    for (let i = 0; i < 80; i++) s = must(s, s.actor, { t: i % 3 === 0 ? 'skip' : 'got', by: null } as AAction);
    expect(publicView(s).cards.length).toBeLessThanOrEqual(60);
    expect(jsonSize(publicView(s))).toBeLessThanOrEqual(24 * 1024);
    expect(jsonSize(privateView(s, s.actor))).toBeLessThanOrEqual(300);
  });

  it('adult cards only appear when enabled', () => {
    const seen = new Set<boolean>();
    for (let seed = 0; seed < 60; seed++) {
      const s = init(players(3), { ...ffa, adult: false }, seed, T0);
      seen.add(CARDS[s.card]!.adult);
    }
    expect([...seen]).toEqual([false]);
    let any = false;
    let s = init(players(3), { ...ffa, adult: true, level: 'any', skips: 99 }, 5, T0);
    s = must(s, s.actor, { t: 'start' });
    for (let i = 0; i < 400 && !any; i++) {
      any = CARDS[s.card]!.adult;
      s = must(s, s.actor, { t: 'skip' });
    }
    expect(any).toBe(true);
  });
});

describe('act it out full matches (MatchRunner, manual mode)', () => {
  const cases: [number, ASettings][] = [
    [3, { ...ffa, turns: 2 }],
    [8, { ...teams, teams: 2, turns: 1 }],
    [16, { ...teams, teams: 4, turns: 1, seconds: 60 }],
    [16, { ...ffa, turns: 1 }],
  ];
  for (const [n, set] of cases) {
    it(`${n} players, ${set.mode}`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), set, { manual: true, now: () => clock, seed: n * 3 });
      const st = () => r.state as AState;
      let guard = 0;
      while (!r.over && guard++ < 2000) {
        const s = st();
        for (const seat of [0, s.actor, n - 1]) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        switch (s.phase) {
          case 'ready':
            expect(r.submit(s.actor, { t: 'start' })).toBe(true);
            break;
          case 'play':
            if (s.teamsOn) {
              expect(r.submit(s.actor, { t: 'got', by: null })).toBe(true);
              expect(r.submit(s.actor, { t: 'skip' })).toBe(true);
              clock += 61_000;
              r.tick();
            } else if (s.turn % 3 === 2) {
              clock += 61_000;
              r.tick();
            } else expect(r.submit(s.actor, { t: 'got', by: (s.actor + 1) % n })).toBe(true);
            break;
          case 'recap':
            expect(r.submit(1 % n, { t: 'next' })).toBe(true);
            break;
          default:
            break;
        }
      }
      expect(r.over).toBe(true);
      expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
