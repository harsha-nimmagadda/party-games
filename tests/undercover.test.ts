import { ranking } from '../src/games/undercover/words';
import { describe, expect, it } from 'vitest';
import { needed, shortList, tally } from '../src/games/_secret/count';
import game from '../src/games/undercover';
import {
  apply, askable, autoMinutes, FINAL_MS, IDLE_MS, init, LAST_CALL_MS, leave, matchMinutes, parseAction, parseView, privateView, publicView, RESULT_MS, revealMs, spyCount, summary, tick, VOTE_MS, yesNeeded,
  type Phase, type UCAction, type UCSettings, type UCState,
} from '../src/games/undercover/engine';
import { LOCATIONS, NAME_MAX, PER_PLATFORM, PLATFORMS, QUESTIONS, ROLE_CARDS, roleText } from '../src/games/undercover/locations';
import { headline, reason, story } from '../src/games/undercover/words';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings: UCSettings = { minutes: 5, rounds: 3, spies: 'auto' };
const T0 = 1_000_000;
const MIN5 = 5 * 60_000;

/** Apply or fail the test. */
function must(s: UCState, seat: number, a: UCAction, now = T0): UCState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
function talking(n: number, seed = 1, st: UCSettings = settings): UCState {
  let s = init(players(n), st, seed, T0);
  for (let i = 0; i < n; i++) s = must(s, i, { t: 'seen' });
  expect(s.phase).toBe('talk');
  return s;
}
const all = (s: UCState) => Array.from({ length: s.n }, (_, i) => i);
const town = (s: UCState) => all(s).filter((i) => !s.spies.includes(i) && !s.gone[i]);
/** Everybody who still has to vote says the same. */
function voteAll(s: UCState, yes: boolean | ((seat: number) => boolean), now = T0): UCState {
  let t = s;
  for (const i of summary(publicView(s)).toAct) if (t.phase === 'vote') t = must(t, i, { t: 'vote', yes: typeof yes === 'boolean' ? yes : yes(i) }, now);
  return t;
}
const toFinal = (s: UCState): UCState => tick(s, T0 + MIN5)!;

describe('undercover: dealing', () => {
  it('deals one place, a role for everybody else and the right number of spies', () => {
    for (const n of [3, 5, 8, 12, 30]) {
      const s = init(players(n), settings, 42, T0);
      expect(s.spies.length).toBe(spyCount(n, 'auto'));
      for (let i = 0; i < n; i++) expect(s.roles[i]! >= 0).toBe(!s.spies.includes(i));
      const roles = town(s).map((i) => roleText(s.loc, s.roles[i]!));
      expect(new Set(roles).size).toBe(roles.length); // nobody shares a ticket, even with 30 players
    }
    expect([10, 11, 20, 21, 30].map((n) => spyCount(n, 'auto'))).toEqual([1, 2, 2, 3, 3]);
    expect(spyCount(4, 3)).toBe(1); // at most a third of the table
  });

  it('tickets: everybody has looked, or the time is up', () => {
    let s = init(players(4), settings, 3, T0);
    s = must(s, 0, { t: 'seen' });
    expect(apply(s, 0, { t: 'seen' }, T0)).toBeNull();
    expect(tick(s, T0 + revealMs(1) - 1)).toBeNull();
    expect(tick(s, T0 + revealMs(1))!.phase).toBe('talk');
  });

  it('the clock fits the table and the match stays short', () => {
    expect([3, 8, 12, 30].map(autoMinutes)).toEqual([3, 5, 7, 9]);
    expect(game.settings.defaults).toEqual({ minutes: 'auto', rounds: 3, spies: 'auto' });
    for (let n = 3; n <= 12; n++) expect(matchMinutes(n, game.settings.defaults)).toBeLessThanOrEqual(26);
    expect(talking(8, 1, { ...settings, minutes: 'auto' }).clock.limitMs).toBe(MIN5);
    expect(game.settings.summary(game.settings.defaults)).toContain('14 to 26');
  });
});

