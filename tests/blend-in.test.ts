import { describe, expect, it } from 'vitest';
import game from '../src/games/blend-in';
import { clueProblem, problemText } from '../src/games/blend-in/clue';
import { headline, ranking, story } from '../src/games/blend-in/words';
import { apply, blenderCount, CLUE_MAX, CLUE_MS, GUESS_MS, init, leave, lookMs, parseAction, parseSettings, parseView, privateView, publicView, RESULT_MS, SAID, summary, tick, topicAt, TOPIC_COUNT, VERDICT_MS, VOTE_MS, type BIAction, type BISettings, type BIState } from '../src/games/blend-in/engine';
import { ADULT_TOPICS, TOPICS } from '../src/games/blend-in/topics';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const base: BISettings = { rounds: 3, clues: 'typed', discuss: 60, tie: 'turn', blenders: 1, adult: false };
const T0 = 1_000_000;

function must(s: BIState, seat: number, a: BIAction, now = T0): BIState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}

/** Everyone has seen their card. */
function clueing(n: number, seed = 1, st: Partial<BISettings> = {}, mode: 'online' | 'pass' = 'online'): BIState {
  let s = init(players(n), { ...base, ...st }, seed, T0, mode);
  for (let i = 0; i < n; i++) s = must(s, i, { t: 'seen' });
  expect(s.phase).toBe('clues');
  return s;
}
function giveClues(s: BIState): BIState {
  while (s.phase === 'clues') s = must(s, s.order[s.turn]!, s.spoken ? { t: 'done' } : { t: 'clue', text: `w${s.turn}` });
  return s;
}
const voting = (n: number, seed = 1, st: Partial<BISettings> = {}): BIState => {
  const s = giveClues(clueing(n, seed, st));
  expect(s.phase).toBe('discuss');
  const t = tick(s, T0 + 60_000 * 2)!;
  expect(t.phase).toBe('vote');
  return t;
};
/** Everyone has seen the count: on to the guess, the result or the revote. */
const settle = (s: BIState): BIState => (s.phase === 'verdict' ? must(s, s.gone.indexOf(false), { t: 'next' }) : s);
const nonBlenders = (s: BIState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.blenders.includes(i));
/** Everybody votes `target` except the target (who votes someone else). */
function everyoneVotes(s: BIState, target: number): BIState {
  for (let i = 0; i < s.n; i++) if (s.votes[i]! < 0 && !s.gone[i]) s = must(s, i, { t: 'vote', target: i === target ? (target + 1) % s.n : target });
  return settle(s);
}

describe('blend in content', () => {
  it('has the promised topic counts, each a grid of 16 distinct words', () => {
    expect(TOPICS.length).toBeGreaterThanOrEqual(60);
    expect(ADULT_TOPICS.length).toBeGreaterThanOrEqual(12);
    const names = new Set<string>();
    for (let i = 0; i < TOPIC_COUNT; i++) {
      const t = topicAt(i);
      expect(t.words.length, t.name).toBe(16);
      expect(new Set(t.words.map((w) => w.toLowerCase())).size, t.name).toBe(16);
      for (const w of t.words) expect(w.length).toBeLessThanOrEqual(18);
      expect(names.has(t.name), t.name).toBe(false);
      names.add(t.name);
    }
  });
});

