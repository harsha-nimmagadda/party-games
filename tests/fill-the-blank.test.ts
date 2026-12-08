import { describe, expect, it } from 'vitest';
import game from '../src/games/fill-the-blank';
import { ADULT_ANSWERS, ANSWERS, FAMILY_ANSWERS } from '../src/games/fill-the-blank/answers';
import { apply, HAND, init, JUDGE_MS, leave, parseAction, parseSettings, parseView, privateView, publicView, RESULT_MS, summary, tick, type FBAction, type FBSettings, type FBState } from '../src/games/fill-the-blank/engine';
import { ADULT_PROMPTS, blanksOf, FAMILY_PROMPTS, PROMPTS } from '../src/games/fill-the-blank/prompts';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings: FBSettings = { target: 5, timer: 60, blanks: 1, adult: false };
const T0 = 1_000_000;

function must(s: FBState, seat: number, a: FBAction, now = T0): FBState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const others = (s: FBState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => i !== s.judge && !s.gone[i]);
/** Every non-judge plays the first `need` cards of their hand. */
function playAll(s: FBState, now = T0): FBState {
  let t = s;
  for (const i of others(s)) {
    if (t.played[i]) continue;
    t = must(t, i, { t: 'play', cards: t.hands[i]!.slice(0, blanksOf(t.prompt)) }, now);
  }
  return t;
}

describe('content', () => {
  it('has the planned deck sizes, short unique cards, one or two blanks per prompt', () => {
    expect(FAMILY_PROMPTS.length).toBeGreaterThanOrEqual(100);
    expect(ADULT_PROMPTS.length).toBeGreaterThanOrEqual(40);
    expect(FAMILY_ANSWERS.length).toBeGreaterThanOrEqual(350);
    expect(ADULT_ANSWERS.length).toBeGreaterThanOrEqual(150);
    for (const list of [FAMILY_ANSWERS, ADULT_ANSWERS, FAMILY_PROMPTS, ADULT_PROMPTS]) expect(new Set(list.map((x) => x.toLowerCase())).size).toBe(list.length);
    expect(new Set([...FAMILY_ANSWERS, ...ADULT_ANSWERS].map((x) => x.toLowerCase())).size).toBe(ANSWERS.length);
    for (const a of ANSWERS) expect(a.length).toBeLessThanOrEqual(48);
    for (let i = 0; i < PROMPTS.length; i++) expect([1, 2]).toContain(blanksOf(i));
    expect(PROMPTS.some((_, i) => blanksOf(i) === 2)).toBe(true);
  });
});