describe('undercover: whose turn it is to ask', () => {
  it('whoever is asked asks next, but not straight back', () => {
    const s = talking(5);
    const a = s.ask.by;
    const [b, c] = all(s).filter((i) => i !== a);
    expect(apply(s, b!, { t: 'ask', target: c! }, T0)).toBeNull();
    expect(apply(s, a, { t: 'ask', target: a }, T0)).toBeNull();
    const t = must(s, a, { t: 'ask', target: b! });
    expect(t.ask).toMatchObject({ by: b, prev: a });
    expect(askable(publicView(t))).not.toContain(a);
    expect(apply(t, b!, { t: 'ask', target: a }, T0)).toBeNull();
    must(t, b!, { t: 'ask', target: c! });
  });

  it('three players may ask back; an idle turn can be taken over', () => {
    const s = talking(3);
    const a = s.ask.by;
    const [b, c] = all(s).filter((i) => i !== a);
    const t = must(s, a, { t: 'ask', target: b! });
    expect(askable(publicView(t))).toContain(a);
    expect(apply(t, c!, { t: 'take' }, T0 + IDLE_MS - 1)).toBeNull();
    expect(must(t, c!, { t: 'take' }, T0 + IDLE_MS).ask.by).toBe(c);
  });
});

describe('undercover: accusations', () => {
  it('needs more than two thirds of the voters', () => {
    expect([2, 3, 4, 5, 6, 11, 29].map(yesNeeded)).toEqual([2, 3, 3, 4, 5, 8, 20]);
  });

  it('a spy is caught: 1 point for the others, 2 for the accuser', () => {
    const s = talking(5);
    const spy = s.spies[0]!;
    const by = town(s)[0]!;
    let t = must(s, by, { t: 'accuse', target: spy });
    expect(t.phase).toBe('vote');
    expect(publicView(t).accuse).toMatchObject({ by, target: spy, need: 3 });
    expect(apply(t, spy, { t: 'vote', yes: false }, T0)).toBeNull(); // the accused does not vote
    expect(apply(t, by, { t: 'vote', yes: false }, T0)).toBeNull(); // the accuser stands by it
    expect(apply(t, spy, { t: 'guess', loc: s.loc }, T0)).toBeNull(); // too late to name the place
    t = voteAll(t, (i) => i !== town(s)[1]); // one "no" does not save the spy
    expect(t.result).toMatchObject({ kind: 'caught', who: spy, vote: { by, no: [town(s)[1]] } });
    expect(t.scores).toEqual(all(t).map((i) => (i === spy ? 0 : i === by ? 2 : 1)));
  });

  it('a second spy cannot block the vote alone', () => {
    const s = talking(12, 4);
    const [a, b] = s.spies;
    const t = voteAll(must(s, town(s)[0]!, { t: 'accuse', target: a! }), (i) => i !== b);
    expect(t.result!.kind).toBe('caught');
  });

  it('innocent: 2 points for each spy; failed: the clock goes on where it stopped; once per round', () => {
    const s = talking(5);
    const [a, b, c] = town(s);
    let t = must(s, a!, { t: 'accuse', target: b! }, T0 + 60_000);
    expect(publicView(t).talkLeft).toBe(MIN5 - 60_000);
    t = voteAll(t, false, T0 + 80_000);
    expect(t.phase).toBe('talk');
    expect(t.lastVote).toMatchObject({ target: b, yes: [a], need: 3 });
    expect(t.clock.limitMs).toBe(MIN5 - 60_000); // stopped while they voted
    expect(apply(t, a!, { t: 'accuse', target: c! }, T0)).toBeNull();
    t = voteAll(must(t, c!, { t: 'accuse', target: a! }, T0 + 90_000), true);
    expect(t.result).toMatchObject({ kind: 'wrongAccuse' });
    expect(t.scores).toEqual(all(t).map((i) => (t.spies.includes(i) ? 2 : 0)));
  });

  it('a vote in the last second leaves the spy time to name the place', () => {
    const s = talking(5);
    const [a, b] = town(s);
    const t = voteAll(must(s, a!, { t: 'accuse', target: b! }, T0 + MIN5 - 500), false);
    expect(t.clock.limitMs).toBe(LAST_CALL_MS);
    expect(must(t, t.spies[0]!, { t: 'guess', loc: t.loc }).result!.kind).toBe('spyGuessed');
  });

  it('absent voters are left out after the time, if at least half have voted', () => {
    const s = talking(7);
    const [a, b, c] = town(s);
    const spy = s.spies[0]!;
    let t = must(s, a!, { t: 'accuse', target: spy });
    expect(tick(t, T0 + VOTE_MS - 1)).toBeNull();
    t = must(t, b!, { t: 'vote', yes: true });
    // Two of six: not enough people.
    const few = tick(t, T0 + VOTE_MS)!;
    expect(few.phase).toBe('talk');
    expect(few.lastVote!.need).toBeGreaterThan(few.lastVote!.yes.length);
    t = must(t, c!, { t: 'vote', yes: true });
    expect(tick(t, T0 + VOTE_MS)!.result).toMatchObject({ kind: 'caught' });
    // An accuser can never decide alone.
    const three = talking(3);
    const u = must(three, town(three)[0]!, { t: 'accuse', target: three.spies[0]! });
    expect(tick(u, T0 + VOTE_MS)!.phase).toBe('talk');
  });
});