describe('blend in rules', () => {
  it('deals one topic, one secret cell, one Blender; adult topics only with the setting', () => {
    for (const n of [3, 6, 12]) {
      const s = init(players(n), base, 42, T0);
      expect(s.blenders.length).toBe(1);
      expect(s.order.length).toBe(n);
      expect(new Set(s.order).size).toBe(n);
      expect(s.secret).toBeGreaterThanOrEqual(0);
      expect(s.secret).toBeLessThan(16);
      expect(s.topic).toBeLessThan(TOPICS.length);
    }
    let adultSeen = false;
    for (let seed = 0; seed < 200; seed++) if (init(players(4), { ...base, adult: true }, seed, T0).topic >= TOPICS.length) adultSeen = true;
    expect(adultSeen).toBe(true);
    expect(blenderCount(12, 2)).toBe(2);
    expect(blenderCount(9, 2)).toBe(1);
    expect(blenderCount(12, 1)).toBe(1);
    expect(init(players(12), { ...base, blenders: 2 }, 3, T0).blenders.length).toBe(2);
  });

  it('the look phase ends when all have seen their card or by timeout', () => {
    let s = init(players(4), base, 3, T0);
    expect(summary(publicView(s)).passTo).toBe(0);
    s = must(s, 0, { t: 'seen' });
    expect(apply(s, 0, { t: 'seen' }, T0)).toBeNull();
    expect(tick(s, T0 + 1000)).toBeNull();
    expect(tick(s, T0 + lookMs(4))!.phase).toBe('clues');
    const p = init(players(4), base, 3, T0, 'pass');
    expect(tick(p, T0 + 99 * lookMs(4))).toBeNull();
  });

  it('clues go in turn order, one each; wrong seat / wrong kind of action is illegal', () => {
    let s = clueing(5, 7);
    const first = s.order[0]!;
    const other = s.order[1]!;
    expect(apply(s, other, { t: 'clue', text: 'nope' }, T0)).toBeNull();
    expect(apply(s, first, { t: 'done' }, T0)).toBeNull(); // typed mode
    s = must(s, first, { t: 'clue', text: 'sunny' });
    expect(s.clues[0]).toBe('sunny');
    expect(publicView(s).clues[0]).toBe('sunny'); // shown publicly right away
    expect(apply(s, first, { t: 'clue', text: 'again' }, T0)).toBeNull();
    s = giveClues(s);
    expect(s.phase).toBe('discuss');
    expect(s.timer!.limitMs).toBe(60_000);
  });

  it('a turn that times out is passed; spoken mode (and pass & play) just taps Done', () => {
    const s = clueing(4, 2);
    const t = tick(s, T0 + CLUE_MS)!;
    expect(t.turn).toBe(1);
    expect(t.clues[0]).toBe('');
    const sp = clueing(4, 2, { clues: 'spoken' });
    expect(apply(sp, sp.order[0]!, { t: 'clue', text: 'x' }, T0)).toBeNull();
    expect(must(sp, sp.order[0]!, { t: 'done' }).turn).toBe(1);
    const ps = clueing(4, 2, { clues: 'typed' }, 'pass');
    expect(ps.spoken).toBe(true);
    expect(summary(publicView(ps)).passTo).toBeNull(); // shared screen
  });

  it('the vote starts when more than half are ready, or when the time is up', () => {
    for (const [n, need] of [[3, 2], [4, 3], [5, 3], [12, 7]] as const) {
      let s = giveClues(clueing(n, 5));
      for (let i = 0; i < need - 1; i++) s = must(s, i, { t: 'ready' });
      expect(s.phase).toBe('discuss');
      expect(apply(s, 0, { t: 'ready' }, T0)).toBeNull();
      s = must(s, need - 1, { t: 'ready' });
      expect(s.phase).toBe('vote');
    }
    // Somebody who was not ready leaves: three of five become three of four, two of four two of three.
    let s = giveClues(clueing(4, 5));
    const [x, y, z] = nonBlenders(s) as [number, number, number];
    s = must(must(s, s.blenders[0]!, { t: 'ready' }), x, { t: 'ready' });
    expect(s.phase).toBe('discuss');
    s = leave(s, y, T0)!;
    expect(s.phase).toBe('vote');
    expect(s.gone[z]).toBe(false);
    expect(tick(giveClues(clueing(4, 5)), T0 + 60_000)!.phase).toBe('vote');
    expect(tick(giveClues(clueing(4, 5)), T0 + 59_000)).toBeNull();
  });

  it('Blender unaccused escapes for +2 (others 0)', () => {
    let s = voting(5, 11);
    const b = s.blenders[0]!;
    const victim = nonBlenders(s)[0]!;
    s = everyoneVotes(s, victim);
    expect(s.phase).toBe('result');
    expect(s.result).toMatchObject({ townWins: false, accused: [victim], how: ['free'] });
    expect(s.scores[b]).toBe(2);
    expect(s.scores.reduce((a, c) => a + c, 0)).toBe(2);
  });

  it('caught Blender who misses: every other player +2; guessing right: Blender +1', () => {
    let s = voting(5, 11);
    const b = s.blenders[0]!;
    s = everyoneVotes(s, b);
    expect(s.phase).toBe('guess');
    expect(s.guessers).toEqual([b]);
    expect(apply(s, nonBlenders(s)[0]!, { t: 'guess', cell: s.secret }, T0)).toBeNull();
    const wrong = must(s, b, { t: 'guess', cell: (s.secret + 1) % 16 });
    expect(wrong.result).toMatchObject({ townWins: true, how: ['lost'] });
    expect(wrong.scores[b]).toBe(0);
    for (const i of nonBlenders(wrong)) expect(wrong.scores[i]).toBe(2);
    const right = must(s, b, { t: 'guess', cell: s.secret });
    expect(right.result).toMatchObject({ townWins: false, how: ['guessed'] });
    expect(right.scores[b]).toBe(1);
    for (const i of nonBlenders(right)) expect(right.scores[i]).toBe(0);
    expect(apply(wrong, b, { t: 'guess', cell: 1 }, T0)).toBeNull();
  });

  it('a Blender who never guesses counts as wrong when the guess timer ends', () => {
    let s = voting(4, 3);
    s = everyoneVotes(s, s.blenders[0]!);
    const t = tick(s, T0 + GUESS_MS)!;
    expect(t.phase).toBe('result');
    expect(t.result!.townWins).toBe(true);
    expect(t.result!.guesses).toEqual([-1]);
  });

  it('votes: no self-vote, no double vote, hidden until the result; the timer force-resolves', () => {
    let s = voting(4, 9);
    expect(apply(s, 0, { t: 'vote', target: 0 }, T0)).toBeNull();
    expect(apply(s, 0, { t: 'vote', target: 9 }, T0)).toBeNull();
    s = must(s, 0, { t: 'vote', target: 1 });
    expect(apply(s, 0, { t: 'vote', target: 2 }, T0)).toBeNull();
    expect(JSON.stringify(publicView(s))).not.toContain('"votes"');
    expect(publicView(s).voted).toEqual([true, false, false, false]);
    const t = tick(s, T0 + 5_000_000)!;
    expect(t.phase).toBe('verdict');
    expect(t.accused).toEqual([1]);
  });

  it('tie: "turn order" accuses the earliest in turn order among the tied', () => {
    let s = voting(4, 4);
    const [a, b] = [s.order[2]!, s.order[1]!];
    // two votes each for a and b: the other two players vote for them in turn.
    const rest = [s.order[0]!, s.order[3]!];
    s = must(s, rest[0]!, { t: 'vote', target: a });
    s = must(s, rest[1]!, { t: 'vote', target: b });
    s = must(s, a, { t: 'vote', target: b });
    s = must(s, b, { t: 'vote', target: a });
    expect(s.accused).toEqual([b]); // b comes earlier in turn order
  });

  it('tie: "revote" asks the tied players again, once, then falls back to turn order', () => {
    let s = voting(4, 4, { tie: 'revote' });
    const [a, b] = [s.order[2]!, s.order[1]!];
    const rest = [s.order[0]!, s.order[3]!];
    s = must(s, rest[0]!, { t: 'vote', target: a });
    s = must(s, rest[1]!, { t: 'vote', target: b });
    s = must(s, a, { t: 'vote', target: b });
    s = must(s, b, { t: 'vote', target: a });
    expect(publicView(s).verdict).toMatchObject({ kind: 'tie' });
    expect(s.accused).toEqual([]);
    s = settle(s);
    expect(s.phase).toBe('vote');
    expect(s.votes.every((v) => v === -1)).toBe(true);
    expect(s.revote).toMatchObject({ secured: [] });
    expect(new Set(s.revote!.cands)).toEqual(new Set([a, b]));
    expect(publicView(s).revote).not.toBeNull();
    expect(apply(s, rest[0]!, { t: 'vote', target: rest[1]! }, T0)).toBeNull(); // not a candidate
    s = must(s, rest[0]!, { t: 'vote', target: a });
    s = must(s, rest[1]!, { t: 'vote', target: a });
    s = must(s, a, { t: 'vote', target: b });
    s = must(s, b, { t: 'vote', target: a });
    expect(s.accused).toEqual([a]);
    // still tied in the revote: turn order decides, no second revote.
    let u = voting(4, 4, { tie: 'revote' });
    for (const [v, t] of [[rest[0]!, a], [rest[1]!, b], [a, b], [b, a]] as const) u = must(u, v, { t: 'vote', target: t });
    u = settle(u);
    for (const [v, t] of [[rest[0]!, a], [rest[1]!, b], [a, b], [b, a]] as const) u = must(u, v, { t: 'vote', target: t });
    expect(u.revote).toBeNull(); // resolved
    expect(u.accused).toEqual([b]);
  });

  it('two Blenders: the two most-voted are accused; town only wins if both are caught and miss', () => {
    let s = voting(10, 21, { blenders: 2 });
    expect(s.blenders.length).toBe(2);
    const [b1, b2] = s.blenders as [number, number];
    // everybody votes b1 or b2 (they vote for each other / the other one)
    for (let i = 0; i < s.n; i++) s = must(s, i, { t: 'vote', target: i === b1 ? b2 : i === b2 ? b1 : i % 2 ? b1 : b2 });
    expect(new Set(s.accused)).toEqual(new Set([b1, b2]));
    s = settle(s);
    expect(s.phase).toBe('guess');
    expect(new Set(s.guessers)).toEqual(new Set([b1, b2]));
    let t = must(s, b1, { t: 'guess', cell: (s.secret + 1) % 16 });
    expect(t.phase).toBe('guess'); // waits for the second
    t = must(t, b2, { t: 'guess', cell: s.secret });
    expect(t.result).toMatchObject({ townWins: false });
    expect(t.scores[b2]).toBe(1);
    expect(t.scores[b1]).toBe(0);
    expect(nonBlenders(t).every((i) => t.scores[i] === 0)).toBe(true);
    // both miss: town wins
    let u = must(s, b1, { t: 'guess', cell: (s.secret + 1) % 16 });
    u = must(u, b2, { t: 'guess', cell: (s.secret + 2) % 16 });
    expect(u.result!.townWins).toBe(true);
    expect(nonBlenders(u).every((i) => u.scores[i] === 2)).toBe(true);
    // one caught, one free: the free one scores 2, the caught one 0 (misses), town 0.
    let v = voting(10, 21, { blenders: 2 });
    const others = nonBlenders(v);
    for (let i = 0; i < v.n; i++) v = must(v, i, { t: 'vote', target: i === b1 ? others[0]! : i === others[0] ? b1 : i === others[1] ? b1 : others[0]! });
    expect(v.accused.length).toBe(2);
    expect(v.accused.includes(b2)).toBe(false);
    v = tick(settle(v), T0 + GUESS_MS * 3)!;
    expect(v.result!.how).toEqual(b1 < b2 ? ['lost', 'free'] : ['free', 'lost']);
    expect(v.scores[b2]).toBe(2);
  });

  it('plays the configured number of rounds, then is over with the top scorers as winners', () => {
    let s = clueing(4, 6);
    for (let r = 1; r <= 3; r++) {
      expect(s.round).toBe(r);
      s = giveClues(s);
      s = tick(s, T0 + 10_000_000)!; // vote
      s = tick(s, T0 + 20_000_000)!; // force-resolve
      expect(s.phase).toBe('verdict');
      s = tick(s, T0 + 25_000_000)!;
      while (s.phase === 'guess') s = tick(s, T0 + 30_000_000)!;
      expect(s.phase).toBe('result');
      s = r < 3 ? must(s, 0, { t: 'next' }) : tick(s, T0 + 40_000_000)!;
      if (r < 3) for (let i = 0; i < s.n; i++) s = must(s, i, { t: 'seen' });
    }
    expect(s.phase).toBe('over');
    const sum = summary(publicView(s));
    expect(sum.outcome).not.toBeNull();
    const top = Math.max(...s.scores);
    expect(sum.outcome!.winners).toEqual(s.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0));
    expect(new Set(s.usedTopics).size).toBe(3); // no repeats
  });

  it('result times out into the next round (not in pass & play)', () => {
    let s = everyoneVotes(voting(4, 8), nonBlenders(voting(4, 8))[0]!);
    expect(s.phase).toBe('result');
    expect(tick(s, T0 + RESULT_MS - 1)).toBeNull();
    s = tick(s, T0 + RESULT_MS)!;
    expect(s.phase).toBe('look');
    expect(s.round).toBe(2);
  });

  it('leave(): skips a gone player in clues, discussion and votes; Blenders gone voids the round', () => {
    let s = clueing(6, 13);
    const cur = s.order[0]!;
    s = leave(s, cur, T0)!;
    expect(s.turn).toBe(1);
    const later = s.order[3]!;
    s = leave(s, later, T0)!;
    s = giveClues(s);
    expect(s.clues[3]).toBe('');
    // vote: waiting on the last voter, who leaves
    s = tick(s, T0 + 10_000_000)!;
    const live = [0, 1, 2, 3, 4, 5].filter((i) => !s.gone[i]);
    const target = live.find((i) => !s.blenders.includes(i))!;
    for (const v of live.slice(0, -1)) s = must(s, v, { t: 'vote', target: v === target ? live.find((x) => x !== target)! : target });
    expect(s.phase).toBe('vote');
    s = leave(s, live[live.length - 1]!, T0)!;
    expect(s.phase).toBe('verdict');
    // Blender leaves: round is void, nobody scores
    const t = leave(clueing(6, 13), clueing(6, 13).blenders[0]!, T0)!;
    expect(t.phase).toBe('result');
    expect(t.result!.void).toBe(true);
    expect(t.scores.every((x) => x === 0)).toBe(true);
  });
});

