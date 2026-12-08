import { describe, expect, it } from 'vitest';
import game from '../src/games/undercover';
import { apply, FINAL_MS, init, leave, parseAction, parseView, privateView, publicView, RESULT_MS, revealMs, spyCount, summary, tick, VOTE_MS, type UCAction, type UCState } from '../src/games/undercover/engine';
import { LOCATIONS } from '../src/games/undercover/locations';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings = { minutes: 5 as const, rounds: 3 as const, spies: 'auto' as const };
const T0 = 1_000_000;

/** Apply or fail the test. */
function must(s: UCState, seat: number, a: UCAction, now = T0): UCState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}

/** A started round: everyone has seen their role. */
function talking(n: number, seed = 1): UCState {
  let s = init(players(n), settings, seed, T0);
  for (let i = 0; i < n; i++) s = must(s, i, { t: 'seen' });
  expect(s.phase).toBe('talk');
  return s;
}
const town = (s: UCState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => !s.spies.includes(i));

describe('undercover rules', () => {
  it('deals one location, roles for the town and the right number of spies', () => {
    for (const n of [3, 5, 8, 12, 30]) {
      const s = init(players(n), settings, 42, T0);
      expect(s.spies.length).toBe(spyCount(n, 'auto'));
      expect(new Set(s.spies).size).toBe(s.spies.length);
      for (let i = 0; i < n; i++) expect(s.roles[i]! >= 0).toBe(!s.spies.includes(i));
      expect(s.loc).toBeGreaterThanOrEqual(0);
      expect(s.loc).toBeLessThan(LOCATIONS.length);
    }
    expect(spyCount(30, 'auto')).toBe(3);
    expect(spyCount(15, 'auto')).toBe(2);
    expect(spyCount(4, 3)).toBe(1); // capped by a third of the table
  });

  it('reveal ends when everyone has seen their role, or by timeout', () => {
    let s = init(players(4), settings, 3, T0);
    expect(summary(publicView(s)).passTo).toBe(0);
    s = must(s, 0, { t: 'seen' });
    expect(apply(s, 0, { t: 'seen' }, T0)).toBeNull();
    expect(summary(publicView(s)).passTo).toBe(1);
    expect(tick(s, T0 + 1000)).toBeNull();
    const t = tick(s, T0 + revealMs(4))!;
    expect(t.phase).toBe('talk');
  });

  it('pass & play: the role reveal never times out (the phone goes round)', () => {
    const s = init(players(4), settings, 3, T0, 'pass');
    expect(tick(s, T0 + 10 * revealMs(4))).toBeNull();
    expect(publicView(s).timer).toBeNull();
  });

  it('a unanimous accusation of a spy wins the round for the town (+1, accuser +2)', () => {
    const s = talking(5);
    const spy = s.spies[0]!;
    const accuser = town(s)[0]!;
    let t = must(s, accuser, { t: 'accuse', target: spy });
    expect(t.phase).toBe('vote');
    expect(apply(t, spy, { t: 'vote', yes: false }, T0)).toBeNull(); // the accused does not vote
    for (const i of town(t)) if (i !== accuser) t = must(t, i, { t: 'vote', yes: true });
    expect(t.phase).toBe('result');
    expect(t.result).toMatchObject({ kind: 'caught', townWins: true, who: spy, by: accuser });
    expect(t.scores[accuser]).toBe(2);
    expect(t.scores[spy]).toBe(0);
    expect(town(t).filter((i) => i !== accuser).every((i) => t.scores[i] === 1)).toBe(true);
  });

  it('accusing an innocent player gives the spies the round; a "no" vote fails and resumes the clock', () => {
    const s = talking(5);
    const [a, b, c] = town(s);
    let t = must(s, a!, { t: 'accuse', target: b! }, T0 + 60_000);
    expect(apply(t, a!, { t: 'accuse', target: c! }, T0)).toBeNull();
    t = must(t, c!, { t: 'vote', yes: false }, T0 + 61_000);
    // still waiting for others
    expect(t.phase).toBe('vote');
    for (let i = 0; i < t.n; i++) if (i !== b && t.accuse!.votes[i] === null) t = must(t, i, { t: 'vote', yes: true }, T0 + 62_000);
    expect(t.phase).toBe('talk');
    expect(t.lastVote).toMatchObject({ target: b, no: [c] });
    expect(t.clock.limitMs).toBe(5 * 60_000 - 60_000); // paused at the accusation
    expect(apply(t, a!, { t: 'accuse', target: c! }, T0)).toBeNull(); // once per round
    // Now unanimous on an innocent.
    t = must(t, c!, { t: 'accuse', target: a! }, T0 + 70_000);
    for (let i = 0; i < t.n; i++) if (i !== a && t.accuse!.votes[i] === null) t = must(t, i, { t: 'vote', yes: true }, T0 + 71_000);
    expect(t.result).toMatchObject({ kind: 'wrongAccuse', townWins: false });
    for (const sp of t.spies) expect(t.scores[sp]).toBe(2);
  });

  it('a vote times out as "no"', () => {
    const s = talking(4);
    const [a, b] = town(s);
    const t = must(s, a!, { t: 'accuse', target: b! });
    const u = tick(t, T0 + VOTE_MS)!;
    expect(u.phase).toBe('talk');
    expect(u.lastVote!.no.length).toBeGreaterThan(0);
  });

  it('the spy can guess the location: right = +4 for that spy, wrong = town wins', () => {
    const s = talking(6);
    const spy = s.spies[0]!;
    expect(apply(s, town(s)[0]!, { t: 'guess', loc: s.loc }, T0)).toBeNull(); // only spies guess
    const right = must(s, spy, { t: 'guess', loc: s.loc });
    expect(right.result).toMatchObject({ kind: 'spyGuessed', townWins: false, guess: s.loc });
    expect(right.scores[spy]).toBe(4);
    const wrong = must(s, spy, { t: 'guess', loc: (s.loc + 1) % LOCATIONS.length });
    expect(wrong.result).toMatchObject({ kind: 'spyMissed', townWins: true });
  });

  it('when the clock runs out, the final vote reveals the most-voted player', () => {
    const s = talking(5);
    let t = tick(s, T0 + 5 * 60_000)!;
    expect(t.phase).toBe('final');
    const spy = t.spies[0]!;
    for (let i = 0; i < t.n; i++) t = must(t, i, { t: 'final', target: i === spy ? (spy + 1) % t.n : spy });
    expect(t.result).toMatchObject({ kind: 'finalCaught', who: spy, townWins: true });
    // A timed-out final vote with no votes is a miss.
    const u = tick(tick(talking(5), T0 + 5 * 60_000)!, T0 + 5 * 60_000 + FINAL_MS)!;
    expect(u.result).toMatchObject({ kind: 'finalMissed', who: null, townWins: false });
  });

  it('plays the configured number of rounds, then is over with the top scorers as winners', () => {
    let s = talking(4);
    for (let r = 1; r <= 3; r++) {
      expect(s.round).toBe(r);
      s = must(s, s.spies[0]!, { t: 'guess', loc: s.loc });
      s = r < 3 ? must(s, 0, { t: 'next' }) : tick(s, T0 + RESULT_MS)!;
      if (r < 3) for (let i = 0; i < s.n; i++) s = must(s, i, { t: 'seen' });
    }
    expect(s.phase).toBe('over');
    const sum = summary(publicView(s));
    expect(sum.outcome).not.toBeNull();
    const top = Math.max(...s.scores);
    expect(sum.outcome!.winners).toEqual(s.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0));
  });

  it('leave(): skips a gone player in votes; all spies gone ends the round', () => {
    const s = talking(5);
    const [a, b, c] = town(s);
    let t = must(s, a!, { t: 'accuse', target: s.spies[0]! });
    for (const i of town(t)) if (i !== a && i !== c) t = must(t, i, { t: 'vote', yes: true });
    expect(t.phase).toBe('vote'); // waiting for c
    t = leave(t, c!, T0)!;
    expect(t.phase).toBe('result'); // c no longer needed: unanimous
    expect(t.result!.delta[c!]).toBe(0);
    const u = leave(talking(5), talking(5).spies[0]!, T0)!;
    expect(u.result!.kind).toBe('spiesLeft');
    // accuser leaving voids the accusation
    const v = leave(must(talking(5), b!, { t: 'accuse', target: a! }), b!, T0)!;
    expect(v.phase).toBe('talk');
    expect(v.accuse).toBeNull();
  });
});