describe('undercover: naming the place and the last vote', () => {
  it('right: 4 points for that spy, 2 for the others; wrong: 1 for everybody else', () => {
    const s = talking(12, 2);
    const [x, y] = s.spies;
    expect(apply(s, town(s)[0]!, { t: 'guess', loc: s.loc }, T0)).toBeNull();
    const right = must(s, x!, { t: 'guess', loc: s.loc });
    expect(right.result).toMatchObject({ kind: 'spyGuessed', guess: s.loc, who: x });
    expect([right.scores[x!], right.scores[y!], right.scores[town(s)[0]!]]).toEqual([4, 2, 0]);
    const wrong = must(s, x!, { t: 'guess', loc: (s.loc + 1) % LOCATIONS.length });
    expect(wrong.scores).toEqual(all(s).map((i) => (s.spies.includes(i) ? 0 : 1)));
  });

  it('the clock runs out: most votes is turned over, a tie or silence lets the spy go', () => {
    const f = toFinal(talking(5));
    expect(f.phase).toBe('final');
    const spy = f.spies[0]!;
    expect(apply(f, spy, { t: 'guess', loc: f.loc }, T0)).toBeNull();
    expect(apply(f, 0, { t: 'final', target: 0 }, T0)).toBeNull();
    let t = f;
    for (let i = 0; i < 5; i++) t = must(t, i, { t: 'final', target: i === spy ? (spy + 1) % 5 : spy });
    expect(t.result).toMatchObject({ kind: 'finalCaught', who: spy });
    const silent = tick(f, T0 + MIN5 + FINAL_MS)!;
    expect(silent.result).toMatchObject({ kind: 'finalMissed', who: null });
    expect(story(silent.result!, (i) => `P${i}`)).toContain('Nobody voted.');
    // The missing ones do not count.
    const one = tick(must(f, town(f)[0]!, { t: 'final', target: spy }), T0 + MIN5 + FINAL_MS)!;
    expect(one.result!.kind).toBe('finalCaught');
    const [a, b] = town(f);
    const tie = tick(must(must(f, a!, { t: 'final', target: spy }), b!, { t: 'final', target: a! }), T0 + MIN5 + FINAL_MS)!;
    expect(tie.result).toMatchObject({ kind: 'finalMissed', who: null });
  });
});