describe('blend in views', () => {
  it('private redaction: only normal players see the cell; only Blenders see the flag; the public view has neither', () => {
    const s = clueing(8, 9);
    const pubJson = JSON.stringify(publicView(s));
    expect(pubJson).not.toContain('"secret"');
    expect(pubJson).not.toContain('"blenders"');
    expect(pubJson).not.toContain('"word"');
    for (let seat = 0; seat < s.n; seat++) {
      const priv = privateView(s, seat)!;
      const json = JSON.stringify({ pub: publicView(s), priv });
      if (s.blenders.includes(seat)) {
        expect(priv).toEqual({ blender: true, mates: [] });
        expect(json).not.toContain('"word"');
      } else {
        expect(priv).toEqual({ blender: false, word: s.secret });
        expect(json).not.toContain('"blender":true');
      }
    }
    // The secret and the Blender only appear in the public view once the round's result reveals them.
    let t = giveClues(s);
    t = tick(t, T0 + 10_000_000)!;
    t = everyoneVotes(t, nonBlenders(t)[0]!);
    expect(publicView(t).result).toMatchObject({ secret: s.secret, blenders: s.blenders });
    expect(privateView(t, 0)).toBeNull();
    // Nothing leaks during the guess either.
    let g = voting(5, 11);
    g = everyoneVotes(g, g.blenders[0]!);
    expect(JSON.stringify(publicView(g))).not.toContain('"secret"');
    expect(JSON.stringify(publicView(g).guessed)).toBe(JSON.stringify(Array(5).fill(false)));
  });

  it('two Blenders know each other', () => {
    const s = clueing(10, 3, { blenders: 2 });
    const [a, b] = s.blenders as [number, number];
    expect(privateView(s, a)).toEqual({ blender: true, mates: [b] });
    expect(privateView(s, b)).toEqual({ blender: true, mates: [a] });
  });

  it('parseView accepts real views (all phases) and rejects malformed ones', () => {
    const states: BIState[] = [];
    let s = init(players(6), base, 5, T0);
    states.push(s);
    for (let i = 0; i < 6; i++) s = must(s, i, { t: 'seen' });
    states.push(s);
    s = giveClues(s);
    states.push(s);
    s = tick(s, T0 + 10_000_000)!;
    states.push(s);
    s = everyoneVotes(s, s.blenders[0]!);
    states.push(s);
    s = must(s, s.blenders[0]!, { t: 'guess', cell: 3 });
    states.push(s);
    for (const st of states) {
      for (let seat = 0; seat < 6; seat++) {
        const v = JSON.parse(JSON.stringify({ pub: publicView(st), priv: privateView(st, seat) }));
        expect(parseView(v), st.phase).toEqual(v);
      }
    }
    const st = states[2]!;
    const good = JSON.parse(JSON.stringify({ pub: publicView(st), priv: privateView(st, 0) }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.seen = [true]));
    bad((v) => (v.pub.scores[0] = 'x'));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.pub.topic = 9999));
    bad((v) => (v.pub.order = [0, 0, 1, 2, 3, 4]));
    bad((v) => (v.pub.clues = ['a']));
    bad((v) => (v.pub.clues[0] = 'x'.repeat(100)));
    bad((v) => (v.priv = { blender: false, word: 99 }));
    bad((v) => (v.priv = { blender: true, mates: [99] }));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 5 }));
    bad((v) => (v.pub.result = { void: false }));
    bad((v) => (v.pub.revote = { cands: [1], secured: [] }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans and rejects junk', () => {
    expect(parseAction({ t: 'seen' })).toEqual({ t: 'seen' });
    expect(parseAction({ t: 'clue', text: '  hello \n world​ ' })).toEqual({ t: 'clue', text: 'hello world' });
    expect(parseAction({ t: 'clue', text: 'x'.repeat(100) })).toEqual({ t: 'clue', text: 'x'.repeat(24) });
    expect(parseAction({ t: 'vote', target: 3 })).toEqual({ t: 'vote', target: 3 });
    for (const x of [null, 5, 'seen', {}, { t: 'nope' }, { t: 'clue' }, { t: 'clue', text: '   ' }, { t: 'clue', text: 5 }, { t: 'vote', target: -1 }, { t: 'vote', target: 1.5 }, { t: 'guess', cell: 16 }, { t: 'guess', cell: -1 }, { t: 'guess' }]) {
      expect(parseAction(x)).toBeNull();
    }
  });

  it('settings parse clamps junk', () => {
    expect(parseSettings({ rounds: 99, clues: 'x', discuss: 5, tie: 1, blenders: 7, adult: 'y' })).toEqual({ rounds: 5, clues: 'typed', discuss: 60, tie: 'revote', blenders: 1, adult: false });
    expect(parseSettings(null)).toEqual(game.settings.defaults);
  });

  it('size budgets at bigRoomMax (24 players, 2 Blenders): public <= 24 KB, private <= 300 bytes', () => {
    let s = init(players(24), { ...base, blenders: 2, adult: true }, 5, T0);
    const check = (st: BIState) => {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 24; seat++) expect(jsonSize(privateView(st, seat))).toBeLessThanOrEqual(300);
    };
    check(s);
    for (let i = 0; i < 24; i++) s = must(s, i, { t: 'seen' });
    while (s.phase === 'clues') s = must(s, s.order[s.turn]!, { t: 'clue', text: `abcdefghijklmnopqrstuv${String.fromCharCode(97 + s.turn)}z` });
    check(s);
    s = tick(s, T0 + 10_000_000)!;
    check(s);
    s = everyoneVotes(s, s.blenders[0]!);
    check(s);
    s = tick(s, T0 + 30_000_000)!;
    check(s);
    expect(s.phase).toBe('result');
  });

  it('game definition flags', () => {
    expect(game.minPlayers).toBe(3);
    expect(game.maxPlayers).toBe(12);
    expect(game.bigRoomMax).toBe(24);
    expect(game.passAndPlay).toBe(true);
    expect(game.hiddenInfo).toBe(true);
    expect(game.engine.bot).toBeUndefined();
  });
});

