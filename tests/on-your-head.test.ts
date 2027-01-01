import { describe, expect, it } from 'vitest';
import game from '../src/games/on-your-head';
import { cardText, DECKS, isCard, poolDecks } from '../src/games/on-your-head/decks';
import { TurnDevice, type DeviceEnv } from '../src/games/on-your-head/device';
import { apply, COUNT_MS, init, leave, MAX_HISTORY, MAX_LOG, parseAction, parseSettings, parseView, privateView, publicView, READY_MS, RECAP_MS, summary, tick, type OYAction, type OYSettings, type OYState } from '../src/games/on-your-head/engine';
import { lean, NodDetector, REST_MS, SETTLE_MS } from '../src/games/on-your-head/nod';
import { places } from '../src/games/on-your-head/words';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings: OYSettings = { secs: 60, turns: 2, deck: 'mix', adult: false };
const T0 = 1_000_000;

function must(s: OYState, seat: number, a: OYAction, now = T0): OYState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const hit = (s: OYState, now = T0) => must(s, s.guesser, { t: 'hit', k: s.log.length }, now);
const skip = (s: OYState, now = T0) => must(s, s.guesser, { t: 'skip', k: s.log.length }, now);
const timeUp = (s: OYState): OYState => tick(s, s.clock.endsAt!)!;

/** From ready to the play phase. */
function begin(s: OYState): OYState {
  const t = timeUp(must(s, s.guesser, { t: 'start' }, T0));
  expect(t.phase).toBe('play');
  return t;
}
const playing = (n: number, seed = 1, set = settings): OYState => begin(init(players(n), set, seed, T0));