describe('undercover: somebody leaves', () => {
  const spyOf = (s: UCState) => s.spies[0]!;

  it('a spy leaves: no points, unless there is another spy', () => {
    for (const make of [(s: UCState) => s, (s: UCState) => toFinal(s), (s: UCState) => must(s, town(s)[0]!, { t: 'accuse', target: spyOf(s) }), (s: UCState) => ({ ...s, phase: 'reveal' as const, seen: s.seen.map(() => false) })]) {
      const t = leave(make(talking(5)), spyOf(talking(5)), T0)!;
      expect(t.phase).toBe('result');
      expect(t.result!.kind).toBe('spiesLeft');
      expect(t.scores.every((x) => x === 0)).toBe(true);
    }
    const two = talking(12, 2);
    const t = leave(two, spyOf(two), T0)!;
    expect(t.phase).toBe('talk');
    expect(publicView(t).spyCount).toBe(2); // nobody is told that it was a spy
  });

  it('the accuser, the accused and the last voter', () => {
    const s = talking(6);
    const [a, b, c] = town(s);
    const v = must(s, a!, { t: 'accuse', target: b! }, T0 + 1000);
    const noAccuser = leave(v, a!, T0 + 2000)!;
    expect(noAccuser).toMatchObject({ phase: 'talk', accuse: null });
    expect(noAccuser.clock.limitMs).toBe(MIN5 - 1000);
    const noAccused = leave(v, b!, T0 + 2000)!;
    expect(noAccused.phase).toBe('talk');
    must(noAccused, a!, { t: 'accuse', target: c! }); // may accuse somebody else
    let w = must(s, a!, { t: 'accuse', target: spyOf(s) });
    for (const i of summary(publicView(w)).toAct) if (i !== c) w = must(w, i, { t: 'vote', yes: true });
    expect(w.phase).toBe('vote');
    w = leave(w, c!, T0)!;
    expect(w.result!.kind).toBe('caught');
    expect(w.result!.delta[c!]).toBe(0);
  });

  it('the last vote: votes for somebody who left are given back, with time to choose again', () => {
    let f = toFinal(talking(6));
    const [a, b, c] = town(f);
    f = must(f, a!, { t: 'final', target: b! });
    const late = T0 + MIN5 + FINAL_MS - 1000;
    const t = leave(f, b!, late)!;
    expect(t.final![a!]).toBe(-1);
    expect(summary(publicView(t)).toAct).toContain(a);
    expect(tick(t, late + 2000)).toBeNull();
    let u = f;
    for (const i of all(f)) if (i !== a && i !== c) u = must(u, i, { t: 'final', target: a! });
    expect(leave(u, c!, T0)!.result!.who).toBe(a); // they were the last one missing
  });

  it('the turn to ask moves on, and a ticket is not waited for', () => {
    const s = talking(5);
    const t = leave({ ...s, spies: [(s.ask.by + 1) % 5] }, s.ask.by, T0)!;
    expect(t.gone[t.ask.by]).toBe(false);
    let r = init(players(5), settings, 1, T0);
    const x = town(r)[0]!;
    for (let i = 0; i < 5; i++) if (i !== x) r = must(r, i, { t: 'seen' });
    expect(leave(r, x, T0)!.phase).toBe('talk');
  });

  it('fewer than three players: the match ends at once, in every phase, and says why', () => {
    const s = talking(3);
    const [a, b] = town(s);
    const v = must(s, a!, { t: 'accuse', target: spyOf(s) });
    const res = must(s, spyOf(s), { t: 'guess', loc: s.loc });
    const phases: [Phase, UCState][] = [['reveal', init(players(3), settings, 1, T0)], ['talk', s], ['vote', v], ['final', toFinal(s)], ['result', res]];
    for (const [phase, st] of phases) {
      expect(st.phase).toBe(phase);
      const t = leave(st, b!, T0)!;
      expect(t.phase).toBe('over');
      const o = summary(publicView(t)).outcome!;
      expect(o.text).toContain('only 2 are left');
      expect(tick(t, T0 + 1e9)).toBeNull();
      if (phase === 'result') expect(o.winners).toEqual(st.spies); // points made before still count
      else expect(t.scores).toEqual([0, 0, 0]);
      expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(t), priv: null })))).not.toBeNull();
      // The rest may leave too.
      expect(summary(publicView(leave(t, a!, T0)!)).outcome!.text).toContain('only 1 is left');
    }
    // A full match that somebody leaves at the very end did not stop early.
    const end = leave({ ...res, round: 3 }, b!, T0)!;
    expect(summary(publicView(end)).outcome!.text).not.toContain('stopped early');
  });

  it('a winner who left does not win', () => {
    let s = must(talking(5), spyOf(talking(5)), { t: 'guess', loc: talking(5).loc });
    s = leave({ ...s, round: 3 }, spyOf(s), T0)!;
    s = must(s, town(s)[0]!, { t: 'next' });
    expect(summary(publicView(s)).outcome!.winners).toEqual([]);
  });
});