describe('blend in clues', () => {
  const chart = ['Hot Dog', 'Cherry', 'Jalapeño', 'Ant', 'Knife', 'Rain', 'Crow\'s Nest', 'Yo-yo', 'Mouse', 'Grapes'];
  const why = (text: string, said: (string | null)[] = []) => clueProblem(text, chart, said)?.why ?? null;

  it('refuses chart words in every plain disguise, and clues that contain one', () => {
    for (const t of ['cherry', 'CHERRIES', 'Chérry', 'cher-ry', 'jalapeno', 'jalapenos', 'hotdog', 'hot dog', 'Hot-Dogs', 'dog', 'ants', 'knives', 'raincoat', 'rainy', 'train', 'anteater', 'yoyo', 'mice', 'dormouse', 'grape', 'grapefruit', 'nest', 'crowsnest', 'my cherry']) expect(why(t), t).toBe('chart');
    for (const t of ['red', 'sausage', 'plant', 'giant', 'wet', 'sharp', 'sci-fi', "rock'n'roll", 'Über', 'मीठा', '1969', 'U2']) expect(why(t), t).toBe(null);
  });

  it('one word only, and no clue twice', () => {
    for (const t of ['two words', 'two/words', 'two,words', 'two_words', 'a.b.c', 'a-b-c-d']) expect(why(t), t).toBe('words');
    for (const t of ['!!!', '🔥', 'рed', '<b>']) expect(why(t), t).toBe('letters');
    expect(why('Juice', ['juicy', '', null, 'juices'])).toBe('repeat');
    expect(why('juicy', ['juice', SAID, ''])).toBe(null);
    for (const p of ['cherry', 'two words', '🔥'] as const) expect(problemText(clueProblem(p, chart, [])!)).not.toMatch(/secret/);
  });

  it('every chart can still be hinted at, and all 16 words of every chart are refused alike', () => {
    for (let t = 0; t < TOPIC_COUNT; t++) {
      const words = topicAt(t).words;
      for (const w of words) for (const v of [w, w.toUpperCase(), `${w}s`, w.replace(/ /g, '')]) expect(clueProblem(v, words, [])?.why, v).toBe('chart');
      expect(clueProblem('zigzag', words, [])).toBe(null);
    }
  });

  it('the engine refuses the same clues whoever gives them and whatever the secret is: trying words tells the Blender nothing', () => {
    const s = clueing(5, 7);
    const words = topicAt(s.topic).words;
    const cur = s.order[0]!;
    for (const blender of [cur, s.order[1]!]) {
      for (let secret = 0; secret < 16; secret++) {
        const t: BIState = { ...s, secret, blenders: [blender] };
        for (const w of words) expect(apply(t, cur, { t: 'clue', text: w }, T0), w).toBeNull();
        expect(apply(t, cur, { t: 'clue', text: 'zigzag' }, T0)).not.toBeNull();
      }
    }
    const t = must(s, cur, { t: 'clue', text: 'zigzag' });
    expect(apply(t, s.order[1]!, { t: 'clue', text: 'ZigZags' }, T0)).toBeNull();
    expect(apply(t, s.order[1]!, { t: 'clue', text: 'zig zig' }, T0)).toBeNull();
  });

  it('no clue in time, a clue said aloud and a clue not given yet are three different things', () => {
    const typed = tick(clueing(4, 2), T0 + CLUE_MS)!;
    expect(typed.clues).toEqual(['', null, null, null]);
    const aloud = clueing(4, 2, { clues: 'spoken' });
    expect(must(aloud, aloud.order[0]!, { t: 'done' }).clues[0]).toBe(SAID);
    expect(tick(aloud, T0 + CLUE_MS)!.clues[0]).toBe('');
    expect(tick(clueing(4, 2, {}, 'pass'), T0 + 99 * CLUE_MS)).toBeNull(); // one phone: no clock
    expect(SAID.length).toBeLessThanOrEqual(CLUE_MAX);
  });

  it('the first turn goes round the table and does not depend on the Blender', () => {
    let first = 0;
    for (let seed = 0; seed < 600; seed++) {
      const s = init(players(5), base, seed, T0);
      if (s.order[0] === s.blenders[0]) first++;
    }
    expect(first).toBeGreaterThan(80); // 1 in 5: 120
    expect(first).toBeLessThan(165);
    let s = init(players(4), { ...base, rounds: 5 }, 3, T0);
    const starts = [s.order[0]!];
    for (let r = 0; r < 3; r++) {
      s = apply({ ...s, phase: 'result', result: null }, 0, { t: 'next' }, T0)!;
      starts.push(s.order[0]!);
    }
    expect(new Set(starts).size).toBe(4);
  });
});

