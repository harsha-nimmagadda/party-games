import { describe, expect, it } from 'vitest';
import game from '../src/games/punchline-duel';
import { apply, init, leave, parseAction, parseView, privateView, publicView, summary, tick, type PDAction, type PDState } from '../src/games/punchline-duel/engine';
import { ADULT, FAMILY, PROMPTS, STARTERS } from '../src/games/punchline-duel/prompts';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings = { writeSec: 60 as const, voteSec: 15 as const, adult: false };
const T0 = 1_000_000;

function must(s: PDState, seat: number, a: PDAction, now = T0): PDState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}

/** Everyone writes everything. Returns the state in the first vote (or beyond). */
function writeAll(s: PDState, now = T0): PDState {
  for (let d = 0; d < s.duels.length; d++) {
    const duel = s.duels[d]!;
    const cur = s.duels[d]!;
    if (cur.ans[0] === null) s = must(s, duel.a, { t: 'answer', d, text: `A${d}` }, now);
    if (s.phase === 'write' && s.duels[d]!.ans[1] === null) s = must(s, duel.b, { t: 'answer', d, text: `B${d}` }, now);
  }
  return s;
}

const eligible = (s: PDState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i] && i !== s.duels[s.cur]!.a && i !== s.duels[s.cur]!.b);

describe('punchline duel content', () => {
  it('has a big original prompt bank', () => {
    expect(FAMILY.length).toBeGreaterThanOrEqual(240);
    expect(ADULT.length).toBeGreaterThanOrEqual(75);
    expect(new Set(PROMPTS).size).toBe(PROMPTS.length);
    for (const p of PROMPTS) expect(p.length).toBeLessThanOrEqual(90);
    for (const x of STARTERS) expect(x.length).toBeLessThan(40);
  });
});