describe('fill the blank rules', () => {
  it('deals seven distinct cards each, family cards only by default, and a family prompt', () => {
    for (const n of [3, 8, 16]) {
      const s = init(players(n), settings, 11, T0, 'online');
      const all = s.hands.flat();
      expect(s.hands.every((h) => h.length === HAND)).toBe(true);
      expect(new Set(all).size).toBe(all.length);
      expect(all.every((c) => c < FAMILY_ANSWERS.length)).toBe(true);
      expect(s.prompt).toBeLessThan(FAMILY_PROMPTS.length);
      expect(s.phase).toBe('submit');
    }
    const a = init(players(5), { ...settings, adult: true }, 3, T0, 'online');
    expect(a.pile.some((c) => c >= FAMILY_ANSWERS.length) || a.hands.flat().some((c) => c >= FAMILY_ANSWERS.length)).toBe(true);
  });

  it('the judge cannot play; cards must be in hand; no repeats; right count; blank cards limited', () => {
    const s = init(players(4), settings, 5, T0, 'online');
    const [a] = others(s);
    const need = blanksOf(s.prompt);
    expect(apply(s, s.judge, { t: 'play', cards: s.hands[s.judge]!.slice(0, need) }, T0)).toBeNull();
    const notMine = ANSWERS.map((_, i) => i).find((c) => !s.hands[a!]!.includes(c))!;
    expect(apply(s, a!, { t: 'play', cards: Array(need).fill(notMine) }, T0)).toBeNull();
    expect(apply(s, a!, { t: 'play', cards: [s.hands[a!]![0]!, s.hands[a!]![1]!, s.hands[a!]![2]!] as never }, T0)).toBeNull();
    if (need === 2) {
      expect(apply(s, a!, { t: 'play', cards: [s.hands[a!]![0]!, s.hands[a!]![0]!] }, T0)).toBeNull();
      expect(apply(s, a!, { t: 'play', cards: [s.hands[a!]![0]!] }, T0)).toBeNull();
      expect(apply(s, a!, { t: 'play', cards: ['x', 'y'] }, T0)).toBeNull(); // only one blank card
    }
    const none = { ...s, settings: { ...s.settings, blanks: 0 as const } };
    expect(apply(none, a!, { t: 'play', cards: Array(need).fill('hello') }, T0)).toBeNull();
    const ok = must(s, a!, { t: 'play', cards: need === 1 ? ['my own card'] : [s.hands[a!]![0]!, 'my own card'] });
    expect(ok.played[a!]).not.toBeNull();
    expect(apply(ok, a!, { t: 'play', cards: s.hands[a!]!.slice(0, need) }, T0)).toBeNull(); // once
  });

  it('judging starts when all are in; the pick scores, reveals authors and refills hands', () => {
    let s = init(players(5), settings, 9, T0, 'online');
    const ids = others(s);
    for (const i of ids.slice(0, -1)) s = must(s, i, { t: 'play', cards: s.hands[i]!.slice(0, blanksOf(s.prompt)) });
    expect(s.phase).toBe('submit');
    s = must(s, ids[ids.length - 1]!, { t: 'play', cards: s.hands[ids[ids.length - 1]!]!.slice(0, blanksOf(s.prompt)) });
    expect(s.phase).toBe('judge');
    expect(s.order!.slice().sort()).toEqual(ids.slice().sort());
    expect(apply(s, ids[0]!, { t: 'pick', index: 0 }, T0)).toBeNull(); // only the judge
    expect(apply(s, s.judge, { t: 'pick', index: 9 }, T0)).toBeNull();
    const judge = s.judge;
    const playedBefore = s.played.map((p) => p?.slice() ?? null);
    const t = must(s, judge, { t: 'pick', index: 2 });
    const winner = s.order![2]!;
    expect(t.phase).toBe('result');
    expect(t.scores[winner]).toBe(1);
    expect(t.result).toMatchObject({ winner, index: 2, reason: 'pick' });
    expect(publicView(t).authors).toEqual(s.order);
    for (const i of ids) {
      expect(t.hands[i]!.length).toBe(HAND);
      for (const c of playedBefore[i]!) if (typeof c === 'number') expect(t.hands[i]).not.toContain(c);
    }
    // Next round: the judge rotates to the next seat.
    const u = must(t, 3, { t: 'next' });
    expect(u.phase).toBe('submit');
    expect(u.judge).toBe((judge + 1) % 5);
    expect(u.round).toBe(2);
    expect(u.played.every((p) => p === null)).toBe(true);
    expect(tick(t, T0 + RESULT_MS)!.round).toBe(2);
  });

  it('submit timeout: judges whoever played; nobody played skips the round; judge timeout skips too', () => {
    let s = init(players(4), settings, 4, T0, 'online');
    const [a] = others(s);
    expect(tick(s, T0 + 59_000)).toBeNull();
    const none = tick(s, T0 + 60_000)!;
    expect(none.result).toMatchObject({ winner: null, reason: 'noSubs' });
    expect(none.scores.every((x) => x === 0)).toBe(true);
    s = must(s, a!, { t: 'play', cards: s.hands[a!]!.slice(0, blanksOf(s.prompt)) });
    const j = tick(s, T0 + 60_000)!;
    expect(j.phase).toBe('judge');
    expect(j.order).toEqual([a]);
    const idle = tick(j, T0 + 60_000 + JUDGE_MS)!;
    expect(idle.result).toMatchObject({ winner: null, reason: 'judgeIdle' });
    expect(idle.hands[a!]).toEqual(j.hands[a!]); // skipped round: nothing is spent
  });

  it('trade in: once per game, only before playing, never the judge', () => {
    const s = init(players(4), settings, 6, T0, 'online');
    const [a, b] = others(s);
    expect(apply(s, s.judge, { t: 'trade' }, T0)).toBeNull();
    const t = must(s, a!, { t: 'trade' });
    expect(t.hands[a!]!.length).toBe(HAND);
    expect(t.hands[a!]!.some((c) => s.hands[a!]!.includes(c))).toBe(false);
    expect(apply(t, a!, { t: 'trade' }, T0)).toBeNull();
    expect(t.traded[a!]).toBe(true);
    const p = must(s, b!, { t: 'play', cards: s.hands[b!]!.slice(0, blanksOf(s.prompt)) });
    expect(apply(p, b!, { t: 'trade' }, T0)).toBeNull();
  });

  it('the first player to the target wins and the match ends', () => {
    let s = init(players(3), { ...settings, target: 5 }, 2, T0, 'online');
    const target = s.settings.target;
    let guard = 0;
    while (s.phase !== 'over' && guard++ < 100) {
      if (s.phase === 'result') s = must(s, 0, { t: 'next' });
      s = playAll(s);
      // Always crown seat 1 when they played, otherwise index 0.
      const idx = Math.max(0, s.order!.indexOf(1));
      s = must(s, s.judge, { t: 'pick', index: idx });
    }
    expect(s.phase).toBe('over');
    expect(Math.max(...s.scores)).toBe(target);
    const pub = publicView(s);
    expect(summary(pub).outcome!.winners).toEqual(s.scores.map((v, i) => (v === target ? i : -1)).filter((i) => i >= 0));
    expect(privateView(s, 0)).toBeNull();
  });

  it('long games reshuffle the deck without duplicating cards in hands', () => {
    let s = init(players(16), { ...settings, target: 10 }, 21, T0, 'online');
    for (let r = 0; r < 30 && s.phase !== 'over'; r++) {
      s = playAll(s);
      s = must(s, s.judge, { t: 'pick', index: r % s.order!.length });
      if (s.phase === 'over') break;
      const all = s.hands.flat();
      expect(new Set(all).size).toBe(all.length);
      s = must(s, 0, { t: 'next' });
    }
  });

  it('leaving: the judge leaving skips the round; a missing player never stalls; <3 live ends it', () => {
    let s = init(players(5), settings, 8, T0, 'online');
    const [a, b] = others(s);
    s = must(s, a!, { t: 'play', cards: s.hands[a!]!.slice(0, blanksOf(s.prompt)) });
    const l = leave(s, b!, T0)!;
    expect(l.gone[b!]).toBe(true);
    for (const i of others(l)) if (i !== a) expect(l.played[i]).toBeNull();
    // Everyone else plays, the leaver is not waited for.
    const t = playAll(l);
    expect(t.phase).toBe('judge');
    expect(t.order).not.toContain(b);
    const jl = leave(s, s.judge, T0)!;
    expect(jl.result).toMatchObject({ winner: null, reason: 'judgeLeft' });
    expect(leave(s, s.judge, T0)).not.toBeNull();
    expect(leave(jl, s.judge, T0)).toBeNull();
    let u = init(players(3), settings, 1, T0, 'online');
    u = leave(u, 1, T0)!;
    expect(u.phase).toBe('over');
  });
});