describe('on your head: decks', () => {
  it('has 12 family decks of 100 cards or so, and adult decks', () => {
    expect(DECKS.filter((d) => !d.adult).length).toBe(12);
    expect(DECKS.filter((d) => d.adult).length).toBeGreaterThanOrEqual(2);
    for (const d of DECKS) {
      expect(d.cards.length, d.id).toBeGreaterThanOrEqual(d.adult ? 55 : 98);
      expect(d.cards.length, d.id).toBeLessThan(1000);
      // Big type never splits a word: keep every word and card short enough to stay big.
      for (const c of d.cards) {
        expect(c.length, c).toBeLessThanOrEqual(32);
        for (const w of c.split(' ')) expect(w.length, c).toBeLessThanOrEqual(16);
      }
    }
  });

  it('no card twice, not even in two decks', () => {
    const seen = new Map<string, string>();
    for (const d of DECKS)
      for (const c of d.cards) {
        const key = c.toLowerCase().replace(/^(a|an|the) /, '').replace(/[^a-z0-9]/g, '').replace(/s$/, '');
        expect(seen.get(key), `${c} in ${d.id}`).toBeUndefined();
        seen.set(key, d.id);
      }
  });

  it('every deck has its own colour, readable ink, and a name', () => {
    expect(new Set(DECKS.map((d) => d.color)).size).toBe(DECKS.length);
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    };
    for (const d of DECKS) {
      const [a, b] = [lum(d.color), lum(d.ink)].sort((x, y) => y - x);
      expect((a! + 0.05) / (b! + 0.05), d.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('adult decks only appear when adult is on', () => {
    const adultIdx = DECKS.map((d, i) => (d.adult ? i : -1)).filter((i) => i >= 0);
    for (const i of adultIdx) expect(poolDecks('mix', false)).not.toContain(i);
    expect(poolDecks('mix', true)).toEqual(expect.arrayContaining(adultIdx));
    expect(parseSettings({ deck: 'nightout', adult: false }).deck).toBe('mix');
    expect(parseSettings({ deck: 'nightout', adult: true }).deck).toBe('nightout');
    for (const deck of ['mix', 'animals']) {
      const s = init(players(3), { ...settings, deck }, 5, T0);
      expect(s.pool.some((c) => DECKS[Math.floor(c / 1000)]!.adult)).toBe(false);
    }
  });

  it('a single deck comes first and the others follow, so 16 players never see a card again', () => {
    const s = init(players(16), { ...settings, deck: 'animals', turns: 3, secs: 90 }, 5, T0);
    const own = DECKS.find((d) => d.id === 'animals')!.cards.length;
    expect(s.pool.slice(0, own).every((c) => Math.floor(c / 1000) === 0)).toBe(true);
    expect(new Set(s.pool).size).toBe(s.pool.length);
    expect(s.pool.length).toBeGreaterThanOrEqual(48 * 24); // 48 turns of 24 cards each
  });
});

describe('on your head: a turn', () => {
  it('only the guesser can start, and answers only count during play', () => {
    const s = init(players(4), settings, 3, T0);
    expect(s.phase).toBe('ready');
    expect(publicView(s).turns).toBe(8);
    expect(summary(publicView(s))).toMatchObject({ toAct: [s.guesser], passTo: s.guesser, quiet: false });
    expect(apply(s, (s.guesser + 1) % 4, { t: 'start' }, T0)).toBeNull();
    expect(apply(s, s.guesser, { t: 'hit', k: 0 }, T0)).toBeNull();
    const c = must(s, s.guesser, { t: 'start' });
    expect(c.phase).toBe('count');
    expect(apply(c, s.guesser, { t: 'hit', k: 0 }, T0)).toBeNull();
    expect(tick(c, T0 + COUNT_MS - 1)).toBeNull();
  });

  it('got it scores and brings a new card; pass does not score', () => {
    let s = playing(4, 7);
    const g = s.guesser;
    const first = s.card!;
    expect(apply(s, (g + 1) % 4, { t: 'hit', k: 0 }, T0)).toBeNull();
    s = skip(hit(s));
    expect(s.scores[g]).toBe(1);
    expect(s.log.map((e) => e.r)).toEqual(['got', 'pass']);
    expect(s.log[0]!.c).toBe(first);
    expect(new Set([...s.log.map((e) => e.c), s.card]).size).toBe(3);
  });

  it('one nod counts once: a second answer for the same card is refused', () => {
    const s = playing(4, 7);
    const t = must(s, s.guesser, { t: 'hit', k: 0 });
    expect(apply(t, s.guesser, { t: 'hit', k: 0 }, T0)).toBeNull();
    expect(apply(t, s.guesser, { t: 'skip', k: 0 }, T0)).toBeNull();
    expect(apply(t, s.guesser, { t: 'skip', k: 1 }, T0)).not.toBeNull();
  });

  it('the recap lists the cards, the last one as out of time', () => {
    let s = skip(hit(playing(4, 2)));
    const open = s.card!;
    expect(tick(s, s.clock.endsAt! - 1)).toBeNull();
    s = timeUp(s);
    expect(s.phase).toBe('recap');
    expect(s.log.map((e) => e.r)).toEqual(['got', 'pass', 'time']);
    expect(s.log[2]!.c).toBe(open);
    expect(s.scores[s.guesser]).toBe(1);
    expect(summary(publicView(s)).passTo).toBeNull();
    expect(publicView(s).next).toBe((s.guesser + 1) % 4);
    const n = must(s, 1, { t: 'next' });
    expect(n).toMatchObject({ phase: 'ready', turn: 2, guesser: (s.guesser + 1) % 4, log: [] });
  });

  it('the guesser can end the turn: back to Start during the countdown, to the recap during play', () => {
    const c = must(init(players(3), settings, 4, T0), init(players(3), settings, 4, T0).guesser, { t: 'start' });
    expect(apply(c, (c.guesser + 1) % 3, { t: 'stop' }, T0)).toBeNull();
    const back = must(c, c.guesser, { t: 'stop' });
    expect(back).toMatchObject({ phase: 'ready', guesser: c.guesser, turn: 1, card: null });
    const s = hit(playing(3));
    expect(apply(s, (s.guesser + 1) % 3, { t: 'stop' }, T0)).toBeNull();
    const r = must(s, s.guesser, { t: 'stop' });
    expect(r.phase).toBe('recap');
    expect(r.scores[s.guesser]).toBe(1);
    expect(apply(r, s.guesser, { t: 'stop' }, T0)).toBeNull();
  });

  it('a wrong nod is corrected in the recap, by the guesser only, and the score follows', () => {
    let s = timeUp(skip(hit(playing(3, 5))));
    const g = s.guesser;
    expect(apply(s, (g + 1) % 3, { t: 'fix', i: 1, ok: true }, T0)).toBeNull();
    expect(apply(s, g, { t: 'fix', i: 0, ok: true }, T0)).toBeNull(); // no change
    expect(apply(s, g, { t: 'fix', i: 9, ok: true }, T0)).toBeNull();
    s = must(s, g, { t: 'fix', i: 1, ok: true });
    expect(s.scores[g]).toBe(2);
    s = must(s, g, { t: 'fix', i: 0, ok: false });
    expect(s.scores[g]).toBe(1);
    s = must(s, g, { t: 'fix', i: 2, ok: true }); // "I had that one in time"
    expect(s.log.map((e) => e.r)).toEqual(['pass', 'got', 'got']);
    expect(s.scores[g]).toBe(2);
    const n = must(s, g, { t: 'next' });
    expect(n.hist[g]!.map((e) => e.r)).toEqual(['pass', 'got', 'got']);
    expect(apply(n, g, { t: 'fix', i: 0, ok: true }, T0)).toBeNull();
    expect(apply(hit(playing(3)), g, { t: 'fix', i: 0, ok: false }, T0)).toBeNull(); // not while playing
  });

  it('timeouts online: an idle guesser is skipped, the recap moves on; pass & play waits for people', () => {
    const s = init(players(3), settings, 4, T0);
    expect(timeUp(s)).toMatchObject({ turn: 2, guesser: (s.guesser + 1) % 3 });
    const r = timeUp(playing(3));
    expect(tick(r, r.clock.endsAt! - 1)).toBeNull();
    expect(r.clock.limitMs).toBe(RECAP_MS);
    expect(timeUp(r).phase).toBe('ready');
    const p = init(players(3), settings, 4, T0, 'pass');
    expect(tick(p, T0 + 10 * READY_MS)).toBeNull();
    expect(publicView(p).timer).toBeNull();
    expect(begin(p).phase).toBe('play'); // the 3-2-1 still runs
  });

  it('a turn ends after an impossible number of cards', () => {
    let s = playing(2);
    while (s.phase === 'play') s = skip(s);
    expect(s.phase).toBe('recap');
    expect(s.log.length).toBe(MAX_LOG);
    expect(parseView({ pub: publicView(s), priv: null })).not.toBeNull();
  });
});

describe('on your head: turns stay equal when people leave', () => {
  /** Play to the end and count the turns that reached play; `who` leaves at the `at`-th time the match is in `phase`. */
  function run(n: number, turns: 1 | 2 | 3, phase: string, at: number, who: (s: OYState) => number, seed: number) {
    let s = init(players(n), { ...settings, turns }, seed, T0);
    const counts = Array<number>(n).fill(0);
    let times = 0;
    let gone = -1;
    for (let guard = 0; s.phase !== 'over'; guard++) {
      expect(guard).toBeLessThan(500);
      if (s.phase === phase && gone < 0 && ++times === at) {
        gone = who(s);
        s = leave(s, gone, T0)!;
        expect(s.gone[gone]).toBe(true);
        expect(s.phase === 'recap' || s.phase === 'over' || s.guesser !== gone).toBe(true);
        continue;
      }
      const v = publicView(s);
      expect(v.turn).toBeLessThanOrEqual(v.turns);
      if (s.phase === 'ready') s = must(s, s.guesser, { t: 'start' });
      else if (s.phase === 'count') s = timeUp(s);
      else if (s.phase === 'play') {
        counts[s.guesser]!++;
        s = hit(s);
        s = timeUp(s);
      } else s = must(s, s.gone.indexOf(false), { t: 'next' });
    }
    return { counts, gone, s };
  }

  for (const phase of ['ready', 'count', 'play', 'recap'])
    for (const [label, who] of [
      ['the guesser', (s: OYState) => s.guesser],
      ['the next one', (s: OYState) => (s.guesser + 1) % s.n],
      ['the one before', (s: OYState) => (s.guesser + s.n - 1) % s.n],
    ] as const)
      it(`${label} leaves during ${phase}`, () => {
        for (const n of [3, 4, 7])
          for (const turns of [1, 2, 3] as const)
            for (let at = 1; at <= n * turns; at += 2) {
              const { counts, gone, s } = run(n, turns, phase, at, who, n * 31 + at);
              counts.forEach((c, i) => i !== gone && expect(c, `seat ${i} of ${n}, ${turns} turns, left at ${at}`).toBe(turns));
              expect(publicView(s).turn).toBe(publicView(s).turns);
            }
      });

  it('a guesser who leaves during play: the others get the recap, nobody else gets the card', () => {
    const s = hit(playing(4, 3));
    const g = s.guesser;
    const open = s.card!;
    const r = leave(s, g, T0)!;
    expect(r.phase).toBe('recap');
    expect(r.log.length).toBe(1);
    expect(JSON.stringify(publicView(r))).not.toContain(String(open));
    for (let i = 0; i < 4; i++) expect(privateView(r, i)).toBeNull();
    const n = must(r, (g + 1) % 4, { t: 'next' });
    expect(n.guesser).toBe((g + 1) % 4);
    expect(apply(n, g, { t: 'next' }, T0)).toBeNull();
  });

  it('two players, one leaves: the match ends at any phase and the other wins with what they have', () => {
    const ready = init(players(2), settings, 6, T0);
    const play = hit(playing(2, 6));
    for (const s of [ready, must(ready, ready.guesser, { t: 'start' }), play, timeUp(play)]) {
      const d = leave(s, (s.guesser + 1) % 2, T0)!;
      expect(d.phase).toBe('over');
      expect(summary(publicView(d)).outcome!.winners).toEqual(d.scores[s.guesser]! > 0 ? [s.guesser] : []);
      expect(leave(d, s.guesser, T0)!.phase).toBe('over');
    }
    // whoever left cannot win, even with the most cards
    const d = leave(play, play.guesser, T0)!;
    expect(summary(publicView(d)).outcome!.winners).toEqual([]);
  });
});

describe('on your head: who sees the word', () => {
  it('online: everybody but the guesser, and never in the public view', () => {
    let s = playing(5, 8);
    for (let k = 0; k < 6; k++) {
      const json = JSON.stringify(publicView(s));
      expect(json).not.toContain(cardText(s.card!));
      expect(json).not.toContain(`"c":${s.card}`);
      expect(json).not.toContain('pool');
      for (let i = 0; i < 5; i++) expect(privateView(s, i)).toEqual(i === s.guesser ? null : { card: s.card });
      s = k % 2 ? hit(s) : skip(s);
    }
    const gone = leave(s, (s.guesser + 1) % 5, T0)!;
    expect(privateView(gone, (s.guesser + 1) % 5)).toBeNull();
  });

  it('online: nobody gets a card before the turn starts or after it ends', () => {
    const s = init(players(4), settings, 8, T0);
    const c = must(s, s.guesser, { t: 'start' });
    for (const t of [s, c, timeUp(begin(s))]) for (let i = 0; i < 4; i++) expect(privateView(t, i)).toBeNull();
  });

  it('pass & play: it is in the view of the guesser, who holds the one phone', () => {
    const s = begin(init(players(4), settings, 8, T0, 'pass'));
    for (let i = 0; i < 4; i++) expect(privateView(s, i)).toEqual(i === s.guesser ? { card: s.card } : null);
    expect(JSON.stringify(publicView(s))).not.toContain(String(s.card));
  });
});

describe('on your head: wire', () => {
  it('parseView round-trips and rejects malformed views', () => {
    const s = playing(5, 4);
    const over = leave(leave(leave(leave(hit(s), 0, T0)!, 1, T0)!, 2, T0)!, 3, T0)!;
    for (const st of [init(players(5), settings, 1, T0), hit(s), timeUp(s), over]) {
      for (const seat of [st.guesser, (st.guesser + 1) % 5]) {
        const v = JSON.parse(JSON.stringify({ pub: publicView(st), priv: privateView(st, seat) }));
        expect(parseView(v)).toEqual(v);
      }
    }
    const good = JSON.parse(JSON.stringify({ pub: publicView(hit(s)), priv: null }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.guesser = 9));
    bad((v) => (v.pub.next = 9));
    bad((v) => (v.pub.scores = [1]));
    bad((v) => (v.pub.deck = 'nope'));
    bad((v) => (v.pub.log = [{ c: 999_999, r: 'got' }]));
    bad((v) => (v.pub.log = [{ c: 1, r: 'yes' }]));
    bad((v) => (v.pub.hist = [[1]]));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 3 }));
    bad((v) => (v.priv = { card: 'x' }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 3, priv: null })).toBeNull();
    expect(isCard(1.5)).toBe(false);
  });

  it('parseAction rejects junk', () => {
    expect(parseAction({ t: 'hit', k: 2, x: 1 })).toEqual({ t: 'hit', k: 2 });
    expect(parseAction({ t: 'fix', i: 0, ok: true })).toEqual({ t: 'fix', i: 0, ok: true });
    for (const x of [null, 5, 'hit', {}, { t: 'nope' }, { t: 7 }, { t: 'hit' }, { t: 'skip', k: -1 }, { t: 'fix', i: 0 }, { t: 'fix', i: 'a', ok: true }]) expect(parseAction(x)).toBeNull();
  });

  it('settings parse clamps garbage', () => {
    expect(game.settings.parse({ secs: 5, turns: 'x', deck: 3, adult: 'y' })).toEqual({ secs: 60, turns: 2, deck: 'mix', adult: false });
    expect(game.settings.parse(null)).toEqual(game.settings.defaults);
  });

  it('stays inside the size budget with 16 players, also with the full card lists at the end', () => {
    let s = playing(16, 2, { ...settings, secs: 90, turns: 3 });
    for (let i = 0; i < 100; i++) s = hit(s);
    expect(jsonSize({ pub: publicView(s), priv: privateView(s, (s.guesser + 1) % 16) })).toBeLessThanOrEqual(24 * 1024);
    const big: OYState = { ...timeUp(s), phase: 'over', hist: Array.from({ length: 16 }, () => Array.from({ length: 360 }, () => ({ c: 11_099, r: 'got' as const }))) };
    const pub = publicView(big);
    expect(pub.hist!.flat().length).toBeLessThanOrEqual(MAX_HISTORY);
    expect(jsonSize({ pub, priv: null })).toBeLessThanOrEqual(24 * 1024);
    expect(parseView(JSON.parse(JSON.stringify({ pub, priv: null })))).not.toBeNull();
  });

  it('game definition flags', () => {
    expect(game).toMatchObject({ minPlayers: 2, maxPlayers: 16, passAndPlay: true });
    expect(game.bigRoomMax).toBeUndefined();
    expect(game.engine.bot).toBeUndefined();
    expect(game.curtainNote).not.toMatch(/peek/i);
  });

  it('places: ties share one, people who left have none', () => {
    expect(places([4, 7, 7, null, 2])).toEqual([3, 1, 1, null, 4]);
  });
});