describe('punchline duel rules', () => {
  it('pairs: every prompt has two different authors, everyone gets two prompts; round 2 avoids repeats', () => {
    for (const n of [3, 4, 5, 8, 10, 14]) {
      const c = Math.min(n, 10);
      for (const seed of [1, 2, 3]) {
        let s = init(players(n), settings, seed, T0);
        expect(s.duels.length).toBe(c);
        const count = (st: PDState) => {
          const per = Array<number>(n).fill(0);
          for (const d of st.duels) {
            expect(d.a).not.toBe(d.b);
            per[d.a]!++;
            per[d.b]!++;
          }
          for (let i = 0; i < n; i++) expect(per[i]).toBe(i < c ? 2 : 0);
        };
        count(s);
        expect(new Set(s.duels.map((d) => d.prompt)).size).toBe(c);
        const first = new Set(s.duels.map((d) => `${Math.min(d.a, d.b)}-${Math.max(d.a, d.b)}`));
        let now = T0;
        while (s.round === 1) s = tick(s, (now += 100_000))!; // everything times out: all duels skipped
        expect(s.round).toBe(2);
        count(s);
        if (c >= 5) for (const d of s.duels) expect(first.has(`${Math.min(d.a, d.b)}-${Math.max(d.a, d.b)}`)).toBe(false);
      }
    }
  });

  it('only contestants write; only non-authors vote; one vote each', () => {
    let s = init(players(12), settings, 5, T0);
    expect(s.c).toBe(10);
    const d0 = s.duels[0]!;
    expect(apply(s, 11, { t: 'answer', d: 0, text: 'hi' }, T0)).toBeNull(); // audience
    const stranger = [...Array(10).keys()].find((i) => i !== d0.a && i !== d0.b)!;
    expect(apply(s, stranger, { t: 'answer', d: 0, text: 'hi' }, T0)).toBeNull();
    s = must(s, d0.a, { t: 'answer', d: 0, text: 'first' });
    expect(apply(s, d0.a, { t: 'answer', d: 0, text: 'again' }, T0)).toBeNull();
    expect(apply(s, 0, { t: 'vote', side: 0 }, T0)).toBeNull(); // not voting yet
    s = writeAll(s);
    expect(s.phase).toBe('vote');
    const d = s.duels[s.cur]!;
    expect(apply(s, d.a, { t: 'vote', side: 0 }, T0)).toBeNull();
    expect(apply(s, d.b, { t: 'vote', side: 1 }, T0)).toBeNull();
    const first = eligible(s)[0]!;
    s = must(s, first, { t: 'vote', side: 1 });
    expect(apply(s, first, { t: 'vote', side: 0 }, T0)).toBeNull(); // one vote each
    expect(apply(s, 11, { t: 'vote', side: 0 }, T0)).not.toBeNull(); // audience may vote
  });

  it('scores a duel: share of votes x 1000 (round 1), sweep bonus, audience block', () => {
    let s = writeAll(init(players(6), settings, 7, T0));
    const d = s.duels[s.cur]!;
    const el = eligible(s); // 4 voters
    s = must(s, el[0]!, { t: 'vote', side: 0 });
    s = must(s, el[1]!, { t: 'vote', side: 0 });
    s = must(s, el[2]!, { t: 'vote', side: 0 });
    s = must(s, el[3]!, { t: 'vote', side: 1 });
    expect(s.phase).toBe('reveal');
    expect(s.res).toMatchObject({ pts: [750, 250], cv: [3, 1], sweep: false });
    expect(s.scores[d.a]).toBe(750);
    expect(s.delta[d.b]).toBe(250);
    // sweep
    let t = writeAll(init(players(6), settings, 7, T0));
    for (const v of eligible(t)) t = must(t, v, { t: 'vote', side: 1 });
    expect(t.res).toMatchObject({ sweep: true, pts: [0, 1250] });
    // audience block: 11 players, contestants 0..9
    let u = writeAll(init(players(11), settings, 3, T0));
    const dd = u.duels[u.cur]!;
    const cs = eligible(u).filter((i) => i < 10);
    for (const v of cs) u = must(u, v, { t: 'vote', side: 0 }); // all contestants side 0
    u = must(u, 10, { t: 'vote', side: 1 }); // the audience disagrees
    expect(u.res).toMatchObject({ pts: [900, 100], sweep: false, av: [0, 1] });
    expect(u.scores[dd.a]).toBe(900);
  });

  it('round 2 doubles the pot; unanswered duels are forfeits / skipped', () => {
    let s = init(players(4), settings, 9, T0);
    // Round 1: nobody answers duel 0 and 1, one side answers duel 2, all of 3.
    const ds = s.duels;
    s = must(s, ds[2]!.a, { t: 'answer', d: 2, text: 'only me' });
    s = must(s, ds[3]!.a, { t: 'answer', d: 3, text: 'x' });
    s = must(s, ds[3]!.b, { t: 'answer', d: 3, text: 'y' });
    s = tick(s, T0 + 60_000)!;
    // duel 0, 1 skipped, duel 2 is a forfeit reveal
    expect(s.phase).toBe('reveal');
    expect(s.cur).toBe(2);
    expect(s.res).toMatchObject({ forfeit: true, pts: [1000, 0] });
    expect(publicView(s).answers).toEqual(['only me', null]);
    s = must(s, 0, { t: 'next' }, T0 + 70_000);
    expect(s.cur).toBe(3);
    expect(s.phase).toBe('vote');
    // Jump to round 2 by timeouts.
    let now = T0 + 70_000;
    while (s.round === 1) {
      now += 30_000;
      s = tick(s, now)!;
    }
    s = writeAll(s, now);
    for (const v of eligible(s)) s = must(s, v, { t: 'vote', side: 0 }, now);
    expect(s.res!.sweep).toBe(true);
    expect(Math.max(...s.res!.pts)).toBe(2000 + 500);
  });

  it('next is ignored for a moment (no accidental skips) then moves on', () => {
    let s = writeAll(init(players(4), settings, 2, T0));
    for (const v of eligible(s)) s = must(s, v, { t: 'vote', side: 0 });
    expect(apply(s, 0, { t: 'next' }, T0 + 100)).toBeNull();
    expect(apply(s, 0, { t: 'next' }, T0 + 5000)).not.toBeNull();
    expect(tick(s, T0 + 100)).toBeNull();
    expect(tick(s, T0 + 20_000)).not.toBeNull();
  });

  it('final: up to 3 picks, never your own, 300 per pick, audience block', () => {
    let s = init(players(11), settings, 11, T0);
    let now = T0;
    while (s.round < 3) {
      s = writeAll(s, now);
      while (s.round < 3 && s.phase !== 'write') {
        now += 40_000;
        s = tick(s, now)!;
      }
      if (s.round < 3 && s.phase === 'write') s = tick(s, (now += 100_000))!;
    }
    expect(s.round).toBe(3);
    expect(s.phase).toBe('write');
    for (let i = 0; i < 10; i++) s = must(s, i, { t: 'fanswer', text: `F${i}` }, now);
    expect(apply(s, 0, { t: 'fanswer', text: 'again' }, now)).toBeNull();
    expect(s.phase).toBe('vote');
    expect(s.forder.length).toBe(10);
    const own0 = s.forder.indexOf(0);
    expect(apply(s, 0, { t: 'fvote', picks: [own0] }, now)).toBeNull();
    expect(apply(s, 0, { t: 'fvote', picks: [] }, now)).toBeNull();
    expect(apply(s, 0, { t: 'fvote', picks: [1, 1] }, now)).toBeNull();
    expect(apply(s, 0, { t: 'fvote', picks: [1, 2, 3, 4] }, now)).toBeNull();
    // Everyone (10 contestants) picks display index 0 (not own) or 1; the audience picks index 0.
    for (let i = 0; i < 10; i++) {
      const pick = s.forder.indexOf(i) === 0 ? 1 : 0;
      s = must(s, i, { t: 'fvote', picks: [pick] }, now);
    }
    expect(s.phase).toBe('vote');
    s = must(s, 10, { t: 'fvote', picks: [0] }, now);
    expect(s.phase).toBe('reveal');
    const f = s.fres!;
    expect(f.cv[0]).toBe(9);
    expect(f.cv[1]).toBe(1);
    expect(f.av[0]).toBe(1);
    expect(f.pts[0]).toBe(Math.round((9 * 300 + 0.1 * 10 * 300) / 10) * 10);
    expect(s.scores[f.author[0]!]! >= f.pts[0]!).toBe(true);
    s = must(s, 3, { t: 'next' }, now + 5000);
    expect(s.phase).toBe('over');
    const sum = summary(publicView(s));
    expect(sum.outcome!.winners).toEqual([f.author[0]]);
  });

  it('leave(): a gone writer does not stall; a gone voter does not stall; everyone gone ends it', () => {
    let s = init(players(4), settings, 4, T0);
    for (let i = 0; i < 3; i++) s = leave(s, i, T0) ?? s;
    expect(s.phase).toBe('over'); // < 2 contestants left
    s = init(players(5), settings, 4, T0);
    const d0 = s.duels[0]!;
    s = writeAll(s);
    const el = eligible(s);
    for (const v of el.slice(0, -1)) s = must(s, v, { t: 'vote', side: 0 });
    expect(s.phase).toBe('vote');
    s = leave(s, el[el.length - 1]!, T0)!;
    expect(s.phase).toBe('reveal');
    expect(d0).toBeTruthy();
    // a writer leaves: round moves on when the others are done
    let t = init(players(5), settings, 8, T0);
    for (let d = 0; d < t.duels.length; d++) {
      const du = t.duels[d]!;
      if (du.a !== 0) t = must(t, du.a, { t: 'answer', d, text: 'a' });
      if (du.b !== 0) t = must(t, du.b, { t: 'answer', d, text: 'b' });
    }
    expect(t.phase).toBe('write');
    t = leave(t, 0, T0)!;
    expect(t.phase).not.toBe('write');
  });
});

