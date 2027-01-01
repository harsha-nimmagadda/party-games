import { describe, expect, it } from 'vitest';
import game from '../src/games/werewolf';
import {
  apply,
  DEFAULT_SETTINGS,
  HEALER,
  HUNTER,
  HUNTER_MS,
  init,
  leave,
  NONE,
  parseAction,
  parseSettings,
  parseView,
  privateView,
  publicView,
  rolesMs,
  SEER,
  SKIP,
  summary,
  tick,
  VILLAGER,
  VOTE_MS,
  WOLF,
  wolfCount,
  type WWAction,
  type WWSettings,
  type WWState,
} from '../src/games/werewolf/engine';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const T0 = 1_000_000;
const S = (p: Partial<WWSettings> = {}): WWSettings => ({ ...DEFAULT_SETTINGS, ...p });

function must(s: WWState, seat: number, a: WWAction, now = T0): WWState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const seatsOf = (s: WWState, r: number) => s.roles.map((x, i) => (x === r ? i : -1)).filter((i) => i >= 0);
const living = (s: WWState) => s.alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0);

/** Everyone has seen their role: night 1. */
function night1(n: number, st: Partial<WWSettings> = {}, seed = 1, mode: 'online' | 'pass' = 'online'): WWState {
  let s = init(players(n), S(st), seed, T0, mode);
  for (let i = 0; i < n; i++) s = must(s, i, { t: 'seen' });
  expect(s.phase).toBe('night');
  expect(s.day).toBe(1);
  return s;
}

/** Play a whole night: wolves pick `victim`, healer protects `protect`, seer checks `check`, everyone else sleeps. */
function playNight(s: WWState, victim: number, protect = SKIP, check = SKIP, now = T0): WWState {
  for (const i of living(s)) {
    if (s.phase !== 'night') break;
    const r = s.roles[i]!;
    const target = r === WOLF ? victim : r === HEALER ? protect : r === SEER ? check : SKIP;
    if (s.picks[i] !== target) s = must(s, i, { t: 'night', target }, now);
    if (s.phase === 'night') s = must(s, i, { t: 'done' }, now);
  }
  return s;
}

describe('werewolf setup', () => {
  it('deals the right roles and scales wolves', () => {
    expect(wolfCount(5, 'auto')).toBe(1);
    expect(wolfCount(8, 'auto')).toBe(2);
    expect(wolfCount(16, 'auto')).toBe(4);
    expect(wolfCount(50, 'auto')).toBe(12);
    expect(wolfCount(5, 4)).toBe(2); // always fewer than the rest
    for (const n of [5, 9, 16, 50]) {
      const s = init(players(n), S({ hunter: true }), 7, T0);
      expect(seatsOf(s, WOLF).length).toBe(wolfCount(n, 'auto'));
      expect(seatsOf(s, SEER).length).toBe(1);
      expect(seatsOf(s, HEALER).length).toBe(1);
      expect(seatsOf(s, HUNTER).length).toBe(1);
      expect(s.phase).toBe('roles');
    }
    const plain = init(players(6), S({ seer: false, healer: false }), 3, T0);
    expect(plain.roles.filter((r) => r !== WOLF && r !== VILLAGER)).toEqual([]);
  });

  it('settings.parse clamps junk to defaults', () => {
    expect(parseSettings({ wolves: 9, seer: 'yes', nightSec: 10, dayMin: 99, rule: 'x', reveal: 1 })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ wolves: 2, hunter: true, rule: 'plurality' })).toMatchObject({ wolves: 2, hunter: true, rule: 'plurality' });
  });

  it('role reveal: ends when all have seen, or by timeout; pass & play has no timeout', () => {
    const s = init(players(5), S(), 3, T0);
    expect(summary(publicView(s)).passTo).toBe(0);
    expect(tick(s, T0 + 1000)).toBeNull();
    expect(tick(s, T0 + rolesMs(5))!.phase).toBe('night');
    const p = init(players(5), S(), 3, T0, 'pass');
    expect(p.timer).toBeNull();
    expect(tick(p, T0 + 1e9)).toBeNull();
  });
});