describe('fill the blank views', () => {
  it('public view never leaks cards or authors while playing; judging shows content without authors', () => {
    let s = init(players(5), settings, 14, T0, 'online');
    const a = others(s)[0]!;
    s = must(s, a, { t: 'play', cards: blanksOf(s.prompt) === 1 ? ['SECRET-WRITING'] : [s.hands[a]![0]!, 'SECRET-WRITING'] });
    expect(JSON.stringify(publicView(s))).not.toContain('SECRET-WRITING');
    expect(publicView(s).subs).toBeNull();
    expect(publicView(s).submitted[a]).toBe(true);
    // Another seat's private view has neither my hand nor my text.
    const other = others(s)[1]!;
    const pv = JSON.stringify({ pub: publicView(s), priv: privateView(s, other) });
    expect(pv).not.toContain('SECRET-WRITING');
    expect(summary(publicView(s)).toAct).not.toContain(a);
    s = playAll(s);
    expect(s.phase).toBe('judge');
    const pub = publicView(s);
    expect(JSON.stringify(pub.subs)).toContain('SECRET-WRITING');
    expect(pub.authors).toBeNull();
    expect(pub.result).toBeNull();
    expect(summary(pub).toAct).toEqual([s.judge]);
    // The mine list for a custom card is a placeholder, not the text.
    expect(JSON.stringify(privateView(s, a))).not.toContain('SECRET-WRITING');
    // A hand is only in its owner's private view.
    const hand0 = s.hands[0]!;
    for (let seat = 1; seat < 5; seat++) expect(privateView(s, seat)!.hand).not.toEqual(hand0);
  });

  it('parseView round-trips and rejects junk', () => {
    let s = init(players(5), settings, 14, T0, 'online');
    for (const st of [s, (s = playAll(s)), must(s, s.judge, { t: 'pick', index: 0 })]) {
      for (const seat of [null, 0, 1]) {
        const v = { pub: publicView(st), priv: seat === null ? null : privateView(st, seat) };
        expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
      }
    }
    const good = () => JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, 0) }));
    const bad = (f: (v: any) => void) => {
      const v = good();
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'nope'));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.pub.judge = 9));
    bad((v) => (v.pub.prompt = 99999));
    bad((v) => (v.pub.scores = [1]));
    bad((v) => (v.pub.submitted = [true]));
    bad((v) => (v.pub.subs = [[99999]]));
    bad((v) => (v.pub.subs = [[]]));
    bad((v) => (v.pub.authors = [1, 2, 3, 4, 5, 6]));
    bad((v) => (v.pub.timer = { n: 1, limitMs: -5 }));
    bad((v) => (v.pub.result = { winner: 1, index: 0, reason: 'x' }));
    bad((v) => (v.priv = { hand: [1, 2, 3, 4, 5, 6, 7, 8], mine: null }));
    bad((v) => (v.priv = { hand: [99999], mine: null }));
    bad((v) => (v.priv = { hand: [], mine: [1, 2, 3] }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans text and rejects junk', () => {
    expect(parseAction({ t: 'play', cards: [3, '  hello\n  world  '] })).toEqual({ t: 'play', cards: [3, 'hello world'] });
    expect(parseAction({ t: 'play', cards: ['x'.repeat(200)] })).toEqual({ t: 'play', cards: ['x'.repeat(60)] });
    expect(parseAction({ t: 'pick', index: 3 })).toEqual({ t: 'pick', index: 3 });
    expect(parseAction({ t: 'trade' })).toEqual({ t: 'trade' });
    for (const x of [null, 5, {}, { t: 'nope' }, { t: 'play' }, { t: 'play', cards: [] }, { t: 'play', cards: [1, 2, 3] }, { t: 'play', cards: [99999] }, { t: 'play', cards: [-1] }, { t: 'play', cards: ['   '] }, { t: 'play', cards: [{}] }, { t: 'pick', index: -1 }, { t: 'pick' }, { t: 'pick', index: 1.5 }]) {
      expect(parseAction(x)).toBeNull();
    }
  });

  it('settings parse and game flags', () => {
    expect(parseSettings({ target: 99, timer: 'x', blanks: 5, adult: 'yes' })).toEqual(game.settings.defaults);
    expect(parseSettings({ target: 10, timer: 90, blanks: 2, adult: true })).toEqual({ target: 10, timer: 90, blanks: 2, adult: true });
    expect(game.settings.defaults.adult).toBe(false);
    expect(game.minPlayers).toBe(3);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBe(24);
    expect(game.passAndPlay).toBe(false);
    expect(game.engine.bot).toBeUndefined();
  });

  it('big-room budgets at 24 players: public <= 24 KB, private <= 300 bytes (worst-case custom text)', () => {
    let s = init(players(24), { ...settings, blanks: 2, target: 10 }, 33, T0, 'big');
    const long = 'é'.repeat(60);
    let t = s;
    for (const i of others(s)) t = must(t, i, { t: 'play', cards: Array(blanksOf(t.prompt)).fill(long) });
    expect(t.phase).toBe('judge');
    const states = [s, t, must(t, t.judge, { t: 'pick', index: 3 })];
    for (const st of states) {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 24; seat++) expect(jsonSize(privateView(st, seat))).toBeLessThanOrEqual(300);
    }
    s = states[1]!;
    expect(jsonSize(publicView(s))).toBeLessThan(20 * 1024);
  });
});

