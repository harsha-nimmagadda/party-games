import { describe, expect, it } from 'vitest';
import game from '../src/games/on-your-head';
import { DECKS, poolDecks } from '../src/games/on-your-head/decks';
import { apply, COUNT_MS, init, leave, parseAction, parseSettings, parseView, privateView, publicView, READY_MS, RECAP_MS, summary, tick, type OYAction, type OYState } from '../src/games/on-your-head/engine';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings: { secs: 60 | 90; turns: 1 | 2 | 3; deck: string; adult: boolean } = { secs: 60, turns: 2, deck: 'mix', adult: false };
const T0 = 1_000_000;

function must(s: OYState, seat: number, a: OYAction, now = T0): OYState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}

/** A turn in the play phase. */
function playing(n: number, seed = 1, set = settings): OYState {
  let s = init(players(n), set, seed, T0);
  s = must(s, s.guesser, { t: 'start' });
  const t = tick(s, T0 + COUNT_MS);
  expect(t?.phase).toBe('play');
  return t!;
}

describe('decks', () => {
  it('has 12 family decks of about 40+ cards and adult decks, no duplicates', () => {
    const fam = DECKS.filter((d) => !d.adult);
    expect(fam.length).toBe(12);
    for (const d of DECKS) {
      expect(d.cards.length, d.id).toBeGreaterThanOrEqual(30);
      expect(d.cards.length, d.id).toBeLessThan(1000);
      expect(new Set(d.cards).size).toBe(d.cards.length);
      for (const c of d.cards) expect(c.length).toBeLessThanOrEqual(60);
    }
    expect(DECKS.filter((d) => d.adult).length).toBeGreaterThanOrEqual(2);
  });

  it('adult decks only appear when adult is on', () => {
    const adultIdx = DECKS.map((d, i) => (d.adult ? i : -1)).filter((i) => i >= 0);
    expect(poolDecks('mix', false).some((i) => adultIdx.includes(i))).toBe(false);
    expect(poolDecks('mix', true).some((i) => adultIdx.includes(i))).toBe(true);
    expect(poolDecks('nightout', false)).toEqual(poolDecks('mix', false));
    expect(poolDecks('nightout', true).length).toBe(1);
    expect(parseSettings({ deck: 'nightout', adult: false }).deck).toBe('mix');
    expect(parseSettings({ deck: 'nightout', adult: true }).deck).toBe('nightout');
    const s = init(players(3), { ...settings, adult: false }, 5, T0);
    const texts = new Set(s.pool.map((c) => DECKS[Math.floor(c / 1000)]!.adult));
    expect(texts.has(true)).toBe(false);
  });
});

