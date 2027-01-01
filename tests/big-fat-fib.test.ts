import { describe, expect, it } from 'vitest';
import game from '../src/games/big-fat-fib';
import { ranking } from '../src/games/big-fat-fib/engine';
import { apply, BANK, BORROWED_PTS, closeEnough, engine, sameLie, FOOL_PTS, init, isTruth, leave, LIE_MAX, parseAction, parseView, privateView, publicView, RESULT_MS, summary, tick, TRUTH_PTS, type BFAction, type BFState } from '../src/games/big-fat-fib/engine';
import { botFib, botPick, suspicion } from '../src/games/big-fat-fib/bots';
import { label, tidy } from '../src/games/big-fat-fib/match';
import { ADULT, BLANK, FAMILY, fibBox } from '../src/games/big-fat-fib/questions';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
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
const TRICKS = ['news'];

describe('big fat fib content', () => {
  it('has plenty of well-formed questions', () => {
    expect(FAMILY.length).toBeGreaterThanOrEqual(200);
    expect(ADULT.length).toBeGreaterThanOrEqual(30);
    const seen = new Set<string>();
    const leaks: string[] = [];
    for (const q of BANK) {
      expect(q.q.split(BLANK).length, q.q).toBe(2);
      expect(seen.has(q.q), q.q).toBe(false);
      seen.add(q.q);
      expect(q.a.length).toBeGreaterThan(0);
      expect(q.a.length).toBeLessThanOrEqual(40);
      expect(q.fakes.length, q.q).toBe(5);
      expect(q.q.length, q.q).toBeLessThanOrEqual(115);
      // Ready-made lies are never the truth, and are distinct.
      for (const f of q.fakes) {
        expect(isTruth(q, f), `${q.q} / ${f}`).toBe(false);
        expect(f.length, f).toBeLessThanOrEqual(LIE_MAX);
        expect(tidy(f, q.q), `${q.q} / ${f}`).toBe(f); // nothing that has to be tidied away
      }
      expect(tidy(q.a, q.q), q.q).toBe(q.a);
      // "a ____" and "an ____" fit the truth, or the article would give it away.
      const art = q.q.slice(0, q.q.indexOf(BLANK)).match(/\b(a|an) $/i)?.[1]?.toLowerCase();
      if (art) expect(art === 'an', q.q).toBe(/^([aeio]|hour)/i.test(q.a));
      expect(new Set(q.fakes.map((f) => normalizeWord(f, { plural: true }))).size, q.q).toBe(q.fakes.length);
      // The question does not give the answer away.
      const na = normalizeWord(q.a);
      if (na.length >= 4 && normalizeWord(q.q).includes(na) && new RegExp(`\\b${q.a.toLowerCase()}s?\\b`).test(q.q.toLowerCase()) && !TRICKS.includes(q.a)) leaks.push(q.q);
    }
    expect(leaks).toEqual([]);
    // No fact twice in other words: same answer and most of the same long words.
    const big = (t: string) => new Set(t.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 4));
    BANK.forEach((a, i) => BANK.slice(i + 1).forEach((b) => {
      if (normalizeWord(a.a) !== normalizeWord(b.a)) return;
      const [x, y] = [big(a.q), big(b.q)];
      expect([...x].filter((w) => y.has(w)).length, `${a.q} / ${b.q}`).toBeLessThan(4);
    }));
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
    expect(s.half).toEqual([true, false, false, false]);
    s = must(s, 1, { t: 'auto' });
    expect(s.lies[1]).not.toBe(s.lies[0]); // different suggestions while unused ones remain
    expect(tick(s, T0 + 59_000)).toBeNull();
    expect(tick(s, T0 + 60_000)).toBeNull(); // a little grace for what was typed at the last moment
    const t = tick(s, T0 + 62_000)!;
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

  it('pick: no own lie, no double pick, range checked; everything is worth double in the final round', () => {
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
    // ... and so are the victims, also for a borrowed fib.
    let g = { ...init(players(3), settings, 2, T0), round: 5 };
    g = must(must(must(g, 0, { t: 'lie', text: 'zork' }), 1, { t: 'auto' }), 2, { t: 'lie', text: 'wibble' });
    g = must(must(must(g, 0, { t: 'pick', a: ansOf(g, 1) }), 1, { t: 'pick', a: ansOf(g, 0) }), 2, { t: 'pick', a: ansOf(g, 1) });
    expect(toResult(g).scores).toEqual([2 * FOOL_PTS, 2 * 2 * BORROWED_PTS, 0]);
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
    const duds = [1, 2, 3].map((i) => ansOf(s, i)).sort((a, b) => a - b);
    expect(s.steps).toEqual([duds, [ansOf(s, 4)], [ansOf(s, 0)], [truthIdx(s)]]);
    expect(publicView(s).reveals).toEqual([]);
    expect(apply(s, 1, { t: 'like', a: ansOf(s, 4) }, T0)).toBeNull(); // not revealed yet
    let now = T0 + 3_000;
    s = tick(s, now)!;
    expect(publicView(s).reveals.map((r) => r.a)).toEqual(duds);
    expect(publicView(s).reveals.every((r) => r.pickers.length === 0)).toBe(true);
    expect(publicView(s).step.size).toBe(3);
    now += 6_000;
    s = tick(s, now)!;
    const p1 = publicView(s);
    expect(p1.step.size).toBe(1);
    expect(p1.truth).toBeNull();
    expect(p1.reveals[3]).toEqual({ a: ansOf(s, 4), truth: false, authors: [4], half: [], pickers: [3], likes: [] });
    expect(JSON.stringify(p1.reveals)).not.toContain('"truth":true');
    expect(apply(s, 4, { t: 'like', a: ansOf(s, 4) }, now)).toBeNull(); // own lie
    s = must(s, 1, { t: 'like', a: ansOf(s, 4) }, now);
    expect(apply(s, 1, { t: 'like', a: ansOf(s, 4) }, now)).toBeNull(); // once
    expect(publicView(s).reveals[3]!.likes).toEqual([1]);
    expect(s.scores.every((v) => v === 0)).toBe(true); // scores wait for the result
    now += 6_000;
    s = tick(s, now)!;
    now += 6_000;
    s = tick(s, now)!;
    expect(publicView(s).reveals.slice(-1)[0]!.truth).toBe(true);
    expect(apply(s, 0, { t: 'like', a: truthIdx(s) }, now)).toBeNull(); // the truth can't be liked
    s = tick(s, now + 7_000)!;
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
    expect(s.scores[0]).toBe(4 * (TRUTH_PTS + 2 * FOOL_PTS) + 2 * TRUTH_PTS + 2 * 2 * FOOL_PTS);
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
    expect(pub.truth).toBeNull();
    expect(pub.reveals).toEqual([]);
    // Answers are the lies + the truth (no way to tell which), shuffled.
    expect([...pub.answers].sort()).toEqual([...Array.from({ length: 6 }, (_, i) => lieFor(i)), q.a].map(label).sort());
    for (let seat = 0; seat < 6; seat++) {
      const priv = privateView(s, seat)!;
      expect(pub.answers[priv.mine]).toBe(label(lieFor(seat)));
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
    bad((v) => (v.pub.reveals = [{ a: 99, truth: true, authors: [], half: [], pickers: [], likes: [] }]));
    bad((v) => (v.pub.ended = { few: false, rounds: 1, winners: [], best: null, eye: null })); // not over yet
    bad((v) => (v.pub.step = { size: 3, ms: 10 }));
    bad((v) => (v.pub.truth = 4));
    bad((v) => (v.priv = { lie: null, half: false, warn: 0, mine: 99, pick: -1 }));
    bad((v) => (v.priv = { lie: 7, half: false, warn: 0, mine: -1, pick: -1 }));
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
              clock += 47_000;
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
            clock += 7_000;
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
    for (let i = 0; i < 40 && (r.state as BFState).phase === 'write'; i++) await Promise.resolve();
    expect((r.state as BFState).phase).toBe('pick');
    const s = r.state as BFState;
    r.submit(0, { t: 'pick', a: s.answers.findIndex((a) => a.truth) });
    for (let i = 0; i < 40 && (r.state as BFState).phase === 'pick'; i++) await Promise.resolve();
    expect((r.state as BFState).phase).toBe('reveal');
    r.stop();
  });
});

describe('big fat fib: what people type gives nothing away', () => {
  const ask = (q: string, a = 'moth') => ({ q, a, fakes: [] });
  it('tidies articles, quotes, full stops, repeated words and numbers', () => {
    expect(tidy('a big dog.', 'It was a ____.')).toBe('big dog');
    expect(tidy('"The Dog"', 'It was called ____.')).toBe('The Dog');
    expect(tidy('onion valentines', 'They sent ____ valentines.')).toBe('onion');
    expect(tidy('twenty-five', 'It took ____ years.')).toBe('25');
    expect(tidy('two hundred and three', 'It took ____ years.')).toBe('203');
    expect(tidy('3,800', 'It took ____ years.')).toBe('3800');
    expect(tidy('Mr. T.', 'It was ____.')).toBe('Mr. T');
    expect(tidy('the', 'It was a ____.')).toBe('the'); // never down to nothing
  });
  it('shows every label in capitals', () => {
    let s = init(players(3), settings, 8, T0);
    for (let i = 0; i < 3; i++) s = must(s, i, { t: 'lie', text: ['aBc dEf', 'Ghi Jkl', 'mno pqr'][i]! });
    for (const a of publicView(s).answers) expect(a).toBe(a.toUpperCase());
  });
  it('refuses the truth with a typo or extra words, and only then', () => {
    const f = ask('The answer is a ____.', 'chocolate bar');
    for (const t of ['chocolate bar', 'Chocolate Bars!', 'choclate bar', 'a melted chocolate bar', 'CHOCOLATE-BAR']) expect(isTruth(f, t), t).toBe(true);
    for (const t of ['chocolate', 'bar of soap', 'candy floss']) expect(isTruth(f, t), t).toBe(false);
    expect(isTruth(ask('x ____', 'horse'), 'hores')).toBe(true);
    expect(isTruth(ask('x ____', 'horse'), 'house')).toBe(false); // refusing this would be a false hint
    expect(isTruth(ask('x ____', '116'), 'one hundred and sixteen')).toBe(true);
    expect(isTruth(ask('x ____', '116'), '115')).toBe(false);
  });
  it('a refusal is known to nobody else and changes nothing in the public view', () => {
    const s = init(players(4), settings, 7, T0);
    const t = must(s, 0, { t: 'lie', text: truthOf(s).a });
    expect(publicView(t)).toEqual(publicView(s));
    for (const i of [1, 2, 3]) expect(privateView(t, i)).toEqual(privateView(s, i));
    expect(JSON.stringify(privateView(t, 0))).not.toContain(truthOf(s).a); // not told what it matched either
  });
  it('the place of the truth and of each author is spread evenly', () => {
    const at = [0, 0, 0, 0, 0];
    const first = [0, 0, 0, 0];
    for (let seed = 0; seed < 1000; seed++) {
      const s = picking(4, seed);
      at[truthIdx(s)]!++;
      const a = s.answers[0]!;
      if (!a.truth) first[a.authors[0]!]!++;
    }
    for (const c of [...at, ...first]) expect(Math.abs(c - 200)).toBeLessThan(55);
  });
  it('nothing about truth or authors in any view until it is revealed, at any moment of the reveal', () => {
    let s = picking(5, 31);
    for (let i = 0; i < 5; i++) s = must(s, i, { t: 'pick', a: i < 2 ? truthIdx(s) : ansOf(s, (i + 1) % 5) });
    let now = T0;
    while (s.phase === 'reveal') {
      const p = publicView(s);
      const open = new Set(s.steps.slice(0, s.shown).flat());
      expect(p.reveals.map((r) => r.a).sort()).toEqual([...open].sort());
      expect(p.truth === null).toBe(!open.has(truthIdx(s)));
      expect(p.scores).toEqual([0, 0, 0, 0, 0]); // points would tell
      expect(p.delta).toBeNull();
      for (let i = 0; i < 5; i++) expect(Object.keys(privateView(s, i)!).sort()).toEqual(['half', 'lie', 'mine', 'pick', 'warn']);
      s = tick(s, (now += 10_000))!;
    }
  });
});

describe('big fat fib: borrowed fibs', () => {
  it('earn half, also when nothing was sent in time, and are never the best fib', () => {
    let s = init(players(3), settings, 12, T0);
    s = must(s, 0, { t: 'auto' });
    s = must(s, 1, { t: 'lie', text: 'zork' });
    expect(privateView(s, 0)!.half).toBe(true);
    expect(JSON.stringify(publicView(s))).not.toContain('half');
    s = tick(s, T0 + 70_000)!; // player 2 sent nothing
    expect(s.half).toEqual([true, false, true]);
    s = must(must(must(s, 0, { t: 'pick', a: ansOf(s, 2) }), 1, { t: 'pick', a: ansOf(s, 0) }), 2, { t: 'pick', a: ansOf(s, 0) });
    s = toResult(s);
    expect(s.scores).toEqual([2 * BORROWED_PTS, 0, BORROWED_PTS]);
    expect(publicView(s).reveals.find((r) => r.authors.includes(0))!.half).toEqual([0]);
    s = must(s, 0, { t: 'next' });
    expect(s.best).toBeNull();
  });
  it('a typed fib that equals a borrowed one: one label, each author paid by their own rate', () => {
    let s = init(players(4), settings, 12, T0);
    s = must(s, 0, { t: 'auto' });
    s = must(s, 1, { t: 'lie', text: s.lies[0]!.toLowerCase() });
    s = must(must(s, 2, { t: 'lie', text: 'zork' }), 3, { t: 'lie', text: 'wibble' });
    const a = ansOf(s, 0);
    expect(s.answers[a]!.authors).toEqual([0, 1]);
    for (const i of [0, 1]) expect(apply(s, i, { t: 'pick', a }, T0)).toBeNull();
    s = must(must(must(must(s, 2, { t: 'pick', a }), 3, { t: 'pick', a }), 0, { t: 'pick', a: ansOf(s, 2) }), 1, { t: 'pick', a: ansOf(s, 2) });
    s = toResult(s);
    expect(s.scores).toEqual([2 * BORROWED_PTS, 2 * FOOL_PTS, 2 * FOOL_PTS, 0]);
    s = must(s, 0, { t: 'next' });
    expect(s.best!.fooled).toBe(2);
  });
});

describe('big fat fib: somebody leaves', () => {
  const few = (s: BFState) => {
    expect(s.phase).toBe('over');
    const p = publicView(s);
    expect(parseView(JSON.parse(JSON.stringify({ pub: p, priv: null })))).not.toBeNull();
    const o = summary(p).outcome!;
    expect(o.title).toBe('The museum closed early');
    expect(o.text).toContain('Everybody else has left.');
    expect(tick(s, T0 + 10 ** 9)).toBeNull();
    return o;
  };
  it('writing: two can play on, one cannot; the unfinished round does not count', () => {
    let s = init(players(4), settings, 9, T0);
    s = must(s, 0, { t: 'lie', text: 'zork' });
    s = leave(leave(s, 3, T0)!, 2, T0)!;
    expect(s.phase).toBe('write');
    const o = few(leave(s, 1, T0)!);
    expect(o.winners).toEqual([]);
    expect(o.text).toBe('Everybody else has left.');
  });
  it('picking', () => {
    let s = picking(3, 9);
    s = must(s, 0, { t: 'pick', a: truthIdx(s) });
    s = leave(s, 2, T0)!;
    expect(s.phase).toBe('pick');
    expect(s.answers.length).toBe(4); // the fib of somebody who left stays on show
    s = leave(s, 1, T0)!;
    few(s);
    expect(s.scores).toEqual([0, 0, 0]);
    expect(publicView(s).reveals.length).toBe(4); // and everything is told in the end
  });
  it('reveal: the picks were in, so the round counts', () => {
    let s = picking(3, 9);
    for (let i = 0; i < 3; i++) s = must(s, i, { t: 'pick', a: i === 2 ? ansOf(s, 0) : truthIdx(s) });
    s = tick(s, T0 + 9_000)!;
    s = leave(s, 1, T0)!;
    expect(s.phase).toBe('reveal');
    s = leave(s, 2, T0)!;
    const o = few(s);
    expect(s.scores).toEqual([TRUTH_PTS + FOOL_PTS, TRUTH_PTS, 0]);
    expect(o.winners).toEqual([0]);
    expect(o.text).toContain('after 1 round.');
    expect(s.ended!.best!.text).toBe(lieFor(0));
  });
  it('result: the points are not added twice, and somebody who left does not win', () => {
    let s = picking(3, 9);
    for (let i = 0; i < 3; i++) s = must(s, i, { t: 'pick', a: i === 2 ? ansOf(s, 0) : truthIdx(s) });
    s = toResult(s);
    s = leave(leave(s, 0, T0)!, 1, T0)!;
    expect(few(s).winners).toEqual([]);
    expect(s.scores).toEqual([TRUTH_PTS + FOOL_PTS, TRUTH_PTS, 0]);
  });
  it('nobody who takes over or watches learns anything from it', () => {
    let s = init(players(4), settings, 9, T0);
    s = must(s, 1, { t: 'lie', text: 'secret zork' });
    s = leave(s, 1, T0)!;
    expect(JSON.stringify([publicView(s), privateView(s, 0), privateView(s, 2)])).not.toContain('secret zork');
  });
  it('absent players never stall the room: a whole match by the clock alone', () => {
    let s = init(players(12), { ...settings, rounds: 10 }, 77, T0);
    let now = T0;
    let steps = 0;
    while (s.phase !== 'over' && steps++ < 500) s = tick(s, (now += 100_000)) ?? s;
    expect(s.phase).toBe('over');
    expect(summary(publicView(s)).outcome!.winners).toEqual([]);
  });
});

describe('big fat fib: awards', () => {
  it('best fib: most victims, likes settle a tie; the sharpest eye counts found truths', () => {
    let s = picking(4, 6);
    s = must(must(must(must(s, 0, { t: 'pick', a: truthIdx(s) }), 1, { t: 'pick', a: ansOf(s, 0) }), 2, { t: 'pick', a: ansOf(s, 3) }), 3, { t: 'pick', a: truthIdx(s) });
    s = toResult(s);
    s = must(s, 1, { t: 'like', a: ansOf(s, 3) });
    s = must(s, 0, { t: 'next' });
    expect(s.best).toEqual({ prompt: BANK[s.qs[0]!]!.q, text: lieFor(3), authors: [3], fooled: 1, of: 3, likes: 1 });
    s = leave(leave(leave(s, 1, T0)!, 2, T0)!, 3, T0)!;
    expect(s.ended!.eye).toEqual({ seats: [0, 3], found: 1, of: 1 });
  });
});

describe('big fat fib bots', () => {
  const LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];
  it('cannot cheat: the same labels with another truth and other authors give the same pick', () => {
    for (let seed = 0; seed < 60; seed++) {
      const s = picking(5, seed);
      const me = 1;
      const mine = ansOf(s, me);
      const others = s.answers.map((_, i) => i).filter((i) => i !== mine);
      // Same texts in the same places, but the roles are passed on by one.
      const t: BFState = { ...s, answers: s.answers.map((a, i) => (i === mine ? a : { ...s.answers[others[(others.indexOf(i) + 1) % others.length]!]!, text: a.text })) };
      for (const lv of LEVELS) expect(engine.bot!(t, me, lv, makeRng(seed), T0)).toEqual(engine.bot!(s, me, lv, makeRng(seed), T0));
    }
  });
  it('never picks its own fib, and writes one that is accepted', () => {
    for (const lv of LEVELS) {
      let refused = 0;
      for (let seed = 0; seed < 300; seed++) {
        const s = init(players(3), { ...settings, adult: true }, seed, T0);
        const a = engine.bot!(s, 2, lv, makeRng(seed), T0) as { t: 'lie'; text: string };
        expect(parseAction(a)).toEqual(a);
        if (isTruth(truthOf(s), a.text)) refused++;
        const p = picking(3, seed);
        expect(apply(p, 2, engine.bot!(p, 2, lv, makeRng(seed), T0)!, T0)).not.toBeNull();
      }
      expect(refused).toBeLessThan(4); // very rarely; it then simply writes another
    }
  });
  it('a suspicious label is one that jokes or does not fit the sentence', () => {
    const q = 'The first webcam was pointed at a ____ in a lab.';
    expect(suspicion('COFFEE POT', q)).toBe(0);
    for (const t of ['MY UNCLE\'S SOCK', 'OLD SHOE', 'FOURTEEN ANGRY BEES', 'WEBCAM']) expect(suspicion(t, q), t).toBeGreaterThan(0.5);
    expect(suspicion('ZORK', 'It lasted ____ years.')).toBeGreaterThan(2);
  });

  /** Plays one match; `who[i]` decides for seat i: a bot level, or a "person" who writes an ordinary fib and has a rough hunch. */
  function play(who: (BotLevel | 'person')[], seed: number, rng: ReturnType<typeof makeRng>) {
    let s = init(players(who.length), settings, seed, T0);
    const found = who.map(() => 0);
    const fooled = who.map(() => 0);
    let now = T0;
    let guard = 0;
    while (s.phase !== 'over' && guard++ < 400) {
      if (s.phase === 'write' || s.phase === 'pick') {
        for (const i of summary(publicView(s)).toAct) {
          const w = who[i]!;
          const a: BFAction = w !== 'person' ? engine.bot!(s, i, w, rng, now)! : s.phase === 'write' ? { t: 'lie', text: rng.next() < 0.25 ? `${LIES[rng.int(12)]} thing` : fibBox(publicView(s).prompt)[rng.int(5)]! } : { t: 'pick', a: botPick({ pub: publicView(s), priv: privateView(s, i) }, rng.next() < 0.5 ? 'normal' : 'hard', rng) };
          s = apply(s, i, a, now) ?? s;
        }
      } else {
        if (s.phase === 'result') for (const r of publicView(s).reveals) for (const a of r.truth ? r.pickers : r.authors) (r.truth ? found : fooled)[a]! += r.truth ? 1 : r.pickers.length;
        s = tick(s, (now += 100_000))!;
      }
    }
    expect(s.phase).toBe('over');
    return { s, found, fooled };
  }

  it('the same table with an easy, a normal or a hard bot: better fibs and a better eye, but never perfect', () => {
    const MATCHES = 600;
    const res = Object.fromEntries(
      LEVELS.map((lv) => {
        const rng = makeRng(2027);
        let found = 0;
        let fooled = 0;
        for (let m = 0; m < MATCHES; m++) {
          const r = play(['person', 'person', 'person', lv], 500 + m, rng);
          found += r.found[3]!;
          fooled += r.fooled[3]!;
        }
        return [lv, { found: found / (MATCHES * 5), fooled: fooled / (MATCHES * 5) }];
      }),
    ) as Record<BotLevel, { found: number; fooled: number }>;
    if (process.env.BOTS) console.log(res);
    expect(res.normal.found).toBeGreaterThan(res.easy.found + 0.04);
    expect(res.hard.found).toBeGreaterThan(res.normal.found + 0.04);
    expect(res.hard.found).toBeLessThan(0.65); // fun, not perfect
    expect(res.normal.fooled).toBeGreaterThan(res.easy.fooled * 1.1);
    expect(res.hard.fooled).toBeGreaterThan(res.normal.fooled * 1.07);
  }, 30_000);

  it('one table with every level: the points follow the level, and nobody wins every time', () => {
    const MATCHES = 800;
    const rng = makeRng(7);
    const pts: Record<string, number> = { easy: 0, normal: 0, hard: 0 };
    const wins: Record<string, number> = { easy: 0, normal: 0, hard: 0 };
    for (let m = 0; m < MATCHES; m++) {
      const who = [0, 1, 2, 3].map((i) => (['person', ...LEVELS] as const)[(i + m) % 4]!); // everybody sits everywhere
      const { s } = play(who, 9000 + m, rng);
      who.forEach((w, i) => {
        if (w === 'person') return;
        pts[w]! += s.scores[i]! / MATCHES;
        if (s.scores[i] === Math.max(...s.scores)) wins[w]!++;
      });
    }
    if (process.env.BOTS) console.log(pts, wins);
    expect(pts.normal).toBeGreaterThan(pts.easy! * 1.1);
    expect(pts.hard).toBeGreaterThan(pts.normal! * 1.04);
    expect(wins.hard).toBeGreaterThan(wins.normal! * 1.08);
    expect(wins.normal).toBeGreaterThan(wins.easy! * 1.15);
    expect(wins.hard).toBeLessThan(MATCHES * 0.6);
    expect(wins.easy).toBeGreaterThan(MATCHES * 0.05);
  }, 30_000);
  it('fibs: hard ones are the most believable, easy ones often silly', () => {
    const box = ['a1', 'a2', 'a3', 'a4', 'a5'];
    const rng = makeRng(5);
    const of = (lv: BotLevel) => Array.from({ length: 400 }, (_, i) => botFib(box, i % 4, i % 5, lv, rng));
    expect(new Set(of('hard'))).toEqual(new Set(['a1', 'a2', 'a3']));
    expect(of('easy').filter((x) => !box.includes(x)).length).toBeGreaterThan(190);
    expect(of('normal').filter((x) => !box.includes(x)).length).toBeLessThan(130);
    expect(botPick({ pub: { ...publicView(picking(3, 1)), answers: [] }, priv: null }, 'hard', rng)).toBe(-1);
  });
});

describe('the table', () => {
  it('ties share a rank, and whoever left stands below everybody else without one', () => {
    const t = ranking([500, 3000, 1000, 1000, 9000], [false, false, false, false, true]);
    expect(t).toEqual([{ seat: 1, rank: 1 }, { seat: 2, rank: 2 }, { seat: 3, rank: 2 }, { seat: 0, rank: 4 }, { seat: 4, rank: null }]);
  });
});
