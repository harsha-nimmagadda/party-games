import { describe, expect, it } from 'vitest';
import game from '../src/games/big-fat-fib';
import { apply, BANK, closeEnough, sameLie, FOOL_PTS, init, isTruth, leave, parseAction, parseView, privateView, publicView, RESULT_MS, summary, tick, TRUTH_PTS, type BFAction, type BFState } from '../src/games/big-fat-fib/engine';
import { ADULT, BLANK, FAMILY } from '../src/games/big-fat-fib/questions';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize, normalizeWord } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings = { rounds: 5 as const, write: 60 as const, pick: 30 as const, adult: false };
const T0 = 1_000_000;

function must(s: BFState, seat: number, a: BFAction, now = T0): BFState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const truthOf = (s: BFState) => BANK[s.qs[s.round - 1]!]!;
const LIES = ['zork', 'wibble', 'quux', 'flimflam', 'gizmo', 'kerfuffle', 'doodad', 'thingamajig', 'whatsit', 'gubbins', 'oojamaflip', 'widget'];
const lieFor = (i: number) => `${LIES[i]} fib`;

/** Everyone wrote distinct lies; now picking. */
function picking(n: number, seed = 1): BFState {
  let s = init(players(n), settings, seed, T0);
  for (let i = 0; i < n; i++) s = must(s, i, { t: 'lie', text: lieFor(i) });
  expect(s.phase).toBe('pick');
  return s;
}
const truthIdx = (s: BFState) => s.answers.findIndex((a) => a.truth);
const ansOf = (s: BFState, seat: number) => s.answers.findIndex((a) => a.authors.includes(seat));
/** Run the reveal to the result screen. */
function toResult(s: BFState): BFState {
  let t = s;
  let now = T0;
  while (t.phase === 'reveal') {
    now += 10_000;
    t = tick(t, now)!;
  }
  expect(t.phase).toBe('result');
  return t;
}

/** Questions where the answer appearing in the prompt is the joke. */
const TRICKS = ['eels'];

describe('big fat fib content', () => {
  it('has plenty of well-formed questions', () => {
    expect(FAMILY.length).toBeGreaterThanOrEqual(150);
    expect(ADULT.length).toBeGreaterThanOrEqual(30);
    const seen = new Set<string>();
    const leaks: string[] = [];
    for (const q of BANK) {
      expect(q.q.split(BLANK).length, q.q).toBe(2);
      expect(seen.has(q.q), q.q).toBe(false);
      seen.add(q.q);
      expect(q.a.length).toBeGreaterThan(0);
      expect(q.a.length).toBeLessThanOrEqual(40);
      expect(q.fakes.length, q.q).toBeGreaterThanOrEqual(3);
      // Ready-made lies are never the truth, and are distinct.
      for (const f of q.fakes) expect(isTruth(q, f), `${q.q} / ${f}`).toBe(false);
      expect(new Set(q.fakes.map((f) => normalizeWord(f, { plural: true }))).size, q.q).toBe(q.fakes.length);
      // The question does not give the answer away.
      const na = normalizeWord(q.a);
      if (na.length >= 4 && normalizeWord(q.q).includes(na) && !TRICKS.includes(q.a)) leaks.push(q.q);
    }
    expect(leaks).toEqual([]);
  });

  it('family games never pick adult questions', () => {
    for (let seed = 0; seed < 40; seed++) {
      const s = init(players(3), { ...settings, rounds: 10 }, seed, T0);
      expect(new Set(s.qs).size).toBe(10);
      expect(s.qs.every((i) => i < FAMILY.length)).toBe(true);
    }
    const adult = Array.from({ length: 40 }, (_, seed) => init(players(3), { ...settings, rounds: 10, adult: true }, seed, T0).qs).flat();
    expect(adult.some((i) => i >= FAMILY.length)).toBe(true);
  });

  it('matching: case, articles, plurals and small typos count as the same', () => {
    expect(closeEnough('The Coffee Pot!', 'coffee pots')).toBe(true);
    expect(closeEnough('cofee pot', 'coffee pot')).toBe(true);
    expect(closeEnough('cat', 'car')).toBe(false);
    expect(closeEnough('flamboyance', 'flambouyance')).toBe(true);
    expect(sameLie('Horses', 'the horse')).toBe(true);
    expect(sameLie('horses', 'houses')).toBe(false);
  });
});