describe('punchline duel anonymity and views', () => {
  it('public view hides authors until the reveal; flags do not single out the authors', () => {
    let s = writeAll(init(players(8), settings, 12, T0));
    const d = s.duels[s.cur]!;
    const el = eligible(s);
    s = must(s, el[0]!, { t: 'vote', side: 0 });
    const pub = publicView(s);
    expect(pub.res).toBeNull();
    expect(pub.fres).toBeNull();
    const j = JSON.stringify(pub);
    expect(j).not.toContain('authors');
    expect(pub.voted).toBe(1);
    expect(pub.need).toBe(6);
    expect(pub.answers).toEqual([s.duels[s.cur]!.ans[0], s.duels[s.cur]!.ans[1]]);
    expect(pub.done.every((x) => !x)).toBe(true);
    // the shell's toAct lists everyone (authors are not singled out)
    expect(summary(pub).toAct.length).toBe(8);
    expect(privateView(s, d.a)).toMatchObject({ k: 'v', author: true });
    expect(privateView(s, el[0]!)).toMatchObject({ k: 'v', author: false, pick: 0 });
    // after the reveal the authors are public
    for (const v of el.slice(1)) s = must(s, v, { t: 'vote', side: 0 });
    expect(publicView(s).res!.authors.slice().sort()).toEqual([d.a, d.b].sort());
  });

  it('writing: a seat sees only its own prompts; the public view has no prompt or answer', () => {
    let s = init(players(6), settings, 21, T0);
    const d = s.duels.findIndex((x) => x.a === 0 || x.b === 0);
    s = must(s, s.duels[d]!.a === 0 ? 0 : 0, { t: 'answer', d, text: 'secret zero' });
    const pub = publicView(s);
    expect(pub.prompt).toBeNull();
    expect(pub.answers).toBeNull();
    expect(JSON.stringify(pub)).not.toContain('secret zero');
    const mine = privateView(s, 0) as { k: 'w'; w: { d: number; p: number; x: number }[] };
    expect(mine.w.length).toBe(2);
    expect(mine.w.filter((e) => e.x === 1).length).toBe(1);
    for (let seat = 1; seat < 6; seat++) {
      const view = JSON.stringify({ pub, priv: privateView(s, seat) });
      expect(view).not.toContain('secret zero');
    }
    expect(privateView(s, 99)).toBeNull();
    expect(game.engine.privateView(s, 0)).toEqual(mine);
  });

  it('parseView round-trips and rejects junk', () => {
    let s = writeAll(init(players(6), settings, 5, T0));
    const check = (st: PDState) => {
      for (const seat of [null, 0, 1, 5]) {
        const v = { pub: publicView(st), priv: seat === null ? null : privateView(st, seat) };
        expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
      }
    };
    check(s);
    for (const v of eligible(s)) s = must(s, v, { t: 'vote', side: 0 });
    check(s);
    const good = () => JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, 0) }));
    const bad = (f: (v: any) => void) => {
      const v = good();
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.scores = [1]));
    bad((v) => (v.pub.phase = 'zzz'));
    bad((v) => (v.pub.prompt = 99999));
    bad((v) => (v.pub.res.authors = [9, 0]));
    bad((v) => (v.pub.res.pts = ['x', 1]));
    bad((v) => (v.pub.answers = [1, 2]));
    bad((v) => (v.pub.answers = Array(11).fill('a')));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.priv = { k: 'w', w: [{ d: 99, p: 0, x: 0 }] }));
    bad((v) => (v.priv = { k: 'q' }));
    bad((v) => (v.priv = { k: 'f', own: 0, picks: [1, 2, 3, 4] }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans and rejects', () => {
    expect(parseAction({ t: 'answer', d: 1, text: '  hello \n world ' })).toEqual({ t: 'answer', d: 1, text: 'hello world' });
    expect((parseAction({ t: 'fanswer', text: 'x'.repeat(200) }) as { text: string }).text.length).toBe(60);
    expect(parseAction({ t: 'vote', side: 1 })).toEqual({ t: 'vote', side: 1 });
    expect(parseAction({ t: 'fvote', picks: [0, 3] })).toEqual({ t: 'fvote', picks: [0, 3] });
    expect(parseAction({ t: 'next' })).toEqual({ t: 'next' });
    for (const x of [null, 3, {}, { t: 'nope' }, { t: 'answer', d: 1, text: '   ' }, { t: 'answer', d: 11, text: 'x' }, { t: 'answer', text: 'x' }, { t: 'fanswer', text: 5 }, { t: 'vote', side: 2 }, { t: 'fvote', picks: [] }, { t: 'fvote', picks: [1, 1] }, { t: 'fvote', picks: [1, 2, 3, 4] }, { t: 'fvote', picks: [-1] }, { t: 'fvote', picks: 'a' }]) {
      expect(parseAction(x)).toBeNull();
    }
  });

  it('adult setting controls the prompt pool', () => {
    let adultSeen = false;
    for (let seed = 1; seed < 40; seed++) {
      const fam = init(players(10), { ...settings, adult: false }, seed, T0);
      for (const d of fam.duels) expect(d.prompt).toBeLessThan(FAMILY.length);
      const ad = init(players(10), { ...settings, adult: true }, seed, T0);
      if (ad.duels.some((d) => d.prompt >= FAMILY.length)) adultSeen = true;
    }
    expect(adultSeen).toBe(true);
  });

  it('game definition flags and settings', () => {
    expect(game.minPlayers).toBe(3);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBe(100);
    expect(game.passAndPlay).toBe(false);
    expect(game.engine.bot).toBeUndefined();
    expect(game.settings.parse({ writeSec: 1, voteSec: 'x', adult: 'yes' })).toEqual(game.settings.defaults);
    expect(game.settings.parse(null)).toEqual(game.settings.defaults);
    expect(game.rules.length).toBeGreaterThanOrEqual(4);
  });
});