describe('undercover views', () => {
  it('private redaction: spies never see the location; nobody sees anyone else\'s role', () => {
    const s = talking(8, 9);
    const pubJson = JSON.stringify(publicView(s));
    expect(pubJson).not.toContain('"loc"');
    expect(pubJson).not.toContain('"roles"');
    expect(pubJson).not.toContain('"spies"');
    for (let seat = 0; seat < s.n; seat++) {
      const priv = privateView(s, seat)!;
      const json = JSON.stringify({ pub: publicView(s), priv });
      if (s.spies.includes(seat)) {
        expect(priv).toEqual({ spy: true, fellow: s.spies.filter((x) => x !== seat) });
        expect(json).not.toContain('"loc"');
        expect(json).not.toContain('"role"');
      } else {
        expect(priv).toEqual({ spy: false, loc: s.loc, role: s.roles[seat] });
        expect(json).not.toContain('fellow');
      }
    }
    // After the round the public view reveals the location and the spies.
    const r = must(s, s.spies[0]!, { t: 'guess', loc: 0 });
    expect(publicView(r).result).toMatchObject({ loc: s.loc, spies: s.spies });
  });

  it('parseView accepts real views and rejects malformed ones', () => {
    const s = talking(6);
    for (let seat = 0; seat < 6; seat++) {
      const v = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) }));
      expect(parseView(v)).toEqual(v);
    }
    const good = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, 0) }));
    expect(parseView({ pub: publicView(s), priv: null })).not.toBeNull();
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.seen = [true]));
    bad((v) => (v.pub.scores[0] = 'x'));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.priv = { spy: false, loc: 999, role: 0 }));
    bad((v) => (v.priv = { spy: true, fellow: [99] }));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 5 }));
    bad((v) => (v.pub.result = { kind: 'caught' }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction rejects junk', () => {
    expect(parseAction({ t: 'seen' })).toEqual({ t: 'seen' });
    expect(parseAction({ t: 'accuse', target: 2 })).toEqual({ t: 'accuse', target: 2 });
    for (const x of [null, 5, 'seen', {}, { t: 'nope' }, { t: 'accuse', target: -1 }, { t: 'accuse', target: 1.5 }, { t: 'vote', yes: 'yes' }, { t: 'guess', loc: LOCATIONS.length }, { t: 'final' }]) {
      expect(parseAction(x)).toBeNull();
    }
  });

  it('big-room sized match (30 players): 3 spies, public view <= 24 KB, private views <= 300 bytes', () => {
    const s = talking(30, 5);
    expect(s.spies.length).toBe(3);
    let t = must(s, town(s)[0]!, { t: 'accuse', target: town(s)[1]! });
    for (const st of [s, t, tick(s, T0 + 5 * 60_000)!]) {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 30; seat++) expect(jsonSize(privateView(st, seat))).toBeLessThanOrEqual(300);
    }
    t = must(s, s.spies[0]!, { t: 'guess', loc: 0 });
    expect(jsonSize(publicView(t))).toBeLessThanOrEqual(24 * 1024);
  });

  it('game definition flags', () => {
    expect(game.minPlayers).toBe(3);
    expect(game.maxPlayers).toBe(12);
    expect(game.bigRoomMax).toBe(30);
    expect(game.passAndPlay).toBe(true);
    expect(game.engine.bot).toBeUndefined();
    expect(game.settings.parse({ minutes: 99, rounds: 'x', spies: 7 })).toEqual(game.settings.defaults);
  });
});