describe('big fat fib rules', () => {
  it('rejects a lie that is really the truth (privately) and lets the player try again', () => {
    let s = init(players(3), settings, 7, T0);
    const q = truthOf(s);
    s = must(s, 0, { t: 'lie', text: q.a.toUpperCase() });
    expect(s.lies[0]).toBeNull();
    expect(privateView(s, 0)!.warn).toBe(1);
    expect(privateView(s, 1)!.warn).toBe(0);
    expect(JSON.stringify(publicView(s))).not.toContain('warn');
    s = must(s, 0, { t: 'lie', text: 'a clever fib' });
    expect(s.lies[0]).toBe('a clever fib');
    expect(apply(s, 0, { t: 'lie', text: 'again' }, T0)).toBeNull();
  });

  it('"Lie for me" submits a ready-made lie; timeouts fill in for the missing', () => {
    let s = init(players(4), settings, 3, T0);
    s = must(s, 0, { t: 'auto' });
    expect(truthOf(s).fakes).toContain(s.lies[0]);
    s = must(s, 1, { t: 'auto' });
    expect(s.lies[1]).not.toBe(s.lies[0]); // different suggestions while unused ones remain
    expect(tick(s, T0 + 59_000)).toBeNull();
    const t = tick(s, T0 + 60_000)!;
    expect(t.phase).toBe('pick');
    expect(t.lies.every((l) => l !== null)).toBe(true);
    expect(t.answers.filter((a) => a.truth).length).toBe(1);
  });

  it('duplicate lies merge and both authors share the credit', () => {
    let s = init(players(4), settings, 5, T0);
    s = must(s, 0, { t: 'lie', text: 'Purple Bananas' });
    s = must(s, 1, { t: 'lie', text: 'purple banana' });
    s = must(s, 2, { t: 'lie', text: 'zebra crossing' });
    s = must(s, 3, { t: 'lie', text: 'wobbly jelly' });
    expect(s.answers.length).toBe(4); // 3 distinct lies + truth
    const dup = ansOf(s, 0);
    expect(s.answers[dup]!.authors).toEqual([0, 1]);
    expect(apply(s, 1, { t: 'pick', a: dup }, T0)).toBeNull(); // own (shared) lie
    s = must(s, 2, { t: 'pick', a: dup });
    s = must(s, 3, { t: 'pick', a: dup });
    s = must(s, 0, { t: 'pick', a: truthIdx(s) });
    s = must(s, 1, { t: 'pick', a: ansOf(s, 2) });
    expect(s.phase).toBe('reveal');
    s = toResult(s);
    expect(s.scores[0]).toBe(TRUTH_PTS + 2 * FOOL_PTS);
    expect(s.scores[1]).toBe(2 * FOOL_PTS);
    expect(s.scores[2]).toBe(FOOL_PTS);
    expect(s.scores[3]).toBe(0);
  });

  it('pick: no own lie, no double pick, range checked; the truth is worth double in the final round', () => {
    let s = picking(3, 2);
    expect(apply(s, 0, { t: 'pick', a: ansOf(s, 0) }, T0)).toBeNull();
    expect(apply(s, 0, { t: 'pick', a: 9 }, T0)).toBeNull();
    s = must(s, 0, { t: 'pick', a: truthIdx(s) });
    expect(apply(s, 0, { t: 'pick', a: truthIdx(s) }, T0)).toBeNull();
    expect(apply(s, 0, { t: 'lie', text: 'late' }, T0)).toBeNull();
    // Final round
    let f = init(players(3), { ...settings, rounds: 5 }, 2, T0);
    f = { ...f, round: 5 };
    for (let i = 0; i < 3; i++) f = must(f, i, { t: 'lie', text: lieFor(i) });
    for (let i = 0; i < 3; i++) f = must(f, i, { t: 'pick', a: truthIdx(f) });
    f = toResult(f);
    expect(f.scores).toEqual([2 * TRUTH_PTS, 2 * TRUTH_PTS, 2 * TRUTH_PTS]);
  });

  it('reveal goes lie by lie (fewest fooled first), truth last; likes count for authors', () => {
    let s = picking(5, 4);
    // 1 and 2 fall for 0's lie, 3 falls for 4's lie, 0 and 4 find the truth.
    s = must(s, 1, { t: 'pick', a: ansOf(s, 0) });
    s = must(s, 2, { t: 'pick', a: ansOf(s, 0) });
    s = must(s, 3, { t: 'pick', a: ansOf(s, 4) });
    s = must(s, 0, { t: 'pick', a: truthIdx(s) });
    s = must(s, 4, { t: 'pick', a: truthIdx(s) });
    expect(s.phase).toBe('reveal');
    expect(s.order).toEqual([ansOf(s, 4), ansOf(s, 0), truthIdx(s)]);
    expect(publicView(s).reveals).toEqual([]);
    expect(apply(s, 1, { t: 'like', a: ansOf(s, 4) }, T0)).toBeNull(); // not revealed yet
    let now = T0 + 1_500;
    s = tick(s, now)!;
    const p1 = publicView(s);
    expect(p1.reveals).toEqual([{ a: ansOf(s, 4), truth: false, authors: [4], pickers: [3], likes: [] }]);
    expect(JSON.stringify(p1.reveals)).not.toContain('"truth":true');
    expect(apply(s, 4, { t: 'like', a: ansOf(s, 4) }, now)).toBeNull(); // own lie
    s = must(s, 1, { t: 'like', a: ansOf(s, 4) }, now);
    expect(apply(s, 1, { t: 'like', a: ansOf(s, 4) }, now)).toBeNull(); // once
    expect(s.liked[4]).toBe(1);
    expect(s.scores.every((v) => v === 0)).toBe(true); // scores wait for the result
    now += 4_000;
    s = tick(s, now)!;
    now += 4_000;
    s = tick(s, now)!;
    expect(publicView(s).reveals.slice(-1)[0]!.truth).toBe(true);
    expect(apply(s, 0, { t: 'like', a: truthIdx(s) }, now)).toBeNull(); // the truth can't be liked
    s = tick(s, now + 5_000)!;
    expect(s.phase).toBe('result');
    expect(publicView(s).reveals.length).toBe(s.answers.length); // unpicked lies shown too
    expect(s.scores).toEqual([TRUTH_PTS + 2 * FOOL_PTS, 0, 0, 0, TRUTH_PTS + FOOL_PTS]);
    expect(s.delta).toEqual(s.scores);
  });

  it('plays the configured rounds, then is over with the top scorers as winners', () => {
    let s = init(players(3), settings, 11, T0);
    for (let r = 1; r <= 5; r++) {
      expect(s.round).toBe(r);
      for (let i = 0; i < 3; i++) s = must(s, i, { t: 'lie', text: lieFor(i) });
      s = must(s, 0, { t: 'pick', a: truthIdx(s) });
      s = must(s, 1, { t: 'pick', a: ansOf(s, 0) });
      s = must(s, 2, { t: 'pick', a: ansOf(s, 0) });
      s = toResult(s);
      s = r % 2 ? must(s, 1, { t: 'next' }) : tick(s, T0 + 10 ** 7 + RESULT_MS)!;
    }
    expect(s.phase).toBe('over');
    const sum = summary(publicView(s));
    expect(sum.outcome!.winners).toEqual([0]);
    expect(s.scores[0]).toBe(4 * (TRUTH_PTS + 2 * FOOL_PTS) + 2 * TRUTH_PTS + 2 * FOOL_PTS);
    expect(privateView(s, 0)).toBeNull();
  });

  it('leave(): a vanished player never stalls writing or picking', () => {
    let s = init(players(4), settings, 9, T0);
    for (let i = 0; i < 3; i++) s = must(s, i, { t: 'lie', text: lieFor(i) });
    s = leave(s, 3, T0)!;
    expect(s.phase).toBe('pick');
    expect(s.answers.length).toBe(4); // the gone seat gets no lie
    expect(apply(s, 3, { t: 'pick', a: 0 }, T0)).toBeNull();
    s = must(s, 0, { t: 'pick', a: truthIdx(s) });
    s = must(s, 1, { t: 'pick', a: truthIdx(s) });
    s = leave(s, 2, T0)!;
    expect(s.phase).toBe('reveal');
    expect(summary(publicView(s)).toAct).toEqual([]);
  });
});