describe('on your head: nods', () => {
  // beta, gamma of a phone: upright and nodding, as the sensor reports it.
  const POSES = {
    portrait: { up: [90, 0], down: [150, 0], back: [30, 0] },
    left: { up: [0, -90], down: [180, -30], back: [0, -30] },
    right: { up: [0, 89.9], down: [180, 30], back: [0, 30] },
  } as const;

  it('knows upright, face down and face up in portrait and both landscape directions', () => {
    for (const p of Object.values(POSES)) {
      expect(Math.abs(lean(p.up[0], p.up[1]))).toBeLessThan(1);
      expect(lean(p.down[0], p.down[1])).toBeCloseTo(60, 0);
      expect(lean(p.back[0], p.back[1])).toBeCloseTo(-60, 0);
    }
  });

  for (const [dir, p] of Object.entries(POSES))
    it(`${dir}: a nod counts once, however long it lasts, and the swing back does not count`, () => {
      const d = new NodDetector();
      const out: string[] = [];
      let t = 0;
      const hold = (pose: readonly [number, number], ms: number) => {
        for (const end = t + ms; t < end; t += 16) {
          const n = d.feed(pose[0], pose[1], t);
          if (n) out.push(n);
        }
      };
      hold(p.down, 400); // on the way up to the forehead: nothing counts yet
      expect(out).toEqual([]);
      hold(p.up, SETTLE_MS + 60);
      hold(p.down, 900);
      expect(out).toEqual(['got']);
      hold(p.up, 60); // swings past upright
      hold(p.back, 200);
      expect(out).toEqual(['got']);
      hold(p.up, SETTLE_MS + 60);
      hold(p.back, 300);
      expect(out).toEqual(['got', 'pass']);
      hold(p.up, 100);
      hold(p.down, 200); // bounce within the rest time
      expect(out).toEqual(['got', 'pass']);
      hold(p.up, REST_MS + SETTLE_MS);
      hold(p.down, 100);
      expect(out).toEqual(['got', 'pass', 'got']);
    });
});