describe('blend in votes', () => {
  const vote = (s: BIState, v: Record<number, number>) => {
    for (const [a, b] of Object.entries(v)) s = must(s, +a, { t: 'vote', target: b });
    return tick(s, T0 + 9e6)!;
  };

  it('nobody votes: nobody is accused and the Blender gets away', () => {
    for (const tie of ['turn', 'revote'] as const) {
      let s = tick(voting(4, 9, { tie }), T0 + 9e6)!;
      expect(s).toMatchObject({ phase: 'verdict', accused: [], guessers: [], verdict: { kind: 'none' } });
      s = tick(s, T0 + 9e6 + VERDICT_MS)!;
      expect(s.result).toMatchObject({ accused: [], how: ['free'], townWins: false });
      expect(s.scores[s.blenders[0]!]).toBe(2);
      expect(story(s.result!, publicView(s), (x) => `P${x}`)).toContain('Nobody was accused.');
    }
  });

  it('two Blenders, votes for one player only: the second seat stays empty', () => {
    const s0 = voting(10, 21, { blenders: 2 });
    const [b1, b2] = s0.blenders as [number, number];
    const others = nonBlenders(s0);
    const s = vote(s0, { [others[0]!]: b1, [others[1]!]: b1 });
    expect(s.accused).toEqual([b1]);
    const t = tick(settle(s), T0 + 99e6)!;
    expect(t.result!.how).toEqual([b1, b2].map((b) => (b === b1 ? 'lost' : 'free')));
  });

  it('a revote nobody takes part in accuses only whoever was sure already', () => {
    const s0 = voting(10, 21, { blenders: 2, tie: 'revote' });
    const o = nonBlenders(s0);
    let s = vote(s0, { [o[0]!]: o[1]!, [o[2]!]: o[1]!, [o[1]!]: o[2]!, [o[3]!]: o[4]! });
    expect(s).toMatchObject({ phase: 'verdict', verdict: { kind: 'tie' }, accused: [] });
    expect(s.revote!.secured).toEqual([o[1]]);
    expect(new Set(s.revote!.cands)).toEqual(new Set([o[2], o[4]]));
    s = tick(settle(s), T0 + 99e6)!;
    expect(s.accused).toEqual([o[1]]);
  });

  it('pass and play: a tie, the accusation and the result are on the shared screen before the phone moves on', () => {
    let s = giveClues(clueing(4, 4, { tie: 'revote' }, 'pass'));
    s = must(s, 0, { t: 'ready' });
    const pass = () => summary(publicView(s)).passTo;
    expect(pass()).toBe(0);
    const [a, b, c, d] = [0, 1, 2, 3];
    for (const [v, t] of [[a, b], [b, a], [c, a], [d, b]] as const) {
      expect(pass()).toBe(v);
      s = must(s, v!, { t: 'vote', target: t! });
    }
    expect(s.phase).toBe('verdict');
    expect(pass()).toBeNull();
    expect(tick(s, T0 + 9e9)).toBeNull();
    s = settle(s);
    expect(pass()).toBe(0);
    s = { ...s, blenders: [a!] };
    for (const [v, t] of [[a, b], [b, a], [c, a], [d, a]] as const) s = must(s, v!, { t: 'vote', target: t! });
    expect(pass()).toBeNull();
    s = settle(s);
    expect(s.phase).toBe('guess');
    expect(pass()).toBe(a); // the caught Blender gets the phone
    s = must(s, a!, { t: 'guess', cell: s.secret });
    expect(s.phase).toBe('result');
    expect(pass()).toBeNull();
  });
});