describe('fill the blank full matches (MatchRunner, manual mode)', () => {
  for (const [n, extra] of [[3, {}], [8, { blanks: 2 }], [16, { target: 5 }], [24, { adult: true }]] as [number, Partial<FBSettings>][]) {
    it(`${n} players`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { ...settings, ...extra }, { manual: true, now: () => clock, seed: n * 13, mode: n > 16 ? 'big' : 'online' });
      const st = () => r.state as FBState;
      let guard = 0;
      while (!r.over && guard++ < 1500) {
        const s = st();
        const sum = r.summary();
        for (const seat of [0, n - 1]) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        if (s.phase === 'submit') {
          const need = blanksOf(s.prompt);
          // Everyone plays; every third player writes a custom card, one player lets the timer run out.
          for (const seat of sum.toAct) {
            if (seat === n - 1 && s.round % 4 === 0) continue;
            const hand = s.hands[seat]!;
            const custom = seat % 3 === 0 && s.settings.blanks > 0;
            const cards = custom ? ['Custom ' + seat, ...(need === 2 ? [hand[0]!] : [])].slice(0, need) : hand.slice(0, need);
            expect(r.submit(seat, { t: 'play', cards })).toBe(true);
          }
          if (st().phase === 'submit') {
            clock += s.settings.timer * 1000;
            r.tick();
          }
        } else if (s.phase === 'judge') {
          expect(r.submit(s.judge, { t: 'pick', index: s.round % s.order!.length })).toBe(true);
        } else if (s.phase === 'result') {
          expect(r.submit(sum.toAct[0]!, { t: 'next' })).toBe(true);
        }
      }
      expect(r.over).toBe(true);
      const out = r.summary().outcome!;
      expect(out.winners.length).toBeGreaterThan(0);
      expect(Math.max(...st().scores)).toBe(st().settings.target);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