describe('werewolf night', () => {
  it('every living player must act; toAct lists everyone, not just the powers', () => {
    const s = night1(7, {}, 5);
    expect(summary(publicView(s)).toAct).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const v = seatsOf(s, VILLAGER)[0]!;
    // done needs a choice first
    expect(apply(s, v, { t: 'done' }, T0)).toBeNull();
    let t = must(s, v, { t: 'night', target: SKIP });
    expect(apply(t, v, { t: 'night', target: (v + 1) % 7 }, T0)).not.toBeNull(); // everybody may change until asleep
    t = must(t, v, { t: 'done' });
    expect(apply(t, v, { t: 'night', target: (v + 1) % 7 }, T0)).toBeNull();
    // Only how many sleep is public, not who.
    expect(summary(publicView(t)).toAct).toContain(v);
    expect(publicView(t).asleep).toBe(1);
    expect(privateView(t, v)!.done).toBe(true);
  });

  it('wolves kill; the healer can save; dawn reveals the death and role', () => {
    const s = night1(7, {}, 11);
    const healer = seatsOf(s, HEALER)[0]!;
    const victim = seatsOf(s, VILLAGER)[0]!;
    const dead = playNight(s, victim);
    expect(dead.phase).toBe('day');
    expect(dead.alive[victim]).toBe(false);
    expect(publicView(dead).news[0]).toMatchObject({ k: 'killed', s: victim });
    expect(publicView(dead).roles[victim]).toBe(VILLAGER);
    const saved = playNight(s, victim, victim);
    expect(saved.alive[victim]).toBe(true);
    expect(saved.news[0]!.k).toBe('peace');
    expect(saved.lastProtect).toBe(victim);
    // Healer cannot protect the same player two nights running.
    let v = saved;
    for (const i of living(v)) if (v.phase === 'day') v = must(v, i, { t: 'ready', on: true });
    expect(v.phase).toBe('vote');
    for (const i of living(v)) v = must(v, i, { t: 'vote', target: SKIP });
    expect(v.phase).toBe('verdict');
    v = must(v, living(v)[0]!, { t: 'next' });
    expect(v.phase).toBe('night');
    // It is accepted like any other choice (a refusal would show), but guards nobody.
    expect(privateView(v, healer)!.bar).toBe(victim);
    expect(playNight(v, victim, victim).alive[victim]).toBe(false);
    expect(playNight(v, victim, healer).alive[healer]).toBe(true);
  });

  it('the seer learns a side immediately, privately', () => {
    const s = night1(8, {}, 4);
    const seer = seatsOf(s, SEER)[0]!;
    const wolf = seatsOf(s, WOLF)[0]!;
    const t = must(must(s, seer, { t: 'night', target: seer }), seer, { t: 'night', target: wolf }); // home first: nothing learned
    expect(privateView(t, seer)!.checks).toBe('-'.repeat(wolf) + 'w' + '-'.repeat(7 - wolf));
    expect(privateView(t, seer)!.look).toBe(wolf);
    // Changing the choice afterwards does not buy a second look.
    const u = must(t, seer, { t: 'night', target: seatsOf(s, VILLAGER)[0]! });
    expect(privateView(u, seer)!.checks).toBe(privateView(t, seer)!.checks);
    expect(JSON.stringify(publicView(t))).not.toContain('checks');
  });

  it('a split pack does not keep the night open (everybody would see that); chance decides the tie', () => {
    const s = night1(9, {}, 2);
    const [w1, w2] = seatsOf(s, WOLF);
    const [a, b] = seatsOf(s, VILLAGER);
    let t = s;
    for (const w of [w1!, w2!]) t = must(t, w, { t: 'night', target: w === w1 ? a! : b! });
    expect(privateView(t, w1!)!.pack).toEqual([w1, w2]);
    expect(privateView(t, w1!)!.aims).toEqual([a, b]);
    for (const i of living(t)) {
      if (i !== w1 && i !== w2) t = must(t, i, { t: 'night', target: SKIP });
      t = must(t, i, { t: 'done' });
    }
    expect(t.phase).toBe('day');
    expect([a, b].filter((x) => !t.alive[x!]).length).toBe(1);
    expect(t.log[0]).toMatchObject({ k: 'n', t: true });
    // The timer does the same with whoever has not chosen.
    expect(tick(must(s, w1!, { t: 'night', target: a! }), T0 + 60_000)!.alive[a!]).toBe(false);
  });

  it('pass & play: everyone acts once in turn, the night resolves when all are done', () => {
    const s = night1(6, {}, 9, 'pass');
    expect(s.timer).toBeNull();
    let t = s;
    const victim = seatsOf(s, VILLAGER)[0]!;
    for (let k = 0; k < 6; k++) {
      const sum = summary(publicView(t));
      const seat = sum.passTo!;
      expect(seat).toBe(k);
      t = must(t, seat, { t: 'night', target: t.roles[seat] === WOLF ? victim : SKIP });
      expect(summary(publicView(t)).passTo).toBe(seat); // still yours until Done (seer reads the result)
      t = must(t, seat, { t: 'done' });
    }
    expect(t.phase).toBe('day');
    expect(t.alive[victim]).toBe(false);
  });
});