describe('on your head: the phone goes back to normal', () => {
  function fake(opts: { full?: boolean; lock?: boolean } = {}) {
    const wait: (() => void)[] = [];
    const st = { full: false, locked: false, exits: 0 };
    const env: DeviceEnv = {
      doc: {
        fullscreenEnabled: opts.full !== false,
        get fullscreenElement() {
          return st.full ? ({} as Element) : null;
        },
        documentElement: { requestFullscreen: () => new Promise<void>((r) => wait.push(() => ((st.full = true), r()))) },
        exitFullscreen: async () => void ((st.full = false), st.exits++),
      },
      orientation: opts.lock === false ? { lock: () => Promise.reject(new Error('no')) } : { lock: () => new Promise<void>((r) => wait.push(() => ((st.locked = true), r()))), unlock: () => void (st.locked = false) },
    };
    const go = async () => {
      wait.shift()?.();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    return { env, st, go };
  }

  it('undoes full screen and landscape when the turn ends', async () => {
    const { env, st, go } = fake();
    const d = new TurnDevice(env);
    void d.enter();
    await go();
    await go();
    expect(st).toMatchObject({ full: true, locked: true });
    d.exit();
    expect(st).toMatchObject({ full: false, locked: false });
    d.exit();
    expect(st.exits).toBe(1);
  });

  it('undoes them too when the browser only answers after the turn is over', async () => {
    for (const late of [0, 1]) {
      const { env, st, go } = fake();
      const d = new TurnDevice(env);
      void d.enter();
      for (let i = 0; i < late; i++) await go();
      d.exit();
      await go();
      await go();
      expect(st).toMatchObject({ full: false, locked: false });
    }
  });

  it('works where neither is allowed, and leaves a full screen it did not open alone', async () => {
    const a = fake({ full: false, lock: false });
    const d = new TurnDevice(a.env);
    await d.enter();
    d.exit();
    expect(a.st.exits).toBe(0);
    const b = fake({ lock: false });
    b.st.full = true;
    const e = new TurnDevice(b.env);
    await e.enter();
    e.exit();
    expect(b.st).toMatchObject({ full: true, exits: 0 });
  });
});

describe('on your head: full matches (MatchRunner, manual mode)', () => {
  for (const [n, mode] of [
    [2, 'online'],
    [5, 'pass'],
    [2, 'pass'],
    [16, 'online'],
  ] as const) {
    it(`${n} players (${mode})`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { secs: 60, turns: 1, deck: 'mix', adult: false }, { manual: true, now: () => clock, seed: n * 13, mode });
      const st = () => r.state as OYState;
      const cards = new Set<number>();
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
            for (const [k, t] of ['hit', 'skip', 'hit'].entries()) {
              expect(cards.has(st().card!)).toBe(false);
              cards.add(st().card!);
              expect(r.submit(s.guesser, { t, k })).toBe(true);
            }
            clock += 60_000;
            r.tick();
            break;
          case 'recap':
            expect(sum.passTo).toBeNull(); // pass & play: everybody sees the recap before the next hand-over
            expect(r.submit(0, { t: 'next' })).toBe(true);
            break;
        }
      }
      expect(r.over).toBe(true);
      expect(st().scores.every((x) => x === 2)).toBe(true);
      expect(publicView(st()).hist!.every((l) => l.length === 3 && l.filter((v) => v % 2).length === 2)).toBe(true);
      expect(r.summary().outcome!.winners.length).toBe(n);
      r.stop();
    });
  }
});