describe('big fat fib views', () => {
  it('public view never maps lies to authors (or shows the truth) before the reveal', () => {
    let s = init(players(6), settings, 21, T0);
    const q = truthOf(s);
    for (let i = 0; i < 6; i++) s = must(s, i, { t: 'lie', text: lieFor(i) });
    expect(s.phase).toBe('pick');
    const pub = publicView(s);
    const json = JSON.stringify(pub);
    expect(json).not.toContain('authors');
    expect(json).not.toContain('"truth"');
    expect(pub.reveals).toEqual([]);
    // Answers are the lies + the truth (no way to tell which), shuffled.
    expect([...pub.answers].sort()).toEqual([...Array.from({ length: 6 }, (_, i) => lieFor(i)), q.a].sort());
    for (let seat = 0; seat < 6; seat++) {
      const priv = privateView(s, seat)!;
      expect(pub.answers[priv.mine]).toBe(lieFor(seat));
      const v = JSON.stringify({ pub, priv });
      for (let o = 0; o < 6; o++) if (o !== seat) expect(JSON.stringify(priv)).not.toContain(lieFor(o));
      expect(v).not.toContain('"authors"');
    }
    // During writing nobody sees other lies.
    let w = init(players(4), settings, 21, T0);
    w = must(w, 0, { t: 'lie', text: 'secret fib zz' });
    expect(JSON.stringify(publicView(w))).not.toContain('secret fib zz');
    expect(JSON.stringify({ pub: publicView(w), priv: privateView(w, 1) })).not.toContain('secret fib zz');
    expect(privateView(w, 0)!.lie).toBe('secret fib zz');
  });

  it('parseView accepts real views and rejects malformed ones', () => {
    let s = picking(5, 3);
    s = must(s, 0, { t: 'pick', a: truthIdx(s) });
    for (let seat = 0; seat < 5; seat++) {
      const v = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) }));
      expect(parseView(v)).toEqual(v);
    }
    const r = toResult({ ...s, ...[1, 2, 3, 4].reduce((t, i) => must(t, i, { t: 'pick', a: truthIdx(t) }), s) });
    const rv = JSON.parse(JSON.stringify({ pub: publicView(r), priv: null }));
    expect(parseView(rv)).toEqual(rv);
    const good = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, 1) }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.pub.written = [true]));
    bad((v) => (v.pub.scores[0] = 'x'));
    bad((v) => (v.pub.prompt = 5));
    bad((v) => (v.pub.answers = [1]));
    bad((v) => (v.pub.answers = Array(20).fill('x')));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 5 }));
    bad((v) => (v.pub.reveals = [{ a: 0 }]));
    bad((v) => (v.pub.reveals = [{ a: 99, truth: true, authors: [], pickers: [], likes: [] }]));
    bad((v) => (v.priv = { lie: null, warn: 0, mine: 99, pick: -1 }));
    bad((v) => (v.priv = { lie: 7, warn: 0, mine: -1, pick: -1 }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans text and rejects junk', () => {
    expect(parseAction({ t: 'lie', text: '  a​  big\nfib ' })).toEqual({ t: 'lie', text: 'a big fib' });
    expect((parseAction({ t: 'lie', text: 'x'.repeat(200) }) as { text: string }).text.length).toBe(40);
    expect(parseAction({ t: 'pick', a: 2 })).toEqual({ t: 'pick', a: 2 });
    for (const x of [null, 5, 'lie', {}, { t: 'nope' }, { t: 'lie' }, { t: 'lie', text: '' }, { t: 'lie', text: '!!!' }, { t: 'pick', a: -1 }, { t: 'pick', a: 1.5 }, { t: 'like', a: 'x' }]) {
      expect(parseAction(x)).toBeNull();
    }
  });

  it('size budgets at 12 players with long lies', () => {
    let s = init(players(12), settings, 5, T0);
    for (let i = 0; i < 12; i++) s = must(s, i, { t: 'lie', text: `${LIES[i]!.toUpperCase()} ${'w'.repeat(38 - LIES[i]!.length)}` });
    const states = [s];
    for (let i = 0; i < 12; i++) s = must(s, i, { t: 'pick', a: i === 0 ? truthIdx(s) : ansOf(s, (i + 1) % 12) });
    states.push(s, toResult(s));
    for (const st of states) {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 12; seat++) {
        expect(jsonSize(privateView(st, seat))).toBeLessThanOrEqual(300);
        expect(jsonSize(parseAction({ t: 'lie', text: 'x'.repeat(500) }))).toBeLessThan(4096);
      }
    }
  });

  it('game definition flags', () => {
    expect(game.minPlayers).toBe(3);
    expect(game.maxPlayers).toBe(12);
    expect(game.bigRoomMax).toBeUndefined();
    expect(game.passAndPlay).toBe(false);
    expect(game.hiddenInfo).toBe(true);
    expect(game.settings.parse({ rounds: 99, write: 'x', pick: 7, adult: 'yes' })).toEqual(game.settings.defaults);
    expect(game.settings.parse({ rounds: 10, write: 90, pick: 20, adult: true })).toEqual({ rounds: 10, write: 90, pick: 20, adult: true });
  });
});