describe('blend in, players leaving', () => {
  const two = (phase: 'clues' | 'vote') => (phase === 'vote' ? voting(11, 21, { blenders: 2, tie: 'revote' }) : clueing(11, 21, { blenders: 2 }));

  it('two Blenders, one leaves: one is looked for, and nothing points at the other', () => {
    for (const phase of ['clues', 'vote'] as const) {
      const s = two(phase);
      const [b1, b2] = s.blenders as [number, number];
      const t = leave(s, b1, T0)!;
      const p = publicView(t);
      expect(p).toMatchObject({ k: 1, outed: [b1] });
      expect(privateView(t, b2)).toEqual({ blender: true, mates: [] });
      // The same public view, whoever the other one is.
      const swapped = { ...t, blenders: [b1, nonBlenders(s)[0]!] };
      expect(JSON.stringify(publicView(swapped))).toBe(JSON.stringify(p));
      // Somebody ordinary leaving changes nothing about the count.
      expect(publicView(leave(s, nonBlenders(s)[0]!, T0)!)).toMatchObject({ k: 2, outed: [] });
    }
    let t = leave(two('vote'), two('vote').blenders[0]!, T0)!;
    const b = t.blenders.find((x) => !t.gone[x])!;
    for (const i of nonBlenders(t)) t = must(t, i, { t: 'vote', target: b });
    t = must(t, b, { t: 'vote', target: nonBlenders(t)[0]! });
    expect(t.accused).toEqual([b]);
    t = tick(settle(t), T0 + 99e6)!;
    expect(t.result).toMatchObject({ townWins: true });
    expect(new Set(t.result!.how)).toEqual(new Set(['lost', 'left']));
    expect(headline(t.result!, (x) => `P${x}`)).toBe(`P${b} was caught`);
  });

  it('a vote for somebody who leaves can be given again; a revote with one name left is over', () => {
    let s = voting(5, 11, { tie: 'revote' });
    const o = nonBlenders(s);
    s = must(s, o[0]!, { t: 'vote', target: o[1]! });
    s = leave(s, o[1]!, T0)!;
    expect(publicView(s).voted[o[0]!]).toBe(false);
    s = must(s, o[0]!, { t: 'vote', target: o[2]! });
    let u = voting(5, 11, { tie: 'revote' });
    for (const [v, t] of [[o[0], o[1]], [o[1], o[0]], [o[2], o[0]], [o[3], o[1]], [u.blenders[0], o[2]]] as const) u = must(u, v!, { t: 'vote', target: t! });
    expect(u.verdict!.kind).toBe('tie');
    expect(leave(u, o[0]!, T0)).toMatchObject({ phase: 'verdict', accused: [o[1]], revote: null });
    expect(leave(settle(u), o[0]!, T0)).toMatchObject({ phase: 'verdict', accused: [o[1]], revote: null });
  });

  it('a caught Blender who leaves has lost; one who leaves before the count makes the round void, and it is played again', () => {
    let s = voting(5, 11);
    const b = s.blenders[0]!;
    for (const i of nonBlenders(s)) s = must(s, i, { t: 'vote', target: b });
    s = must(s, b, { t: 'vote', target: nonBlenders(s)[0]! });
    for (const t of [s, settle(s)]) {
      const r = leave(t, b, T0)!;
      expect(r).toMatchObject({ phase: 'result', result: { void: false, townWins: true, how: ['lost'] } });
      expect(r.scores.reduce((x, y) => x + y, 0)).toBe(8);
      expect(r.scores[b]).toBe(0);
    }
    const v = leave(clueing(5, 11), b, T0)!;
    expect(v).toMatchObject({ phase: 'result', round: 1, hist: [], result: { void: true } });
    expect(must(v, nonBlenders(v)[0]!, { t: 'next' })).toMatchObject({ phase: 'look', round: 1 });
  });

  it('under three players the match ends, says so, and counts only finished rounds', () => {
    for (const s of [init(players(3), base, 1, T0), clueing(3, 1), giveClues(clueing(3, 1)), voting(3, 1)]) {
      for (let seat = 0; seat < 3; seat++) {
        const t = leave(s, seat, T0)!;
        expect(t, s.phase).toMatchObject({ phase: 'over', end: 'tooFew', result: { void: true, secret: s.secret } });
        const o = summary(publicView(t)).outcome!;
        expect(o).toMatchObject({ winners: [], title: 'The match ended early' });
        expect(o.text).toBe('Fewer than 3 players are left, so the match stopped early. No round was finished.');
        expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(t), priv: null })))).not.toBeNull();
      }
    }
  });

  it('someone who left never wins and has no place, even with the best score', () => {
    let s = voting(4, 8);
    const b = s.blenders[0]!;
    s = everyoneVotes(s, nonBlenders(s)[0]!); // Blender: 2 points
    s = leave(s, b, T0)!;
    expect(s.phase).toBe('result');
    s = must(s, nonBlenders(s)[0]!, { t: 'next' });
    expect(s.phase).toBe('look'); // three left
    s = leave({ ...s, scores: s.scores.map((_, i) => (i === b ? 2 : i === nonBlenders(s)[0] ? 1 : 0)) }, nonBlenders(s)[2]!, T0)!;
    const p = publicView(s);
    const o = summary(p).outcome!;
    expect(o.winners).not.toContain(b);
    const list = ranking(p.scores, p.gone);
    expect(list[list.length - 1]!.place).toBeNull();
    expect(list.find((x) => x.seat === b)!.place).toBeNull();
    expect(list[0]!.place).toBe(1);
  });

  it('never stalls: whoever leaves, in whatever phase, the match still reaches its end by the clock', () => {
    for (let seed = 1; seed < 60; seed++) {
      for (const n of [4, 11]) {
        let s = init(players(n), { ...base, blenders: 2, tie: 'revote' }, seed, T0);
        let now = T0;
        const rng = (k: number) => (seed * 7919 + guard * 104729) % k;
        let guard = 0;
        while (s.phase !== 'over' && guard++ < 400) {
          if (rng(9) === 0) s = leave(s, rng(n), now) ?? s;
          const sum = summary(publicView(s));
          if (s.phase === 'over') break;
          for (const seat of sum.toAct) if ((s.phase === 'vote' && s.votes[seat]! < 0) || s.phase === 'look') s = apply(s, seat, s.phase === 'look' ? { t: 'seen' } : { t: 'vote', target: (seat + 1 + rng(3)) % n }, now) ?? s;
          expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, 0) }))), `${s.phase} ${seed}`).not.toBeNull();
          now += 100_000;
          s = tick(s, now) ?? s;
        }
        expect(s.phase).toBe('over');
      }
    }
  });
});