describe('on your head rules', () => {
  it('starts in ready with the guesser to act; only the guesser can start', () => {
    const s = init(players(4), settings, 3, T0);
    expect(s.phase).toBe('ready');
    expect(s.totalTurns).toBe(8);
    expect(summary(publicView(s)).toAct).toEqual([s.guesser]);
    expect(summary(publicView(s)).passTo).toBe(s.guesser);
    expect(apply(s, (s.guesser + 1) % 4, { t: 'start' }, T0)).toBeNull();
    expect(apply(s, s.guesser, { t: 'hit' }, T0)).toBeNull();
    const c = must(s, s.guesser, { t: 'start' });
    expect(c.phase).toBe('count');
    expect(publicView(c).card).toBeNull();
    expect(apply(c, s.guesser, { t: 'hit' }, T0)).toBeNull();
    expect(tick(c, T0 + COUNT_MS - 1)).toBeNull();
  });

  it('hit scores for the guesser and deals a new card; skip does not score', () => {
    let s = playing(4, 7);
    const g = s.guesser;
    const first = publicView(s).card!;
    expect(first.t.length).toBeGreaterThan(0);
    expect(apply(s, (g + 1) % 4, { t: 'hit' }, T0)).toBeNull();
    s = must(s, g, { t: 'hit' });
    expect(s.scores[g]).toBe(1);
    s = must(s, g, { t: 'skip' });
    expect(s.scores[g]).toBe(1);
    const v = publicView(s);
    expect(v.log.map((e) => e.ok)).toEqual([true, false]);
    expect(v.log[0]!.t).toBe(first.t);
    expect(v.card!.t).not.toBe(first.t);
  });

  it('no repeated cards in a long run (until the pool is used up)', () => {
    let s = playing(3, 11, { ...settings, deck: 'animals' });
    const seen = new Set<string>();
    const total = DECKS.find((d) => d.id === 'animals')!.cards.length;
    for (let i = 0; i < total; i++) {
      const c = publicView(s).card!.t;
      expect(seen.has(c)).toBe(false);
      seen.add(c);
      s = must(s, s.guesser, { t: i % 2 ? 'hit' : 'skip' });
    }
    expect(publicView(s).card).not.toBeNull(); // reshuffled, keeps going
  });

  it('the turn ends when the timer runs out and the recap lists the cards', () => {
    let s = playing(4, 2);
    s = must(s, s.guesser, { t: 'hit' });
    s = must(s, s.guesser, { t: 'skip' });
    expect(tick(s, T0 + COUNT_MS + 59_000)).toBeNull();
    const r = tick(s, T0 + COUNT_MS + 60_000)!;
    expect(r.phase).toBe('recap');
    expect(publicView(r).card).toBeNull();
    expect(publicView(r).log.length).toBe(2);
    expect(summary(publicView(r)).passTo).toBeNull();
    expect(apply(r, r.guesser, { t: 'hit' }, T0)).toBeNull();
    const n = must(r, 1, { t: 'next' });
    expect(n.phase).toBe('ready');
    expect(n.guesser).toBe((r.guesser + 1) % 4);
    expect(n.turn).toBe(2);
    expect(n.log).toEqual([]);
  });

  it('online timeouts: an idle guesser is skipped, the recap moves on by itself; pass & play never times out', () => {
    const s = init(players(3), settings, 4, T0);
    const t = tick(s, T0 + READY_MS)!;
    expect(t.turn).toBe(2);
    expect(t.guesser).toBe((s.guesser + 1) % 3);
    const r = tick(playing(3), T0 + COUNT_MS + 60_000)!;
    expect(tick(r, T0 + COUNT_MS + 60_000 + RECAP_MS)!.phase).toBe('ready');
    const p = init(players(3), settings, 4, T0, 'pass');
    expect(tick(p, T0 + 10 * READY_MS)).toBeNull();
    expect(publicView(p).timer).toBeNull();
    const pc = must(p, p.guesser, { t: 'start' });
    expect(tick(pc, T0 + COUNT_MS)!.phase).toBe('play'); // the 3-2-1 still runs in pass & play
    expect(apply(pc, p.guesser, { t: 'start' }, T0)).toBeNull();
  });

  it('everybody guesses `turns` times, then the game is over with the top scorers winning', () => {
    let s = init(players(3), { ...settings, turns: 2 }, 9, T0);
    const counts = [0, 0, 0];
    let now = T0;
    for (let i = 0; i < 6; i++) {
      expect(s.phase).toBe('ready');
      counts[s.guesser]!++;
      s = must(s, s.guesser, { t: 'start' }, now);
      now += COUNT_MS;
      s = tick(s, now)!;
      if (s.guesser === 0) for (let k = 0; k < 3; k++) s = must(s, 0, { t: 'hit' }, now);
      now += 60_000;
      s = tick(s, now)!;
      expect(s.phase).toBe('recap');
      s = must(s, 2, { t: 'next' }, now);
    }
    expect(counts).toEqual([2, 2, 2]);
    expect(s.phase).toBe('over');
    const sum = summary(publicView(s));
    expect(sum.outcome!.winners).toEqual([0]);
    expect(sum.toAct).toEqual([]);
    expect(sum.scores).toEqual([6, 0, 0]);
  });

  it('leave(): a gone guesser is skipped, fewer than two players ends the game', () => {
    const s = init(players(4), settings, 6, T0);
    const g = s.guesser;
    const a = leave(s, g, T0)!;
    expect(a.phase).toBe('ready');
    expect(a.guesser).toBe((g + 1) % 4);
    expect(a.gone[g]).toBe(true);
    expect(apply(a, g, { t: 'next' }, T0)).toBeNull();
    // gone guesser mid-play: the turn ends with its cards so far
    let p = playing(4, 3);
    p = must(p, p.guesser, { t: 'hit' });
    const b = leave(p, p.guesser, T0)!;
    expect(b.phase).toBe('recap');
    expect(b.log.length).toBe(1);
    // a gone non-guesser is skipped when rotating
    const c = leave(init(players(4), settings, 6, T0), (g + 1) % 4, T0)!;
    let r = tick(tick(must(c, g, { t: 'start' }), T0 + COUNT_MS)!, T0 + COUNT_MS + 60_000)!;
    r = must(r, g, { t: 'next' });
    expect(r.guesser).toBe((g + 2) % 4);
    // two players, one leaves
    const d = leave(init(players(2), settings, 6, T0), 0, T0)!;
    expect(d.phase).toBe('over');
    expect(leave(d, 1, T0)!.phase).toBe('over');
  });
});