describe('werewolf day', () => {
  function day1(n = 7, st: Partial<WWSettings> = {}, seed = 21): WWState {
    const s = night1(n, st, seed);
    return playNight(s, SKIP);
  }

  it('nominations make the ballot; majority banishes, ties do not', () => {
    let s = day1(7);
    expect(s.phase).toBe('day');
    const wolf = seatsOf(s, WOLF)[0]!;
    const accuser = living(s).find((i) => i !== wolf)!;
    s = must(s, accuser, { t: 'nominate', target: wolf });
    expect(apply(s, wolf, { t: 'nominate', target: wolf }, T0)).toBeNull();
    s = tick(s, T0 + 3 * 60_000)!;
    expect(s.phase).toBe('vote');
    expect(s.cands).toEqual([wolf]);
    expect(apply(s, accuser, { t: 'vote', target: (wolf + 1) % 7 }, T0)).toBeNull(); // not on the ballot
    let t = s;
    // The only candidate has nobody to vote for and is not asked.
    expect(publicView(t).voted[wolf]).toBe(true);
    for (const i of living(t)) if (i !== wolf) t = must(t, i, { t: 'vote', target: wolf });
    // 1 wolf of 7: village wins straight away.
    expect(t.phase).toBe('over');
    expect(t.winner).toBe('village');
    expect(summary(publicView(t)).outcome!.winners).not.toContain(wolf);
    // Only 3 of 7 vote: no majority.
    let u = s;
    living(u).filter((i) => i !== wolf).forEach((i, k) => (u = must(u, i, { t: 'vote', target: k < 3 ? wolf : SKIP })));
    expect(u.phase).toBe('verdict');
    expect(u.news[0]!.k).toBe('novote');
    expect(publicView(u).lastVotes).not.toBeNull();
    // Plurality rule: the same votes banish.
    let p = day1(7, { rule: 'plurality' });
    p = must(p, accuser, { t: 'nominate', target: wolf });
    p = tick(p, T0 + 3 * 60_000)!;
    living(p).filter((i) => i !== wolf).forEach((i, k) => (p = must(p, i, { t: 'vote', target: k < 3 ? wolf : SKIP })));
    expect(p.winner).toBe('village');
  });

  it('more than half ready starts the vote early; ballot is everyone if nobody was nominated', () => {
    let s = day1(7);
    const lv = living(s);
    for (let k = 0; k < 3; k++) s = must(s, lv[k]!, { t: 'ready', on: true });
    expect(s.phase).toBe('day');
    s = must(s, lv[3]!, { t: 'ready', on: true });
    expect(s.phase).toBe('vote');
    expect(s.cands).toEqual(lv);
    expect(apply(s, lv[0]!, { t: 'vote', target: lv[0]! }, T0)).toBeNull(); // not yourself
    const t = tick(s, T0 + VOTE_MS)!;
    expect(t.phase).toBe('verdict');
  });

  it('wolves win when they equal the rest', () => {
    let s = night1(5, { seer: false, healer: false, wolves: 2 }, 6);
    const vil = seatsOf(s, VILLAGER);
    s = playNight(s, vil[0]!); // 2 wolves vs 2 villagers
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('wolves');
    const out = summary(publicView(s)).outcome!;
    expect(out.winners.sort()).toEqual(seatsOf(s, WOLF));
  });

  it('the hunter takes someone down (night death and vote)', () => {
    const s = night1(8, { hunter: true }, 13);
    const hunter = seatsOf(s, HUNTER)[0]!;
    const wolf = seatsOf(s, WOLF)[0]!;
    let t = playNight(s, hunter);
    expect(t.phase).toBe('hunter');
    expect(publicView(t).hunter).toBe(hunter);
    expect(publicView(t).roles[hunter]).toBe(HUNTER);
    expect(summary(publicView(t)).toAct).toEqual([hunter]);
    expect(apply(t, wolf, { t: 'shoot', target: hunter }, T0)).toBeNull();
    t = must(t, hunter, { t: 'shoot', target: wolf });
    expect(t.alive[wolf]).toBe(false);
    expect(t.news.map((e) => e.k)).toEqual(['killed', 'shot']);
    expect(['day', 'over']).toContain(t.phase);
    // Timeout = no shot.
    const u = tick(playNight(s, hunter), T0 + HUNTER_MS)!;
    expect(u.news[u.news.length - 1]!.k).toBe('noshot');
  });

  it('leave(): a gone player never stalls the night or the vote', () => {
    const s = night1(7, {}, 8);
    let t = s;
    const lv = living(t);
    const quitter = seatsOf(s, VILLAGER)[0]!;
    for (const i of lv) if (i !== quitter) t = must(must(t, i, { t: 'night', target: t.roles[i] === WOLF ? seatsOf(s, VILLAGER)[1]! : SKIP }), i, { t: 'done' });
    expect(t.phase).toBe('night');
    t = leave(t, quitter, T0)!;
    expect(t.phase).toBe('day');
    expect(t.gone[quitter]).toBe(true);
    expect(t.news.some((e) => e.k === 'left' && e.s === quitter) || !t.alive[quitter]).toBe(true);
    // The last wolf leaving ends the game.
    const w = leave(night1(7, {}, 8), seatsOf(s, WOLF)[0]!, T0)!;
    expect(w.phase).toBe('over');
    expect(w.winner).toBe('village');
  });
});