describe('blend in secrecy', () => {
  it('two games that differ only in the secret word or the Blender look the same to everyone else until the reveal', () => {
    const walk = (secret: number, blender: number) => {
      const fix = (s: BIState): BIState => ({ ...s, secret, blenders: [blender] });
      const out: BIState[] = [];
      let s = fix(init(players(5), { ...base, tie: 'revote' }, 7, T0));
      out.push(s);
      for (let i = 0; i < 5; i++) s = must(s, i, { t: 'seen' });
      out.push(s);
      while (s.phase === 'clues') out.push((s = must(s, s.order[s.turn]!, { t: 'clue', text: `w${s.turn}` })));
      for (let i = 0; i < 3; i++) out.push((s = must(s, i, { t: 'ready' })));
      for (const [v, t] of [[0, 1], [1, 0], [2, 0], [3, 1], [4, 2]] as const) out.push((s = must(s, v, { t: 'vote', target: t })));
      expect(s.verdict!.kind).toBe('tie');
      out.push((s = settle(s)));
      for (const [v, t] of [[0, 1], [1, 0], [2, 0]] as const) out.push((s = must(s, v, { t: 'vote', target: t })));
      out.push(leave(s, 2, T0)!);
      return out;
    };
    const a = walk(3, 4);
    const otherWord = walk(9, 4);
    const otherBlender = walk(3, 3);
    a.forEach((s, i) => {
      for (const o of [otherWord[i]!, otherBlender[i]!]) expect(JSON.stringify(publicView(o)), s.phase).toBe(JSON.stringify(publicView(s)));
      expect(JSON.stringify(privateView(otherWord[i]!, 4))).toBe(JSON.stringify(privateView(s, 4))); // the Blender learns nothing
      for (const seat of [0, 1]) expect(JSON.stringify(privateView(otherBlender[i]!, seat))).toBe(JSON.stringify(privateView(s, seat)));
      expect(JSON.stringify(summary(publicView(otherBlender[i]!)))).toBe(JSON.stringify(summary(publicView(s))));
    });
  });
});

