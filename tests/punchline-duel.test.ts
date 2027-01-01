import { describe, expect, it } from 'vitest';
import { nameList, percents, plural } from '../src/games/_reveal/votes';
import { longestWord } from '../src/games/_reveal/fit';
import { Staging } from '../src/games/_reveal/staging';
import game from '../src/games/punchline-duel';
import { apply, finalPlayMs, init, leave, maxPicks, parseAction, parseView, privateView, PLAY_MS, publicView, SOLO_PLAY_MS, summary, SWEEP_EXTRA_MS, tick, type PDAction, type PDState } from '../src/games/punchline-duel/engine';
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

/** The action that answers duel `d`. */
const ans = (s: PDState, d: number, text: string): PDAction => ({ t: 'answer', p: s.duels[d]!.prompt, text });
/** A vote in the duel on stage. */
const vote = (s: PDState, side: 0 | 1): PDAction => ({ t: 'vote', p: s.duels[s.cur]!.prompt, side });

/** Everyone writes everything. Returns the state in the first vote (or beyond). */
function writeAll(s: PDState, now = T0): PDState {
  for (let d = 0; d < s.duels.length && s.phase === 'write'; d++) {
    const duel = s.duels[d]!;
    if (!s.gone[duel.a] && s.duels[d]!.ans[0] === null) s = must(s, duel.a, ans(s, d, `A${d}`), now);
    if (s.phase === 'write' && !s.gone[duel.b] && s.duels[d]!.ans[1] === null) s = must(s, duel.b, ans(s, d, `B${d}`), now);
  }
  return s;
}

/** Lets every clock run out until `stop` says so. */
function runOut(s: PDState, now: number, stop: (s: PDState) => boolean): [PDState, number] {
  for (let i = 0; i < 200 && !stop(s); i++) s = tick(s, (now += 200_000)) ?? s;
  expect(stop(s)).toBe(true);
  return [s, now];
}

/** A state in the final's writing phase with nothing scored so far. */
const toFinal = (n: number, seed = 11): [PDState, number] => runOut(init(players(n), settings, seed, T0), T0, (s) => s.round === 3);

const eligible = (s: PDState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.gone[i] && i !== s.duels[s.cur]!.a && i !== s.duels[s.cur]!.b);

describe('punchline duel content', () => {
  it('has a big original prompt bank: short, no doubles, no repeats in the longest match', () => {
    expect(FAMILY.length).toBeGreaterThanOrEqual(240);
    expect(ADULT.length).toBeGreaterThanOrEqual(75);
    expect(new Set(PROMPTS.map((p) => p.toLowerCase().replace(/[^a-z]/g, ''))).size).toBe(PROMPTS.length);
    for (const p of PROMPTS) expect(p.length, p).toBeLessThanOrEqual(80);
    for (const p of PROMPTS) expect(longestWord(p), p).toBeLessThanOrEqual(16);
    for (const x of STARTERS) expect(x.length).toBeLessThan(40);
    for (let seed = 1; seed < 30; seed++) {
      const [s] = runOut(init(players(16), settings, seed, T0), T0, (x) => x.round === 3);
      expect(s.used.length).toBe(21);
      expect(new Set(s.used).size).toBe(21);
    }
  });
});