describe('werewolf views', () => {
  it('redaction: public view hides roles; nobody sees another seat\'s secret; wolf pointers only reach wolves', () => {
    const s0 = night1(10, { hunter: true }, 17);
    const wolves = seatsOf(s0, WOLF);
    const vic = seatsOf(s0, VILLAGER)[0]!;
    const s = must(s0, wolves[0]!, { t: 'night', target: vic });
    const pub = publicView(s);
    expect(pub.roles.every((r) => r === -1)).toBe(true);
    const pj = JSON.stringify(pub);
    expect(pj).not.toContain('pack');
    expect(pj).not.toContain('aims');
    for (let seat = 0; seat < s.n; seat++) {
      const priv = privateView(s, seat)!;
      expect(priv.r).toBe(s.roles[seat]);
      const json = JSON.stringify(priv);
      if (wolves.includes(seat)) {
        expect(priv.pack).toEqual(wolves);
        expect(priv.aims![0]).toBe(vic);
      } else {
        expect(json).not.toContain('pack');
        expect(json).not.toContain('aims');
        expect(priv.pick === NONE).toBe(true);
      }
      if (s.roles[seat] !== SEER) expect(json).not.toContain('checks');
    }
    // Dead: no secrets unless "dead see all roles".
    const d = playNight(s0, vic);
    expect(privateView(d, vic)).toEqual({ r: VILLAGER });
    const d2 = playNight(night1(10, { hunter: true, deadSee: true }, 17), vic);
    expect(privateView(d2, vic)!.all).toEqual(d2.roles);
    // Reveal off: the dead stay a mystery.
    const d3 = playNight(night1(10, { reveal: false }, 17), seatsOf(night1(10, { reveal: false }, 17), VILLAGER)[0]!);
    expect(publicView(d3).roles.every((r) => r === -1)).toBe(true);
  });

  it('parseView accepts real views and rejects malformed ones', () => {
    const s = must(night1(8, {}, 3), 0, { t: 'night', target: SKIP });
    for (let seat = 0; seat < 8; seat++) {
      const v = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) }));
      expect(parseView(v)).toEqual(v);
    }
    const wolf = seatsOf(s, WOLF)[0]!;
    const good = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, wolf) }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.alive = [true]));
    bad((v) => (v.pub.roles[0] = 9));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.pub.news = [{ k: 'boom', s: 0, by: -1, f: 0 }]));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 5 }));
    bad((v) => (v.pub.cands = [99]));
    bad((v) => (v.priv = { r: 7 }));
    bad((v) => (v.priv.aims = [1, 2, 3, 4, 5, 6, 7]));
    bad((v) => (v.priv.checks = 'wxy'));
    bad((v) => (v.pub.asleep = -1));
    bad((v) => (v.pub.log = [{ k: 'n', d: 1, w: 99, g: -1, c: -1, x: -1, t: false }]));
    bad((v) => (v.pub.nose = [[1], [1]]));
    bad((v) => (v.priv.pack = [99]));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
    expect(parseView({ pub: publicView(s), priv: null })).not.toBeNull();
  });

  it('parseAction rejects junk', () => {
    expect(parseAction({ t: 'night', target: -1 })).toEqual({ t: 'night', target: -1 });
    expect(parseAction({ t: 'ready', on: true })).toEqual({ t: 'ready', on: true });
    for (const x of [null, 5, 'seen', {}, { t: 'nope' }, { t: 'night', target: -2 }, { t: 'vote', target: 1.5 }, { t: 'shoot' }, { t: 'ready', on: 'y' }, { t: 'nominate', target: 100 }]) {
      expect(parseAction(x)).toBeNull();
    }
  });

  it('big room (50 players): public <= 24 KB, private <= 300 bytes', () => {
    let s = night1(50, { hunter: true, deadSee: true }, 5);
    const wolves = seatsOf(s, WOLF);
    const seer = seatsOf(s, SEER)[0]!;
    // Give the seer a long history: many checks.
    s = { ...s, checks: s.checks.map((_, i) => i % 2) };
    for (const w of wolves) s = must(s, w, { t: 'night', target: seatsOf(s, VILLAGER)[0]! });
    const states = [s, playNight(s, seatsOf(s, VILLAGER)[0]!)];
    for (const st of states) {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 50; seat++) expect(jsonSize(privateView(st, seat)), `seat ${seat} (${st.roles[seat]})`).toBeLessThanOrEqual(300);
    }
    expect(jsonSize(privateView(s, seer))).toBeLessThanOrEqual(300);
  });

  it('game definition flags', () => {
    expect(game.minPlayers).toBe(5);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBe(50);
    expect(game.passAndPlay).toBe(true);
    expect(game.hiddenInfo).toBe(true);
    expect(game.engine.bot).toBeUndefined();
  });
});

