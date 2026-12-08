import { describe, expect, it } from 'vitest';
import game from '../src/games/blend-in';
import { apply, blenderCount, CLUE_MS, GUESS_MS, init, leave, lookMs, parseAction, parseSettings, parseView, privateView, publicView, RESULT_MS, summary, tick, topicAt, TOPIC_COUNT, VOTE_MS, type BIAction, type BISettings, type BIState } from '../src/games/blend-in/engine';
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
const nonBlenders = (s: BIState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.blenders.includes(i));
/** Everybody votes `target` except the target (who votes someone else). */
function everyoneVotes(s: BIState, target: number): BIState {
  for (let i = 0; i < s.n; i++) if (s.votes[i]! < 0 && !s.gone[i]) s = must(s, i, { t: 'vote', target: i === target ? (target + 1) % s.n : target });
  return s;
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

  it('discuss ends when everyone is ready or the timer runs out', () => {
    let s = giveClues(clueing(4, 5));
    for (let i = 0; i < 3; i++) s = must(s, i, { t: 'ready' });
    expect(s.phase).toBe('discuss');
    expect(apply(s, 0, { t: 'ready' }, T0)).toBeNull();
    s = must(s, 3, { t: 'ready' });
    expect(s.phase).toBe('vote');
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
    expect(t.phase === 'guess' || t.phase === 'result').toBe(true);
    expect(t.accused.length).toBe(1);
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
    expect(s.phase).toBe('vote');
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
    v = tick(v, T0 + GUESS_MS * 3)!;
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
    let s = clueing(5, 13);
    const cur = s.order[0]!;
    s = leave(s, cur, T0)!;
    expect(s.turn).toBe(1);
    const later = s.order[3]!;
    s = leave(s, later, T0)!;
    s = giveClues(s);
    expect(s.clues[3]).toBe('');
    // vote: waiting on the last voter, who leaves
    s = tick(s, T0 + 10_000_000)!;
    const live = [0, 1, 2, 3, 4].filter((i) => !s.gone[i]);
    const target = live.find((i) => !s.blenders.includes(i))!;
    for (const v of live.slice(0, -1)) s = must(s, v, { t: 'vote', target: v === target ? live.find((x) => x !== target)! : target });
    expect(s.phase).toBe('vote');
    s = leave(s, live[live.length - 1]!, T0)!;
    expect(s.phase === 'result' || s.phase === 'guess').toBe(true);
    // Blender leaves: round is void, nobody scores
    const t = leave(clueing(5, 13), clueing(5, 13).blenders[0]!, T0)!;
    expect(t.phase).toBe('result');
    expect(t.result!.void).toBe(true);
    expect(t.scores.every((x) => x === 0)).toBe(true);
    // fewer than two players: match over
    let u = clueing(3, 1);
    u = leave(u, 0, T0)!;
    u = leave(u, 1, T0) ?? u;
    expect(u.phase === 'over' || u.phase === 'result').toBe(true);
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
    while (s.phase === 'clues') s = must(s, s.order[s.turn]!, { t: 'clue', text: 'abcdefghijklmnopqrstuvwx' });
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
            if (s.round === 1 && s.turn === 0) {
              clock += CLUE_MS; // first player dawdles
              r.tick();
            } else expect(r.submit(cur, s.spoken ? { t: 'done' } : { t: 'clue', text: `hint ${s.turn}` })).toBe(true);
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
            for (const seat of sum.toAct) r.submit(seat, { t: 'vote', target: seat === target ? (target + 1) % n : target });
            break;
          }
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