describe('reveal kit', () => {
  it('percents always sum to 100', () => {
    expect(percents([3, 1])).toEqual([75, 25]);
    expect(percents([0, 0])).toEqual([0, 0]);
    for (const w of [[1, 1, 1], [1, 2, 4, 6], [5], [0.6, 2.4, 1]]) expect(percents(w).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('words', () => {
    expect(nameList([])).toBe('');
    expect(nameList(['A'])).toBe('A');
    expect(nameList(['A', 'B', 'C'])).toBe('A, B and C');
    expect(plural(1, 'vote')).toBe('1 vote');
    expect(plural(0, 'vote')).toBe('0 votes');
  });
  it('staging: once per key, in order, skip shows the rest, stop forgets it', () => {
    const log: string[] = [];
    const st = new Staging();
    const steps = () => [
      { at: 2, run: (q: boolean) => log.push(`b${q}`) },
      { at: 1, run: (q: boolean) => log.push(`a${q}`) },
    ];
    st.play('x', steps(), () => log.push('end'));
    expect(st.running).toBe(true);
    st.skip();
    expect(log).toEqual(['atrue', 'btrue', 'end']);
    st.play('x', steps());
    st.skip();
    expect(log.length).toBe(3);
    st.play('y', steps(), () => log.push('end'));
    st.stop();
    st.skip();
    expect(log.length).toBe(3);
    st.play('z', steps(), undefined, { instant: true });
    expect(log.slice(3)).toEqual(['atrue', 'btrue']);
    expect(st.running).toBe(false);
  });
});

describe('punchline duel rules', () => {
  it('pairs: every prompt has two different authors, everyone gets two prompts; round 2 avoids repeats', () => {
    for (const n of [3, 4, 5, 8, 10, 14]) {
      const c = Math.min(n, 10);
      for (const seed of [1, 2, 3]) {
        let s = init(players(n), settings, seed, T0);
        const count = (st: PDState) => {
          expect(st.duels.length).toBe(c);
          const per = Array<number>(n).fill(0);
          for (const d of st.duels) {
            expect(d.a).not.toBe(d.b);
            per[d.a]!++;
            per[d.b]!++;
          }
          for (let i = 0; i < n; i++) expect(per[i]).toBe(i < c ? 2 : 0);
        };
        count(s);
        const key = (d: { a: number; b: number }) => `${Math.min(d.a, d.b)}-${Math.max(d.a, d.b)}`;
        const first = new Set(s.duels.map(key));
        [s] = runOut(s, T0, (x) => x.round === 2);
        count(s);
        if (c >= 5) for (const d of s.duels) expect(first.has(key(d))).toBe(false);
      }
    }
  });

  it('only players write; only non-authors vote; one vote each; late actions never hit another duel', () => {
    let s = init(players(12), settings, 5, T0);
    expect(s.c).toBe(10);
    const d0 = s.duels[0]!;
    expect(apply(s, 11, ans(s, 0, 'hi'), T0)).toBeNull(); // audience
    const stranger = [...Array(10).keys()].find((i) => i !== d0.a && i !== d0.b)!;
    expect(apply(s, stranger, ans(s, 0, 'hi'), T0)).toBeNull();
    s = must(s, d0.a, ans(s, 0, 'first'));
    expect(apply(s, d0.a, ans(s, 0, 'again'), T0)).toBeNull();
    expect(apply(s, 0, { t: 'vote', p: d0.prompt, side: 0 }, T0)).toBeNull(); // not voting yet
    s = writeAll(s);
    expect(s.phase).toBe('vote');
    const d = s.duels[s.cur]!;
    expect(apply(s, d.a, vote(s, 0), T0)).toBeNull();
    expect(apply(s, d.b, vote(s, 1), T0)).toBeNull();
    const first = eligible(s)[0]!;
    expect(apply(s, first, { t: 'vote', p: s.duels[1]!.prompt, side: 1 }, T0)).toBeNull(); // meant for another duel
    s = must(s, first, vote(s, 1));
    expect(apply(s, first, vote(s, 0), T0)).toBeNull(); // one vote each
    expect(apply(s, 11, vote(s, 0), T0)).not.toBeNull(); // audience may vote
  });

  /** Plays the first duel of a fresh match with these votes ([player votes left, right], [audience votes left, right]). */
  function duel(n: number, cv: [number, number], av: [number, number] = [0, 0]): PDState {
    let s = writeAll(init(players(n), settings, 7, T0));
    const el = eligible(s);
    const ps = el.filter((i) => i < s.c);
    const as = el.filter((i) => i >= s.c);
    const go = (who: number[], [l, r]: [number, number]) => who.slice(0, l + r).forEach((v, i) => (s = must(s, v, vote(s, i < l ? 0 : 1))));
    go(ps, cv);
    go(as, av);
    return s.phase === 'vote' ? tick(s, T0 + 100_000)! : s;
  }

  it('a duel: the votes share the pot, a sweep adds 250', () => {
    let s = duel(6, [3, 1]);
    expect(s.res).toMatchObject({ pts: [750, 250], pct: [75, 25], cv: [3, 1], sweep: false, house: false });
    const d = s.duels[0]!;
    expect(s.scores[d.a]).toBe(750);
    expect(s.delta[d.b]).toBe(250);
    s = duel(6, [0, 4]);
    expect(s.res).toMatchObject({ sweep: true, pts: [0, 1250] });
  });

  it('few voters: the house adds a vote to each side; no votes at all is a split', () => {
    expect(duel(3, [1, 0]).res).toMatchObject({ pts: [670, 330], pct: [67, 33], house: true, sweep: false });
    expect(duel(3, [0, 0]).res).toMatchObject({ pts: [500, 500], pct: [50, 50], house: true, sweep: false });
    expect(duel(4, [1, 1]).res).toMatchObject({ pts: [500, 500], house: true });
    expect(duel(4, [0, 2]).res).toMatchObject({ pts: [250, 1000], house: true, sweep: true }); // 750 + 250
    expect(duel(5, [3, 0]).res).toMatchObject({ pts: [1250, 0], house: false, sweep: true });
    expect(duel(100, [0, 0]).res).toMatchObject({ pts: [500, 500] });
  });

  it('audience: full votes up to three, then three votes together', () => {
    expect(duel(13, [4, 4], [3, 0]).res).toMatchObject({ pts: [640, 360], av: [3, 0] }); // 7 : 4
    expect(duel(40, [4, 4], [30, 0]).res).toMatchObject({ pts: [640, 360], av: [30, 0] }); // still 7 : 4
    expect(duel(40, [8, 0], [0, 30]).res).toMatchObject({ pts: [730, 270], sweep: false }); // 8 : 3
    expect(duel(40, [1, 0], [0, 30]).res).toMatchObject({ pts: [250, 750], house: false }); // one player does not outvote the crowd
    expect(duel(40, [0, 0], [10, 20]).res).toMatchObject({ pts: [330, 670] });
  });

  it('round 2 doubles everything; one missing answer is a solo spot, two missing drop the duel', () => {
    let s = init(players(4), settings, 9, T0);
    const ds = s.duels;
    s = must(s, ds[2]!.a, ans(s, 2, 'only me'));
    s = must(s, ds[3]!.a, ans(s, 3, 'x'));
    s = must(s, ds[3]!.b, ans(s, 3, 'y'));
    expect(tick(s, T0 + 60_000)).toBeNull(); // the last typed lines are still on their way
    s = tick(s, T0 + 62_000)!;
    expect(s.phase).toBe('reveal');
    expect(publicView(s)).toMatchObject({ duel: 0, duels: 2, answers: ['only me', null] });
    expect(s.res).toMatchObject({ solo: true, sweep: false, pts: [750, 0] });
    expect(s.best).toBeNull(); // no votes, so it cannot be the line of the night
    s = must(s, 0, { t: 'next' }, T0 + 70_000);
    expect(s.cur).toBe(1);
    expect(s.phase).toBe('vote');
    let now = T0;
    [s, now] = runOut(s, T0 + 70_000, (x) => x.round === 2);
    s = writeAll(s, now);
    for (const v of eligible(s)) s = must(s, v, vote(s, 0), now);
    expect(s.res!.sweep).toBe(true);
    expect(s.res!.pts).toEqual([2000 * 0.75 + 500, 500]);
  });

  it('a round nobody wrote for goes straight to its scoreboard', () => {
    const s = tick(init(players(5), settings, 3, T0), T0 + 62_000)!;
    expect(s.phase).toBe('board');
    expect(publicView(s).duels).toBe(0);
    expect(parseView({ pub: publicView(s), priv: null })).not.toBeNull();
  });

  it('next waits until the reveal has played: normal, sweep, solo, final', () => {
    let s = duel(6, [3, 1]);
    const t = T0;
    expect(apply(s, 0, { t: 'next' }, t + PLAY_MS - 1)).toBeNull();
    expect(apply(s, 0, { t: 'next' }, t + PLAY_MS)).not.toBeNull();
    s = duel(6, [4, 0]);
    expect(apply(s, 0, { t: 'next' }, t + PLAY_MS)).toBeNull();
    expect(apply(s, 0, { t: 'next' }, t + PLAY_MS + SWEEP_EXTRA_MS)).not.toBeNull();
    expect(tick(s, t + PLAY_MS + SWEEP_EXTRA_MS)).toBeNull();
    expect(tick(s, t + 20_000)).not.toBeNull(); // by itself in the end
    let f = init(players(4), settings, 4, T0);
    f = must(f, f.duels[0]!.a, ans(f, 0, 'solo'));
    f = tick(f, T0 + 62_000)!;
    expect(f.res!.solo).toBe(true);
    expect(apply(f, 0, { t: 'next' }, T0 + 62_000 + SOLO_PLAY_MS - 1)).toBeNull();
    expect(apply(f, 0, { t: 'next' }, T0 + 62_000 + SOLO_PLAY_MS)).not.toBeNull();
  });

  it('one press of Next does not skip it for the room, and somebody who left does not hold it up', () => {
    let clock = T0;
    const r = new MatchRunner(game, players(6), settings, { manual: true, now: () => clock, seed: 7, majorityNext: true });
    const st = () => r.state as PDState;
    r.state = writeAll(st());
    for (const v of eligible(st())) r.submit(v, vote(st(), 0));
    expect(st().phase).toBe('reveal');
    for (let i = 0; i < 6; i++) r.submit(i, { t: 'next' }); // everybody, but too early
    expect(st().phase).toBe('reveal');
    expect(r.nextVotes()).toBeNull();
    clock += PLAY_MS + SWEEP_EXTRA_MS;
    r.submit(0, { t: 'next' });
    r.submit(1, { t: 'next' });
    r.submit(1, { t: 'next' });
    expect(st().phase).toBe('reveal');
    expect(r.nextVotes()).toEqual({ seats: [0, 1], need: 4 });
    r.leave(4);
    r.leave(5);
    expect(st().phase).toBe('reveal');
    r.submit(2, { t: 'next' });
    expect(st().cur).toBe(1);
    r.stop();
  });

  it('final: favorites by number of answers, never your own, 300 per pick, audience as three', () => {
    expect([3, 4, 5, 6, 7, 10].map(maxPicks)).toEqual([1, 1, 2, 2, 3, 3]);
    let [s, now] = toFinal(15);
    expect(s.phase).toBe('write');
    for (let i = 0; i < 10; i++) s = must(s, i, { t: 'fanswer', text: `F${i}` }, now);
    expect(s.phase).toBe('vote');
    const own0 = s.forder.indexOf(0);
    expect(apply(s, 0, { t: 'fvote', picks: [own0] }, now)).toBeNull();
    expect(apply(s, 0, { t: 'fvote', picks: [] }, now)).toBeNull();
    expect(apply(s, 0, { t: 'fvote', picks: [1, 1] }, now)).toBeNull();
    expect(apply(s, 0, { t: 'fvote', picks: [1, 2, 3, 4] }, now)).toBeNull();
    for (let i = 0; i < 10; i++) s = must(s, i, { t: 'fvote', picks: [s.forder.indexOf(i) === 0 ? 1 : 0] }, now);
    for (let i = 10; i < 15; i++) s = must(s, i, { t: 'fvote', picks: [1] }, now);
    expect(s.phase).toBe('reveal');
    const f = s.fres!;
    expect([f.cv[0], f.cv[1], f.av[1]]).toEqual([9, 1, 5]);
    expect(f.pts.slice(0, 2)).toEqual([2700, 300 + 900]);
    expect(apply(s, 3, { t: 'next' }, now + finalPlayMs(10) - 1)).toBeNull();
    s = must(s, 3, { t: 'next' }, now + finalPlayMs(10));
    expect(s.phase).toBe('over');
    const pub = publicView(s);
    expect(summary(pub).outcome!.winners).toEqual([f.author[0]]);
    expect(pub.ended!.best).toMatchObject({ author: f.author[0], votes: 9, of: 15, prompt: s.fprompt });
  });

  it('final with few people: 5 answers allow 2 picks, no picks give everybody 300, one answer needs no vote', () => {
    let [s, now] = toFinal(5);
    for (let i = 0; i < 5; i++) s = must(s, i, { t: 'fanswer', text: `F${i}` }, now);
    const others = [0, 1, 2, 3, 4].filter((i) => i !== s.forder.indexOf(0));
    expect(apply(s, 0, { t: 'fvote', picks: others.slice(0, 3) }, now)).toBeNull();
    expect(apply(s, 0, { t: 'fvote', picks: others.slice(0, 2) }, now)).not.toBeNull();
    s = tick(s, now + 40_000)!;
    expect(s.fres!.pts).toEqual([300, 300, 300, 300, 300]);
    [s, now] = toFinal(3);
    s = must(s, 1, { t: 'fanswer', text: 'alone' }, now);
    s = tick(s, now + 62_000)!;
    expect(s.phase).toBe('reveal');
    expect(s.fres).toMatchObject({ author: [1], pts: [300] });
    [s, now] = toFinal(3);
    s = tick(s, now + 62_000)!;
    expect(s.phase).toBe('over');
    expect(publicView(s).ended).toMatchObject({ winners: [], few: false, best: null });
    expect(summary(publicView(s)).outcome!.text).toBe('Nobody scored tonight.');
  });

  it('the line of the night: a clear win with many votes beats one vote out of one', () => {
    let s = duel(6, [4, 0]);
    expect(s.best).toMatchObject({ votes: 4, of: 4, author: s.duels[0]!.a });
    const keep = s.best;
    s = must(s, 0, { t: 'next' }, T0 + 9_000);
    s = must(s, eligible(s)[0]!, vote(s, 0), T0 + 9_000);
    s = tick(s, T0 + 60_000)!;
    expect(s.res!.cv).toEqual([1, 0]);
    expect(s.best).toEqual(keep);
  });
});

describe('punchline duel: somebody leaves', () => {
  it('while writing: nobody waits, the rival gets a solo spot, the rest of the secrets stay', () => {
    let t = init(players(5), settings, 8, T0);
    for (let d = 0; d < t.duels.length; d++) for (const [seat, x] of [[t.duels[d]!.a, 'a'], [t.duels[d]!.b, 'b']] as const) if (seat !== 0) t = must(t, seat, ans(t, d, `${x}${d}`));
    expect(t.phase).toBe('write');
    t = leave(t, 0, T0)!;
    expect(t.phase).not.toBe('write');
    expect(t.duels.length).toBe(5);
    expect(t.duels.filter((d) => d.ans.includes(null)).length).toBe(2);
  });

  it('in a vote: the public view looks the same whether an author or a voter left', () => {
    const base = writeAll(init(players(8), settings, 12, T0));
    const s = must(base, eligible(base)[0]!, vote(base, 0));
    const d = s.duels[s.cur]!;
    const pubs = [d.a, d.b, eligible(s)[0]!, eligible(s)[1]!].map((seat) => {
      const pub = publicView(leave(s, seat, T0)!);
      expect(pub.phase).toBe('vote');
      expect(pub.gone.filter(Boolean).length).toBe(1);
      return JSON.stringify({ ...pub, gone: null });
    });
    expect(new Set(pubs).size).toBe(1);
  });

  it('the last open vote leaves: the reveal comes at once; an author who left still gets points', () => {
    let s = writeAll(init(players(5), settings, 4, T0));
    const d = s.duels[0]!;
    s = leave(s, d.a, T0)!;
    const el = eligible(s);
    for (const v of el.slice(0, -1)) s = must(s, v, vote(s, 0));
    expect(s.phase).toBe('vote');
    s = leave(s, el[el.length - 1]!, T0)!;
    expect(s.phase).toBe('reveal');
    expect(s.scores[d.a]).toBeGreaterThan(0);
    expect(privateView(s, d.a)).toBeNull();
  });

  it('too few players: the reveal under way is finished, then the show ends and says so', () => {
    let s = writeAll(init(players(3), settings, 4, T0));
    const voter = eligible(s)[0]!;
    s = leave(s, s.duels[0]!.a, T0)!;
    expect(s.phase).toBe('vote');
    s = must(s, voter, vote(s, 1));
    expect(s.phase).toBe('reveal');
    s = must(s, voter, { t: 'next' }, T0 + 9_000);
    expect(s.phase).toBe('over');
    const out = summary(publicView(s)).outcome!;
    expect(out.text).toContain('too few players');
    // While writing it ends at once, and unread answers stay unread.
    let w = init(players(3), settings, 4, T0);
    w = must(w, w.duels[0]!.a, ans(w, 0, 'never shown'));
    w = leave(w, w.duels[0]!.b, T0)!;
    expect(w.phase).toBe('over');
    expect(JSON.stringify(publicView(w))).not.toContain('never shown');
    expect(summary(publicView(w)).outcome!.winners).toEqual([]);
  });

  it('leaving after the end changes nothing; a leaver does not win', () => {
    let [s, now] = toFinal(4);
    for (let i = 0; i < 4; i++) s = must(s, i, { t: 'fanswer', text: `F${i}` }, now);
    const star = s.forder[0]!;
    for (let i = 0; i < 4; i++) s = must(s, i, { t: 'fvote', picks: [i === star ? 1 : 0] }, now);
    const done = must(s, 0, { t: 'next' }, now + 20_000);
    expect(publicView(done).ended!.winners).toEqual([star]);
    expect(publicView(leave(done, star, now)!).ended).toEqual(publicView(done).ended);
    const early = must(leave(s, star, now)!, (star + 1) % 4, { t: 'next' }, now + 20_000);
    expect(publicView(early).ended!.winners).toEqual([s.forder[1]]);
    expect(publicView(early).ended!.left[star]).toBe(true);
  });
});

describe('punchline duel anonymity and views', () => {
  it('a duel vote: no author, no voter, nothing that differs between seats but their own view', () => {
    let s = writeAll(init(players(8), settings, 12, T0));
    const d = s.duels[s.cur]!;
    const el = eligible(s);
    s = must(s, el[0]!, vote(s, 0));
    const pub = publicView(s);
    expect(pub.res).toBeNull();
    expect(pub.fres).toBeNull();
    expect(pub.voted).toBe(1);
    expect(pub).not.toHaveProperty('need');
    expect(pub.answers).toEqual(d.ans);
    expect(pub.done.every((x) => !x)).toBe(true);
    expect(pub.scores).toEqual(Array(8).fill(0));
    expect(summary(pub).toAct.length).toBe(8);
    // Apart from answers, prompt and counters there is nothing: swapping the two authors changes nothing at all.
    const swapped = { ...s, duels: s.duels.map((x, i) => (i === s.cur ? { ...x, a: x.b, b: x.a } : x)) };
    expect(publicView(swapped)).toEqual(pub);
    for (let seat = 0; seat < 8; seat++) expect(privateView(swapped, seat)).toEqual(privateView(s, seat));
    expect(privateView(s, d.a)).toEqual({ k: 'v', p: d.prompt, a: 1, v: 0 });
    expect(privateView(s, el[0]!)).toEqual({ k: 'v', p: d.prompt, a: 0, v: 1 });
    // Sealed views are public as ciphertext: authors and voters must not differ in length.
    expect(new Set(Array.from({ length: 8 }, (_, i) => jsonSize(privateView(s, i)))).size).toBe(1);
    for (const v of el.slice(1)) s = must(s, v, vote(s, 0));
    expect(publicView(s).res!.authors).toEqual([d.a, d.b]);
  });

  it('the player strip does not give the result away while the reveal plays', () => {
    let s = writeAll(init(players(5), settings, 2, T0));
    const d = s.duels[0]!;
    for (const v of eligible(s)) s = must(s, v, vote(s, 0));
    expect(publicView(s).scores[d.a]).toBe(1250);
    expect(summary(publicView(s)).scores![d.a]).toBe(0);
    s = must(s, 0, { t: 'next' }, T0 + 9_000);
    expect(summary(publicView(s)).scores![d.a]).toBe(1250);
  });

  it('writing: a seat sees only its own prompts; nobody sees an answer', () => {
    let s = init(players(6), settings, 21, T0);
    const d = s.duels.findIndex((x) => x.a === 0 || x.b === 0);
    s = must(s, 0, ans(s, d, 'secret zero'));
    const pub = publicView(s);
    expect(pub.prompt).toBeNull();
    expect(pub.answers).toBeNull();
    const mine = privateView(s, 0) as { k: 'w'; r: number; w: { p: number; x: number }[] };
    expect(mine.w.length).toBe(2);
    expect(mine.w.filter((e) => e.x === 1).length).toBe(1);
    for (let seat = 0; seat < 6; seat++) expect(JSON.stringify({ pub, priv: privateView(s, seat) })).not.toContain('secret zero');
    expect(privateView(s, 99)).toBeNull();
    expect(game.engine.privateView(s, 0)).toEqual(mine);
    // A seat that left has no view any more.
    expect(privateView(leave(s, 0, T0)!, 0)).toBeNull();
  });

  it('final: shuffled answers without names until the reveal', () => {
    let [s, now] = toFinal(6);
    for (let i = 0; i < 6; i++) s = must(s, i, { t: 'fanswer', text: `F${i}` }, now);
    const pub = publicView(s);
    expect(pub.fres).toBeNull();
    expect(pub.ended).toBeNull();
    expect(pub.answers!.slice().sort()).toEqual(['F0', 'F1', 'F2', 'F3', 'F4', 'F5']);
    expect(privateView(s, 2)).toEqual({ k: 'f', own: s.forder.indexOf(2), picks: [] });
    s = must(s, 2, { t: 'fvote', picks: [s.forder.indexOf(3)] }, now);
    expect(publicView(s).done).toEqual([false, false, true, false, false, false]);
    expect(JSON.stringify(publicView(s))).not.toContain('author');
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
    for (const v of eligible(s)) s = must(s, v, vote(s, 0));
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
    bad((v) => (v.pub.res.pct = [50]));
    bad((v) => (v.pub.ended = { winners: [0], left: [], few: false, best: null }));
    bad((v) => (v.pub.phase = 'over'));
    bad((v) => (v.pub.answers = [1, 2]));
    bad((v) => (v.pub.answers = Array(11).fill('a')));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.priv = { k: 'w', r: 1, w: [{ p: 99999, x: 0 }] }));
    bad((v) => (v.priv = { k: 'q' }));
    bad((v) => (v.priv = { k: 'f', own: 0, picks: [1, 2, 3, 4] }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans and rejects', () => {
    expect(parseAction({ t: 'answer', p: 1, text: '  hello \n world ' })).toEqual({ t: 'answer', p: 1, text: 'hello world' });
    expect((parseAction({ t: 'fanswer', text: 'x'.repeat(200) }) as { text: string }).text.length).toBe(60);
    expect(parseAction({ t: 'vote', p: 4, side: 1 })).toEqual({ t: 'vote', p: 4, side: 1 });
    expect(parseAction({ t: 'fvote', picks: [0, 3] })).toEqual({ t: 'fvote', picks: [0, 3] });
    expect(parseAction({ t: 'next' })).toEqual({ t: 'next' });
    for (const x of [null, 3, {}, { t: 'nope' }, { t: 'answer', p: 1, text: '   ' }, { t: 'answer', p: 99999, text: 'x' }, { t: 'vote', side: 1 }, { t: 'answer', text: 'x' }, { t: 'fanswer', text: 5 }, { t: 'vote', p: 1, side: 2 }, { t: 'fvote', picks: [] }, { t: 'fvote', picks: [1, 1] }, { t: 'fvote', picks: [1, 2, 3, 4] }, { t: 'fvote', picks: [-1] }, { t: 'fvote', picks: 'a' }]) {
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
    for (const v of eligible(s)) s = must(s, v, vote(s, v % 2 === 0 ? 0 : 1));
    states.push(s); // reveal with 98 voters
    let now = T0;
    while (s.round < 3) {
      now += 100_000;
      s = tick(s, now) ?? s;
      if (s.phase === 'write' && s.round < 3) s = writeAll(s, now);
      states.push(s);
    }
    for (let i = 0; i < 10; i++) s = must(s, i, { t: 'fanswer', text: 'x'.repeat(60) }, now);
    states.push(s);
    for (let i = 0; i < 100; i++) s = must(s, i, { t: 'fvote', picks: [(s.forder.indexOf(i) + 1) % 10, (s.forder.indexOf(i) + 2) % 10, (s.forder.indexOf(i) + 3) % 10].filter((p) => p !== s.forder.indexOf(i)) }, now);
    states.push(s);
    s = must(s, 0, { t: 'next' }, now + 20_000);
    states.push(s);
    for (const st of states) {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 100; seat++) expect(jsonSize(privateView(st, seat))).toBeLessThanOrEqual(300);
    }
    expect(publicView(s).phase).toBe('over');
    for (const st of states) expect(parseView({ pub: publicView(st), priv: privateView(st, 1) })).not.toBeNull();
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
        const pv = r.priv(i) as { k: string; w?: { p: number; x: number }[] } | null;
        if (s.round === 3) r.submit(i, { t: 'fanswer', text: `final ${i}` });
        else for (const e of pv?.w ?? []) if (e.x === 0 && (e.p + i) % 7 !== 0) r.submit(i, { t: 'answer', p: e.p, text: `ans ${i}/${e.p}` });
      }
      if (st().phase === 'write') {
        clock += 200_000;
        r.tick();
      }
    } else if (s.phase === 'vote') {
      if (s.round < 3) for (const seat of sum.toAct) r.submit(seat, vote(s, (seat + s.cur) % 2 === 0 ? 0 : 1));
      else for (const seat of sum.toAct) r.submit(seat, { t: 'fvote', picks: [(s.forder.indexOf(seat) + 1) % s.forder.length] });
      if (st().phase === 'vote') {
        clock += 100_000;
        r.tick();
      }
    } else {
      clock += 12_000;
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