describe('punchline duel size budgets', () => {
  it('100 players: public view <= 24 KB, private views <= 300 bytes, in every phase', () => {
    let s = init(players(100), settings, 77, T0);
    const states: PDState[] = [s];
    s = writeAll(s);
    states.push(s);
    for (const v of eligible(s)) s = must(s, v, { t: 'vote', side: v % 2 === 0 ? 0 : 1 });
    states.push(s); // reveal with 98 voters
    let now = T0;
    while (s.round < 3) {
      now += 100_000;
      s = tick(s, now) ?? s;
      if (s.phase === 'write' && s.round < 3) s = writeAll(s, now);
    }
    states.push(s);
    for (let i = 0; i < 10; i++) s = must(s, i, { t: 'fanswer', text: 'x'.repeat(60) }, now);
    states.push(s);
    for (let i = 0; i < 100; i++) s = must(s, i, { t: 'fvote', picks: [(s.forder.indexOf(i) + 1) % 10, (s.forder.indexOf(i) + 2) % 10, (s.forder.indexOf(i) + 3) % 10].filter((p) => p !== s.forder.indexOf(i)) }, now);
    states.push(s);
    s = must(s, 0, { t: 'next' }, now + 10_000);
    states.push(s);
    for (const st of states) {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 100; seat++) expect(jsonSize(privateView(st, seat))).toBeLessThanOrEqual(300);
    }
    // Long answers in a voting duel stay small too.
    expect(Math.max(...states.map((x) => jsonSize(publicView(x))))).toBeLessThan(12 * 1024);
  });
});