describe('big fat fib full matches (MatchRunner, manual mode)', () => {
  for (const n of [3, 7, 12]) {
    it(`${n} players`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { rounds: 5, write: 45, pick: 20, adult: n === 7 }, { manual: true, now: () => clock, seed: n * 13 });
      const st = () => r.state as BFState;
      let guard = 0;
      while (!r.over && guard++ < 2000) {
        const s = st();
        const v = r.view(null) as { pub: ReturnType<typeof publicView> };
        const sum = game.engine.summary(v.pub);
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        switch (s.phase) {
          case 'write':
            // A mix: typed lies, the truth (rejected), lie-for-me, and one player who times out.
            for (const seat of sum.toAct) {
              if (seat === n - 1 && s.round % 2 === 0) continue;
              if (seat === 0) expect(r.submit(seat, { t: 'lie', text: truthOf(s).a })).toBe(true); // warned
              if (seat % 3 === 1) expect(r.submit(seat, { t: 'auto' })).toBe(true);
              else expect(r.submit(seat, { t: 'lie', text: `fib ${seat} r${s.round}` })).toBe(true);
            }
            if (st().phase === 'write') {
              clock += 45_000;
              r.tick();
            }
            break;
          case 'pick':
            for (const seat of sum.toAct) {
              const opts = s.answers.map((_, i) => i).filter((i) => !s.answers[i]!.authors.includes(seat));
              expect(r.submit(seat, { t: 'pick', a: opts[(seat + s.round) % opts.length]! })).toBe(true);
            }
            break;
          case 'reveal':
            clock += 5_000;
            r.tick();
            for (const it of (r.view(null).pub as ReturnType<typeof publicView>).reveals) if (!it.truth) r.submit((it.authors[0]! + 1) % n, { t: 'like', a: it.a });
            break;
          case 'result':
            expect(r.submit(0, { t: 'next' })).toBe(true);
            break;
        }
      }
      expect(r.over).toBe(true);
      expect(st().round).toBe(5);
      expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
      expect(st().scores.some((x) => x > 0)).toBe(true);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }

  it('vs computer: bots write and pick', async () => {
    let clock = T0;
    const ps = players(4).map((p, i) => (i > 0 ? { ...p, kind: 'bot' as const, botLevel: 'normal' as const } : p));
    const r = new MatchRunner(game, ps, { rounds: 5, write: 45, pick: 20, adult: false }, { manual: true, now: () => clock, seed: 3 });
    r.submit(0, { t: 'lie', text: 'my own fib' });
    for (let i = 0; i < 10 && (r.state as BFState).phase === 'write'; i++) await Promise.resolve();
    expect((r.state as BFState).phase).toBe('pick');
    const s = r.state as BFState;
    r.submit(0, { t: 'pick', a: s.answers.findIndex((a) => a.truth) });
    for (let i = 0; i < 10 && (r.state as BFState).phase === 'pick'; i++) await Promise.resolve();
    expect((r.state as BFState).phase).toBe('reveal');
    r.stop();
  });
});