describe('undercover: secrets', () => {
  /** A match in every phase, with the seats that may know something. */
  function everyPhase(n: number): UCState[] {
    const deal = init(players(n), settings, 9, T0);
    const s = talking(n, 9);
    const t = town(s);
    const asked = must(s, s.ask.by, { t: 'ask', target: askable(publicView(s))[0]! });
    const vote = must(s, t[0]!, { t: 'accuse', target: t[1]! });
    const failed = voteAll(vote, false);
    const final = toFinal(s);
    const started = [deal, s, asked, vote, failed, final, must(final, t[0]!, { t: 'final', target: t[1]! })];
    return [...started, ...started.map((x) => leave(x, t[2]!, T0)!)];
  }

  it('place, roles and spies reach only the seats entitled to them, in every phase, also after somebody left', () => {
    for (const n of [5, 12, 30]) {
      for (const s of everyPhase(n)) {
        expect(['result', 'over']).not.toContain(s.phase);
        const pub = publicView(s);
        // Another place, other spies and other roles give exactly the same public view and summary.
        const moved = { ...s, loc: (s.loc + 7) % LOCATIONS.length, spies: s.spies.map((x) => (x + 1) % n), roles: s.roles.map((r) => (r + 5) % ROLE_CARDS), usedLocs: [3], rng: 1 };
        expect(publicView(moved)).toEqual(pub);
        expect(summary(publicView(moved))).toEqual(summary(pub));
        for (let seat = 0; seat < n; seat++) {
          const priv = privateView(s, seat);
          if (s.gone[seat]) expect(priv).toBeNull(); // whoever takes over an empty seat learns nothing
          else if (s.spies.includes(seat)) expect(priv).toEqual({ spy: true, fellow: s.spies.filter((x) => x !== seat) });
          else expect(priv).toEqual({ spy: false, loc: s.loc, role: s.roles[seat] });
          expect(jsonSize(priv)).toBeLessThanOrEqual(300);
        }
        expect(jsonSize(pub)).toBeLessThanOrEqual(24 * 1024);
      }
    }
  });

  it('votes are secret until they are counted', () => {
    const s = talking(6);
    const [a, b, c] = town(s);
    const v = must(s, a!, { t: 'accuse', target: b! });
    expect(publicView(must(v, c!, { t: 'vote', yes: true }))).toEqual(publicView(must(v, c!, { t: 'vote', yes: false })));
    const f = toFinal(s);
    expect(publicView(must(f, a!, { t: 'final', target: b! }))).toEqual(publicView(must(f, a!, { t: 'final', target: c! })));
  });

  it('the result shows everything, private views are empty, and the next round is secret again', () => {
    const r = must(talking(8, 9), talking(8, 9).spies[0]!, { t: 'guess', loc: 0 });
    expect(publicView(r).result).toMatchObject({ loc: r.loc, spies: r.spies });
    for (let i = 0; i < 8; i++) expect(privateView(r, i)).toBeNull();
    const next = publicView(must(r, 0, { t: 'next' }));
    expect(next.result).toBeNull();
    expect(next.hist).toHaveLength(1);
  });

  it('parseView accepts real views and rejects malformed ones', () => {
    for (const s of [...everyPhase(6), must(talking(6), talking(6).spies[0]!, { t: 'guess', loc: 0 })]) {
      for (let seat = 0; seat < 6; seat++) {
        const v = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) }));
        expect(parseView(v)).toEqual(v);
      }
    }
    const good = JSON.parse(JSON.stringify({ pub: publicView(talking(6)), priv: null }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.phase = 'vote')); // a vote without an accusation
    bad((v) => (v.pub.phase = 'result')); // a result without a result
    bad((v) => (v.pub.seen = [true]));
    bad((v) => (v.pub.scores[0] = 'x'));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.pub.id = 5));
    bad((v) => (v.pub.ask.by = 6));
    bad((v) => (v.pub.look = 9));
    bad((v) => (v.pub.hist = [{}]));
    bad((v) => (v.priv = { spy: false, loc: 999, role: 0 }));
    bad((v) => (v.priv = { spy: false, loc: 0, role: ROLE_CARDS }));
    bad((v) => (v.priv = { spy: true, fellow: [99] }));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 5 }));
    bad((v) => (v.pub.result = { kind: 'caught' }));
    expect(parseView(null)).toBeNull();
  });

  it('parseAction rejects junk', () => {
    for (const a of [{ t: 'seen' }, { t: 'go' }, { t: 'look' }, { t: 'take' }, { t: 'ask', target: 2 }, { t: 'accuse', target: 2 }]) expect(parseAction({ ...a, extra: 1 })).toEqual(a);
    for (const x of [null, 5, 'seen', {}, { t: 'nope' }, { t: 'ask' }, { t: 'accuse', target: -1 }, { t: 'accuse', target: 1.5 }, { t: 'vote', yes: 'yes' }, { t: 'guess', loc: LOCATIONS.length }, { t: 'final' }]) expect(parseAction(x)).toBeNull();
  });
});