/** Scripted human actions through the MatchRunner. */
function playMatch(n: number, seed: number, adult = false): { runner: MatchRunner<PDState>; guard: number } {
  let clock = T0;
  const r = new MatchRunner(game, players(n), { ...settings, adult }, { manual: true, now: () => clock, seed });
  const st = () => r.state as PDState;
  let guard = 0;
  while (!r.over && guard++ < 2000) {
    const s = st();
    const sum = r.summary();
    for (const seat of [0, n - 1]) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat)))), JSON.stringify(r.view(seat))).not.toBeNull();
    if (s.phase === 'write') {
      // Contestants answer; every third duel is left half empty to exercise "(no answer)".
      for (let i = 0; i < s.c; i++) {
        const pv = r.priv(i) as { k: string; w?: { d: number; x: number }[] } | null;
        if (s.round === 3) r.submit(i, { t: 'fanswer', text: `final ${i}` });
        else for (const e of pv?.w ?? []) if (e.x === 0 && (e.d + i) % 7 !== 0) r.submit(i, { t: 'answer', d: e.d, text: `ans ${i}/${e.d}` });
      }
      if (st().phase === 'write') {
        clock += 200_000;
        r.tick();
      }
    } else if (s.phase === 'vote') {
      if (s.round < 3) for (const seat of sum.toAct) r.submit(seat, { t: 'vote', side: (seat + s.cur) % 2 === 0 ? 0 : 1 });
      else for (const seat of sum.toAct) r.submit(seat, { t: 'fvote', picks: [(s.forder.indexOf(seat) + 1) % s.forder.length] });
      if (st().phase === 'vote') {
        clock += 100_000;
        r.tick();
      }
    } else if (s.phase === 'reveal') {
      clock += 3000;
      r.submit(0, { t: 'next' });
    }
  }
  return { runner: r, guard };
}

describe('punchline duel full matches (MatchRunner, manual mode)', () => {
  for (const [n, adult] of [[3, false], [4, true], [7, false], [10, false], [13, false], [16, true], [100, false]] as [number, boolean][]) {
    it(`${n} players`, () => {
      const { runner: r } = playMatch(n, n * 31 + 1, adult);
      expect(r.over).toBe(true);
      const s = r.state as PDState;
      const out = r.summary().outcome!;
      expect(out.winners.length).toBeGreaterThan(0);
      for (const w of out.winners) expect(w).toBeLessThan(s.c);
      expect(s.scores.some((x) => x > 0)).toBe(true);
      for (let i = s.c; i < n; i++) expect(s.scores[i]).toBe(0); // the audience scores nothing
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      // Everything is revealed in the end: the final reveal carries the authors.
      const pub = publicView(s);
      expect(pub.fres?.author.length).toBeGreaterThan(0);
      r.stop();
    });
  }
});