describe('werewolf full matches (MatchRunner, manual mode)', () => {
  for (const [n, mode] of [[5, 'online'], [9, 'online'], [16, 'online'], [7, 'pass'], [50, 'big']] as const) {
    it(`${n} players (${mode})`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { ...DEFAULT_SETTINGS, hunter: true }, { manual: true, now: () => clock, seed: n * 13, mode });
      const st = () => r.state as WWState;
      let guard = 0;
      while (!r.over && guard++ < 2000) {
        const s = st();
        const sum = r.summary();
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat)))), `view ${seat} in ${s.phase}`).not.toBeNull();
        // The public view never reveals a living player's role during play.
        const pub = r.pub() as ReturnType<typeof publicView>;
        pub.roles.forEach((x, i) => s.alive[i] && s.phase !== 'hunter' && expect(x).toBe(-1));
        switch (s.phase) {
          case 'roles':
            for (const seat of sum.toAct) expect(r.submit(seat, { t: 'seen' })).toBe(true);
            break;
          case 'night': {
            // Wolves hunt the lowest living villager-side seat; the seer checks; everyone else sleeps.
            const prey = living(s).find((i) => s.roles[i] !== WOLF)!;
            const order = mode === 'pass' ? [sum.passTo!] : sum.toAct;
            for (const seat of order) {
              const role = s.roles[seat];
              const target = role === WOLF ? prey : role === SEER ? living(s).find((i) => i !== seat)! : SKIP;
              expect(r.submit(seat, { t: 'night', target })).toBe(true);
              r.submit(seat, { t: 'done' });
            }
            break;
          }
          case 'hunter':
            expect(r.submit(s.hunter!.seat, { t: 'shoot', target: living(s).find((i) => s.roles[i] === WOLF) ?? SKIP })).toBe(true);
            break;
          case 'day': {
            // The village suspects a wolf on even days and an innocent on odd days.
            const wolf = living(s).find((i) => s.roles[i] === WOLF)!;
            const target = s.day % 2 === 0 ? wolf : living(s).find((i) => s.roles[i] !== WOLF)!;
            const by = living(s).find((i) => i !== target)!;
            r.submit(by, { t: 'nominate', target });
            if (s.day === 1) {
              clock += 6 * 60_000;
              r.tick();
              if (mode === 'pass') r.submit(living(s)[0]!, { t: 'ready', on: true });
            } else for (const seat of living(s)) r.submit(seat, { t: 'ready', on: true });
            break;
          }
          case 'vote': {
            const voters = mode === 'pass' ? [sum.passTo!] : sum.toAct;
            for (const seat of voters) r.submit(seat, { t: 'vote', target: s.cands.find((c) => c !== seat) ?? SKIP });
            break;
          }
          case 'dawn':
          case 'verdict':
            expect(r.submit(living(s)[0]!, { t: 'next' })).toBe(true);
            break;
        }
      }
      expect(r.over).toBe(true);
      const out = r.summary().outcome!;
      expect(out.winners.length).toBeGreaterThan(0);
      const pub = r.pub() as ReturnType<typeof publicView>;
      expect(pub.roles.every((x) => x >= 0)).toBe(true); // all revealed at the end
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