describe('undercover full matches (MatchRunner, manual mode)', () => {
  for (const n of [3, 8, 12]) {
    it(`${n} players`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { minutes: 5, rounds: 3, spies: 'auto' }, { manual: true, now: () => clock, seed: n * 7 });
      const st = () => r.state as UCState;
      let guard = 0;
      while (!r.over && guard++ < 500) {
        const s = st();
        const v = r.view(null) as { pub: ReturnType<typeof publicView> };
        const sum = game.engine.summary(v.pub);
        // Every view parses, for everyone.
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        switch (s.phase) {
          case 'reveal':
            expect(r.submit(sum.passTo!, { t: 'seen' })).toBe(true);
            break;
          case 'talk': {
            // Vary the endings by round: accuse the spy, accuse an innocent, let the clock run out.
            const tw = town(s);
            if (s.round === 1) expect(r.submit(tw[0]!, { t: 'accuse', target: s.spies[0]! })).toBe(true);
            else if (s.round === 2 && n > 3) expect(r.submit(tw[0]!, { t: 'accuse', target: tw[1]! })).toBe(true);
            else {
              clock += 5 * 60_000;
              r.tick();
            }
            break;
          }
          case 'vote':
            for (const seat of sum.toAct) r.submit(seat, { t: 'vote', yes: true });
            break;
          case 'final':
            for (const seat of sum.toAct) r.submit(seat, { t: 'final', target: seat === 0 ? 1 : 0 });
            break;
          case 'result':
            expect(r.submit(0, { t: 'next' })).toBe(true);
            break;
          case 'over':
            break;
        }
      }
      expect(r.over).toBe(true);
      const out = r.summary().outcome!;
      expect(out.winners.length).toBeGreaterThan(0);
      expect(st().scores.some((x) => x > 0)).toBe(true);
      // Over: nobody holds secrets any more.
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