describe('blend in full matches (MatchRunner, manual mode)', () => {
  const run = (n: number, st: BISettings, mode: 'online' | 'pass' = 'online') =>
    it(`${n} players, ${st.clues} clues, ${st.blenders} blender(s), ${mode}`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), st, { manual: true, now: () => clock, seed: n * 13 + st.blenders, mode });
      const gs = () => r.state as BIState;
      let guard = 0;
      while (!r.over && guard++ < 3000) {
        const s = gs();
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        const sum = r.summary();
        switch (s.phase) {
          case 'look':
            expect(r.submit(sum.passTo!, { t: 'seen' })).toBe(true);
            break;
          case 'clues': {
            const cur = s.order[s.turn]!;
            if (s.round === 1 && s.turn === 0 && mode !== 'pass') {
              clock += CLUE_MS; // first player dawdles
              r.tick();
            } else expect(r.submit(cur, s.spoken ? { t: 'done' } : { t: 'clue', text: `hint${s.turn}` })).toBe(true);
            break;
          }
          case 'discuss':
            if (s.round === 2) expect(r.submit(sum.toAct[0]!, { t: 'ready' })).toBe(true);
            if (gs().phase === 'discuss' && s.round !== 2) {
              clock += 91_000;
              r.tick();
            } else if (gs().phase === 'discuss') for (const seat of r.summary().toAct) r.submit(seat, { t: 'ready' });
            break;
          case 'vote': {
            // Round 1: catch the Blender; round 2: accuse an innocent; later: clock runs out.
            const target = s.round === 1 ? s.blenders[0]! : (s.blenders[0]! + 1) % n;
            if (s.round >= 3 && mode !== 'pass') {
              clock += VOTE_MS;
              r.tick();
              break;
            }
            if (s.revote) {
              for (const seat of sum.toAct) r.submit(seat, { t: 'vote', target: s.revote.cands.find((c) => c !== seat)! });
              break;
            }
            for (const seat of sum.toAct) r.submit(seat, { t: 'vote', target: seat === target ? (target + 1) % n : target });
            break;
          }
          case 'verdict':
            expect(r.submit(sum.toAct[0]!, { t: 'next' })).toBe(true);
            break;
          case 'guess':
            for (const seat of sum.toAct) r.submit(seat, { t: 'guess', cell: s.round === 1 ? (s.secret + 1) % 16 : s.secret });
            break;
          case 'result':
            expect(r.submit(0, { t: 'next' })).toBe(true);
            break;
          case 'over':
            break;
        }
      }
      expect(r.over).toBe(true);
      expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
      expect(gs().scores.some((x) => x > 0)).toBe(true);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  run(3, base);
  run(7, { ...base, clues: 'spoken', tie: 'revote' });
  run(12, { ...base, blenders: 2, discuss: 90 });
  run(5, base, 'pass');
});