describe('undercover: pass & play', () => {
  it('tickets one by one, then the table starts the clock; no other timer runs', () => {
    let s = init(players(4), settings, 3, T0, 'pass');
    for (let i = 0; i < 4; i++) {
      expect(summary(publicView(s)).passTo).toBe(i);
      expect(publicView(s).timer).toBeNull();
      expect(tick(s, T0 + 1e9)).toBeNull();
      s = must(s, i, { t: 'seen' });
    }
    expect(s.phase).toBe('set');
    expect(summary(publicView(s)).passTo).toBeNull();
    s = must(s, 0, { t: 'go' });
    expect(publicView(s).timer!.limitMs).toBe(MIN5);
    // A second look goes through the curtain too, and the clock keeps running.
    const look = must(s, 2, { t: 'look' });
    expect(summary(publicView(look)).passTo).toBe(2);
    expect(summary(publicView(must(look, 2, { t: 'seen' }))).passTo).toBeNull();
    expect(tick(look, T0 + MIN5)).toMatchObject({ phase: 'final', look: null });
    // Votes wait for the people around the phone.
    const v = must(s, 0, { t: 'accuse', target: 1 });
    expect(tick(v, T0 + 1e9)).toBeNull();
    must(must(v, 2, { t: 'vote', yes: false }), 2, { t: 'vote', yes: true }); // a slip can be corrected
    let f = tick(s, T0 + MIN5)!;
    for (let i = 0; i < 4; i++) {
      expect(summary(publicView(f)).passTo).toBe(i);
      f = must(f, i, { t: 'final', target: (i + 1) % 4 });
    }
    // The result stays until somebody goes on, before the next curtain.
    expect(f.phase).toBe('result');
    expect(summary(publicView(f)).passTo).toBeNull();
    expect(tick(f, T0 + 1e9)).toBeNull();
    expect(summary(publicView(must(f, 0, { t: 'next' }))).passTo).toBe(0);
  });

  it('nobody can look again online', () => expect(apply(talking(4), 1, { t: 'look' }, T0)).toBeNull());
});

describe('undercover: content and words', () => {
  it('36 places on three platforms, each with twelve roles of its own; nothing twice', () => {
    expect(LOCATIONS).toHaveLength(PLATFORMS.length * PER_PLATFORM);
    expect(new Set(LOCATIONS.map((l) => l.name.toLowerCase())).size).toBe(LOCATIONS.length);
    for (const l of LOCATIONS) {
      expect(l.name.length, l.name).toBeLessThanOrEqual(NAME_MAX);
      expect(l.roles, l.name).toHaveLength(PER_PLATFORM);
      expect(new Set(l.roles.map((r) => r.toLowerCase())).size, l.name).toBe(PER_PLATFORM);
      for (const r of l.roles) expect(r.length, r).toBeLessThanOrEqual(26);
    }
    expect(ROLE_CARDS).toBeGreaterThanOrEqual(29);
    expect(new Set(QUESTIONS).size).toBe(QUESTIONS.length);
    // A question must not name a place.
    for (const q of QUESTIONS) for (const l of LOCATIONS) expect(q.toLowerCase()).not.toContain(l.name.toLowerCase());
  });

  it('every ending has a headline, a story and a reason without gaps', () => {
    const base = { loc: 0, spies: [1], who: 1 as number | null, guess: 2, vote: { by: 0, target: 1, yes: [0, 2], no: [], need: 2 }, picks: [1, 0, 1], delta: [0, 0, 0] };
    const name = (i: number) => ['Ann', 'Bob', 'Cy'][i]!;
    for (const kind of ['caught', 'wrongAccuse', 'spyGuessed', 'spyMissed', 'finalCaught', 'finalMissed', 'spiesLeft', 'tooFew'] as const) {
      for (const text of [headline({ ...base, kind }, name), story({ ...base, kind }, name), reason({ ...base, kind })]) {
        expect(text.length).toBeGreaterThan(5);
        expect(text).not.toMatch(/undefined|null|\?|—/);
      }
    }
  });

  it('game definition flags', () => {
    expect([game.minPlayers, game.maxPlayers, game.bigRoomMax, game.passAndPlay, game.hiddenInfo]).toEqual([3, 12, 30, true, true]);
    expect(game.engine.bot).toBeUndefined();
    expect(game.settings.parse({ minutes: 99, rounds: 'x', spies: 7 })).toEqual(game.settings.defaults);
  });
});