describe('on your head views', () => {
  it('has no private view and parseView round-trips (rejecting malformed ones)', () => {
    const s = playing(5, 4);
    expect(privateView(s, 0)).toBeNull();
    for (const st of [init(players(5), settings, 1, T0), must(s, s.guesser, { t: 'hit' }), tick(s, T0 + COUNT_MS + 60_000)!]) {
      const v = JSON.parse(JSON.stringify({ pub: publicView(st), priv: null }));
      expect(parseView(v)).toEqual(v);
    }
    const good = JSON.parse(JSON.stringify({ pub: publicView(s), priv: null }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.guesser = 9));
    bad((v) => (v.pub.scores = [1]));
    bad((v) => (v.pub.deck = 'nope'));
    bad((v) => (v.pub.card = { t: 5, d: 'x' }));
    bad((v) => (v.pub.log = [{ t: 'a', ok: 'yes' }]));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 3 }));
    bad((v) => (v.priv = { x: 1 }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 3, priv: null })).toBeNull();
  });

  it('only shows a card during play and never leaks the pool or upcoming cards', () => {
    const s = playing(4, 8);
    const json = JSON.stringify(publicView(s));
    expect(json).not.toContain('"pool"');
    const upcoming = DECKS[Math.floor(s.pool[s.pos]! / 1000)]!.cards[s.pool[s.pos]! % 1000]!;
    expect(json).not.toContain(`"${upcoming}"`);
    expect(publicView(init(players(4), settings, 8, T0)).card).toBeNull();
  });

  it('parseAction rejects junk', () => {
    expect(parseAction({ t: 'hit' })).toEqual({ t: 'hit' });
    for (const x of [null, 5, 'hit', {}, { t: 'nope' }, { t: 7 }]) expect(parseAction(x)).toBeNull();
  });

  it('settings parse clamps garbage', () => {
    expect(game.settings.parse({ secs: 5, turns: 'x', deck: 3, adult: 'y' })).toEqual({ secs: 60, turns: 2, deck: 'mix', adult: false });
    expect(game.settings.parse(null)).toEqual(game.settings.defaults);
  });

  it('size budget at 16 players after a long turn', () => {
    let s = playing(16, 2, { ...settings, secs: 90 });
    for (let i = 0; i < 40; i++) s = must(s, s.guesser, { t: i % 3 ? 'hit' : 'skip' });
    const r = tick(s, T0 + COUNT_MS + 90_000)!;
    expect(jsonSize({ pub: publicView(s), priv: null })).toBeLessThanOrEqual(24 * 1024);
    expect(jsonSize({ pub: publicView(r), priv: null })).toBeLessThanOrEqual(24 * 1024);
  });

  it('game definition flags', () => {
    expect(game.minPlayers).toBe(2);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBeUndefined();
    expect(game.passAndPlay).toBe(true);
    expect(game.engine.bot).toBeUndefined();
  });
});

describe('on your head full matches (MatchRunner, manual mode)', () => {
  for (const [n, mode] of [
    [2, 'online'],
    [5, 'pass'],
    [16, 'online'],
  ] as const) {
    it(`${n} players (${mode})`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { secs: 60, turns: 1, deck: 'mix', adult: false }, { manual: true, now: () => clock, seed: n * 13, mode });
      const st = () => r.state as OYState;
      let guard = 0;
      while (!r.over && guard++ < 500) {
        const s = st();
        const sum = r.summary();
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        switch (s.phase) {
          case 'ready':
            expect(sum.passTo).toBe(s.guesser);
            expect(r.submit(s.guesser, { t: 'start' })).toBe(true);
            break;
          case 'count':
            clock += COUNT_MS;
            r.tick();
            break;
          case 'play':
            expect(r.submit(s.guesser, { t: 'hit' })).toBe(true);
            expect(r.submit(s.guesser, { t: 'skip' })).toBe(true);
            expect(r.submit(s.guesser, { t: 'hit' })).toBe(true);
            clock += 60_000;
            r.tick();
            break;
          case 'recap':
            expect(r.submit(0, { t: 'next' })).toBe(true);
            break;
          case 'over':
            break;
        }
      }
      expect(r.over).toBe(true);
      expect(st().scores.every((x) => x === 2)).toBe(true);
      expect(r.summary().outcome!.winners.length).toBe(n);
      r.stop();
    });
  }
});