describe('secret kit: counting', () => {
  it('needed, tally and shortList', () => {
    expect([1, 2, 3, 4, 5].map((n) => needed(n, 1 / 2))).toEqual([1, 2, 2, 3, 3]);
    expect([3, 6, 9].map((n) => needed(n, 2 / 3))).toEqual([3, 5, 7]);
    expect(tally(4, [1, 2, 1, -1], [0, 1, 2, 3])).toEqual({ counts: [0, 2, 1, 0], top: 2, leaders: [1] });
    expect(tally(3, [1, 2, 9], [0, 1, 2]).leaders).toEqual([1, 2]);
    expect(tally(3, [-1, -1, -1], [0, 1, 2])).toMatchObject({ top: 0, leaders: [] });
    expect(tally(3, [1, 1, 1], [0]).top).toBe(1); // only the voters count
    expect([[], ['A'], ['A', 'B'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D']].map((l) => shortList(l))).toEqual(['', 'A', 'A and B', 'A, B and C', 'A, B and 2 more']);
  });
});

describe('undercover full matches (MatchRunner, manual mode)', () => {
  for (const [n, mode] of [[3, 'online'], [8, 'online'], [12, 'online'], [30, 'big'], [4, 'pass']] as const) {
    it(`${n} players, ${mode}`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), settings, { manual: true, now: () => clock, seed: n * 7, mode });
      const st = () => r.state as UCState;
      let guard = 0;
      while (!r.over && guard++ < 900) {
        const s = st();
        const sum = r.summary();
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        const tw = town(s);
        if (s.phase === 'reveal') expect(r.submit(sum.passTo!, { t: 'seen' })).toBe(true);
        else if (s.phase === 'set') expect(r.submit(0, { t: 'go' })).toBe(true);
        else if (s.phase === 'talk') {
          // A different ending each round.
          if (s.round === 1) expect(r.submit(tw[0]!, { t: 'accuse', target: s.spies[0]! })).toBe(true);
          else if (s.round === 2 && n > 3) expect(r.submit(tw[0]!, { t: 'accuse', target: tw[1]! })).toBe(true);
          else {
            clock += MIN5;
            r.tick();
          }
        } else if (s.phase === 'vote') for (const seat of sum.toAct) r.submit(seat, { t: 'vote', yes: true });
        else if (s.phase === 'final') for (const seat of sum.toAct) r.submit(seat, { t: 'final', target: seat === 0 ? 1 : 0 });
        else if (s.round === 1) r.submit(0, { t: 'next' });
        else if (mode === 'pass') r.submit(0, { t: 'next' });
        else {
          clock += RESULT_MS;
          r.tick();
        }
      }
      expect(r.over).toBe(true);
      expect(st().hist).toHaveLength(3);
      expect(jsonSize(r.pub())).toBeLessThanOrEqual(24 * 1024);
      expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
      const sums = st().hist.reduce((a, x) => a.map((v, i) => v + x.delta[i]!), Array<number>(n).fill(0));
      expect(sums).toEqual(st().scores); // the rounds add up to the final table
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});

describe('undercover: the final table', () => {
  it('gives places only to players who are still here, and lists leavers last', () => {
    expect(ranking([0, 2, 5, 1], [false, true, true, false])).toEqual([
      { seat: 3, place: 1 },
      { seat: 0, place: 2 },
      { seat: 2, place: null },
      { seat: 1, place: null },
    ]);
    expect(ranking([1, 3, 3], [false, false, false]).map((r) => r.place)).toEqual([1, 1, 3]);
  });
});
