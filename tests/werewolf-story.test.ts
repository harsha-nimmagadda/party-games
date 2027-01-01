import { describe, expect, it } from 'vitest';
import {
  apply, dayMs, DEFAULT_SETTINGS, engine, HEALER, HUNTER, init, leave, NONE, parseView, privateView, publicView, SEER, SKIP, summary, tick, trimLog, VERDICT_MS, VILLAGER, WOLF,
  type LogEntry, type WWAction, type WWSettings, type WWState,
} from '../src/games/werewolf/engine';
import { bestNose, cardFace, fate, story, voteLine } from '../src/games/werewolf/words';
import { LINES } from '../src/games/werewolf/lines';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';

const T0 = 1_000_000;
const people = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const name = (s: number): string => `P${s}`;

/** A match with the roles laid out by hand, at the start of night 1. */
function deal(roles: number[], st: Partial<WWSettings> = {}, mode: 'online' | 'pass' | 'big' = 'online'): WWState {
  let s: WWState = { ...init(people(roles.length), { ...DEFAULT_SETTINGS, hunter: true, ...st }, 3, T0, mode), roles };
  for (let i = 0; i < roles.length; i++) s = apply(s, i, { t: 'seen' }, T0)!;
  return s;
}
function must(s: WWState, seat: number, a: WWAction): WWState {
  const t = apply(s, seat, a, T0);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const living = (s: WWState): number[] => s.alive.flatMap((a, i) => (a ? [i] : []));
function night(s: WWState, picks: Record<number, number> = {}): WWState {
  for (const i of living(s)) s = must(must(s, i, { t: 'night', target: picks[i] ?? SKIP }), i, { t: 'done' });
  return s;
}
function vote(s: WWState, votes: Record<number, number>): WWState {
  if (s.phase === 'day') for (const i of living(s)) if (s.phase === 'day') s = must(s, i, { t: 'ready', on: true });
  for (const i of living(s)) if (s.phase === 'vote' && s.votes[i] === NONE) s = must(s, i, { t: 'vote', target: votes[i] ?? SKIP });
  return s;
}
const gone = (s: WWState, seat: number): WWState => leave(s, seat, T0)!;
//            0     1     2       3       4         5         6         7
const R8 = [WOLF, SEER, HEALER, HUNTER, VILLAGER, VILLAGER, VILLAGER, VILLAGER];
const all = (n: number, t: number): Record<number, number> => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, i === t ? SKIP : t]));

describe('werewolf: the hunter', () => {
  it('a banished hunter who leaves during the verdict is not waited for', () => {
    const v = vote(night(deal(R8)), all(8, 3));
    expect(v.phase).toBe('verdict');
    const left = gone(v, 3);
    expect(left.phase).toBe('verdict');
    expect(tick(left, T0 + VERDICT_MS)!.phase).toBe('night');
    expect(must(left, 0, { t: 'next' }).phase).toBe('night');
  });

  it('a hunter who leaves while aiming, or before dying, is not waited for either', () => {
    expect(gone(night(deal(R8), { 0: 3 }), 3).phase).toBe('day');
    const aiming = must(vote(night(deal(R8)), all(8, 3)), 0, { t: 'next' });
    expect(aiming.phase).toBe('hunter');
    expect(gone(aiming, 3).phase).toBe('verdict');
    // Leaving alive is not a death that lets the hunter shoot.
    expect(gone(night(deal(R8)), 3).phase).toBe('day');
    // Gone at night, while the wolves were on them.
    const n = gone(must(deal(R8), 0, { t: 'night', target: 3 }), 3);
    expect(n.phase).toBe('night');
    expect(tick(n, T0 + 60_000)!.phase).toBe('day');
    // Gone during the vote with votes on them: those voters are asked again.
    let b = vote(night(deal(R8)), {});
    b = night(must(b, 0, { t: 'next' }));
    for (const i of living(b)) if (b.phase === 'day') b = must(b, i, { t: 'ready', on: true });
    b = must(b, 4, { t: 'vote', target: 3 });
    expect(gone(b, 3).votes[4]).toBe(NONE);
  });

  it('with "dead see all roles" the hunter sees them only after the shot', () => {
    const s = deal(R8, { deadSee: true });
    const verdict = vote(night(s), all(8, 3));
    expect(privateView(verdict, 3)).toEqual({ r: HUNTER });
    const aim = must(verdict, 0, { t: 'next' });
    expect(aim.phase).toBe('hunter');
    expect(privateView(aim, 3)).toEqual({ r: HUNTER });
    expect(privateView(must(aim, 3, { t: 'shoot', target: 4 }), 3)!.all).toEqual(R8);
    const dawn = night(deal(R8, { deadSee: true }, 'pass'), { 0: 3 });
    expect(dawn.phase).toBe('dawn');
    expect(privateView(dawn, 3)).toEqual({ r: HUNTER });
    expect(privateView(night(s, { 0: 3 }), 3)).toEqual({ r: HUNTER });
  });

  it('the shot is shown to everybody before the next night, and may decide the match', () => {
    const aim = must(vote(night(deal(R8)), all(8, 3)), 0, { t: 'next' });
    const shot = must(aim, 3, { t: 'shoot', target: 5 });
    expect(shot.phase).toBe('verdict');
    expect(shot.news.map((e) => e.k)).toEqual(['voted', 'shot']);
    expect(must(shot, 0, { t: 'next' }).phase).toBe('night');
    const won = must(aim, 3, { t: 'shoot', target: 0 });
    expect(won.winner).toBe('village');
    expect(summary(publicView(won)).outcome!.text).toContain('last arrow');
  });

  it('the shot counts before the wolves win by numbers', () => {
    const five = [WOLF, WOLF, HUNTER, VILLAGER, VILLAGER];
    const s = night(deal(five), { 0: 2, 1: 2 }); // 2 wolves against 2
    expect(s.phase).toBe('hunter');
    expect(must(s, 2, { t: 'shoot', target: 0 }).phase).toBe('day');
    expect(must(s, 2, { t: 'shoot', target: SKIP }).winner).toBe('wolves');
  });
});

describe('werewolf: people who leave', () => {
  it('the victim leaves at night: everybody who chose them chooses again, whatever their role', () => {
    let s = deal(R8);
    for (const i of [0, 1, 2, 4, 5]) s = must(must(s, i, { t: 'night', target: 7 }), i, { t: 'done' });
    s = must(must(s, 6, { t: 'night', target: 1 }), 6, { t: 'done' });
    const t = gone(s, 7);
    expect(t.phase).toBe('night');
    expect([0, 1, 2, 4, 5].map((i) => [t.picks[i], t.acted[i]])).toEqual(Array(5).fill([NONE, false]));
    expect(t.acted[6]).toBe(true);
    expect(must(t, 0, { t: 'night', target: 4 }).picks[0]).toBe(4);
    // The same number wakes up, whoever they are.
    expect(publicView(t).asleep).toBe(1);
    // The seer gets another look.
    expect(privateView(must(t, 1, { t: 'night', target: 0 }), 1)!.look).toBe(0);
    expect(tick(t, T0 + 60_000)!.phase).toBe('day'); // nobody chose again: no hang
  });

  it('any role leaving in any phase neither stalls nor leaks the match', () => {
    const states: WWState[] = [];
    let s: WWState = { ...init(people(8), { ...DEFAULT_SETTINGS, hunter: true, reveal: false }, 3, T0), roles: R8 };
    states.push(s);
    s = deal(R8, { reveal: false });
    states.push(s, must(s, 0, { t: 'night', target: 4 }));
    s = night(s, { 0: 4 });
    states.push(s);
    for (const i of living(s)) if (s.phase === 'day') s = must(s, i, { t: 'ready', on: true });
    states.push(s);
    s = vote(s, all(8, 3));
    states.push(s, must(s, 0, { t: 'next' }));
    for (const st of states)
      for (let seat = 0; seat < 8; seat++) {
        let t = gone(st, seat);
        expect(privateView(t, seat)).toBeNull();
        expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(t), priv: privateView(t, 1) })))).not.toBeNull();
        // (A hunter who took aim is known to all.)
        if (t.phase !== 'over' && !t.known[seat]) expect(publicView(t).roles[seat], `${st.phase} ${seat}`).toBe(-1);
        expect(publicView(t).log === null).toBe(t.phase !== 'over');
        let now = T0;
        for (let k = 0; k < 200 && t.phase !== 'over'; k++) {
          now += 400_000;
          const phase = t.phase;
          t = tick(t, now)!;
          expect(t, `${phase} ends by itself`).not.toBeNull();
          if (k === 4) break;
        }
      }
  });

  it('the last wolf leaving ends the match and says so; leavers never win', () => {
    const w = gone(night(deal(R8)), 0);
    expect(w.winner).toBe('village');
    const o = summary(publicView(gone(night(gone(deal(R8), 6)), 0))).outcome!;
    expect(o.text).toBe('The last werewolf left the village.');
    expect(o.winners).toEqual([1, 2, 3, 4, 5, 7]);
    let s = deal([WOLF, WOLF, VILLAGER, VILLAGER, VILLAGER]);
    s = gone(s, 2);
    expect(s.winner).toBe('wolves');
    expect(summary(publicView(s)).outcome!.text).toContain('2 werewolves against 2 others');
  });

  it('dawn still tells who left in the night, next to the victim', () => {
    const s = night(gone(deal(R8), 7), { 0: 4 });
    expect(s.news.map((e) => e.k)).toEqual(['left', 'killed']);
  });
});

describe('werewolf: votes', () => {
  it('nobody voting, a tie, and too few votes', () => {
    const d = night(deal(R8));
    const none = vote(d, {});
    expect(none.news[0]!.k).toBe('novote');
    expect(voteLine(none.lastVotes!, none.lastOf, -1, true, name)).toBe('Nobody voted for anyone.');
    const tie = vote(d, { 0: 1, 2: 1, 3: 1, 4: 1, 1: 0, 5: 0, 6: 0, 7: 0 });
    expect(tie.news[0]!.k).toBe('novote');
    expect(voteLine(tie.lastVotes!, tie.lastOf, -1, true, name)).toBe('A tie: P0 and P1 had 4 votes each.');
    const few = vote(d, { 0: 1 });
    expect(voteLine(few.lastVotes!, few.lastOf, -1, true, name)).toBe('P1 had 1 vote, but 5 of 8 were needed.');
    const p = vote(night(deal(R8, { rule: 'plurality' })), { 0: 1, 2: 1, 3: 4, 5: 4 });
    expect(p.news[0]!.k).toBe('novote');
  });

  it('the only accused is not asked, and a second accused who leaves does not stall them', () => {
    let s = night(deal(R8));
    s = must(must(s, 0, { t: 'nominate', target: 5 }), 1, { t: 'nominate', target: 6 });
    for (const i of living(s)) if (s.phase === 'day') s = must(s, i, { t: 'ready', on: true });
    expect(s.votes[5]).toBe(NONE);
    const t = gone(s, 6);
    expect(t.votes[5]).toBe(SKIP);
    expect(publicView(t).voted[5]).toBe(true);
    for (const i of [0, 1, 2, 3, 4, 7]) s = must(s, i, { t: 'vote', target: 6 });
    expect(gone(s, 6).votes.filter((v) => v === NONE).length).toBe(7); // six ask again, and the leaver
  });
});

describe('werewolf: nothing leaks', () => {
  /** The same table with the roles of two players swapped, everybody doing the same. */
  const swap = (a: number, b: number): number[] => R8.map((r, i) => (i === a ? R8[b]! : i === b ? R8[a]! : r));
  const pairs: [number, number][] = [[0, 4], [1, 4], [2, 4], [3, 4], [0, 1], [1, 2], [0, 2], [0, 3]];

  it('every phase: public view and other seats are identical for two tables that differ in who is who', () => {
    for (const [a, b] of pairs) {
      const A = deal(R8, { reveal: false });
      const B = deal(swap(a, b), { reveal: false });
      // What the seer has learned is theirs to know.
      const mine = (x: WWState, i: number): string => JSON.stringify({ ...privateView(x, i), checks: '' });
      const same = (x: WWState, y: WWState, note: string): void => {
        expect(JSON.stringify(publicView(x)), `${note} ${a}/${b}`).toBe(JSON.stringify(publicView(y)));
        expect(JSON.stringify(summary(publicView(x)))).toBe(JSON.stringify(summary(publicView(y))));
        for (let i = 0; i < 8; i++) if (i !== a && i !== b && R8[i] !== WOLF) expect(mine(x, i), `${note} seat ${i}`).toBe(mine(y, i));
      };
      same(A, B, 'night');
      // Everybody chooses the same odd things: themselves, the pack, twice, and changes their mind. Nothing is ever refused.
      const script: [number, WWAction][] = Array.from({ length: 8 }, (_, i): [number, WWAction][] => [[i, { t: 'night', target: i }], [i, { t: 'night', target: 0 === i ? 4 : 0 }], [i, { t: 'night', target: i === 6 ? 7 : 6 }], [i, { t: 'night', target: i }], [i, { t: 'done' }]]).flat();
      let [x, y] = [A, B];
      for (const [seat, act] of script) {
        const [nx, ny] = [apply(x, seat, act, T0), apply(y, seat, act, T0)];
        expect(nx === null, JSON.stringify(act)).toBe(ny === null);
        x = nx ?? x;
        y = ny ?? y;
        same(x, y, 'night');
      }
      expect(x.phase).toBe('day');
      same(x, y, 'day');
      [x, y] = [vote(x, {}), vote(y, {})];
      same(x, y, 'verdict');
      // Second night: the healer's repeat is not refused.
      [x, y] = [must(x, 0, { t: 'next' }), must(y, 0, { t: 'next' })];
      for (let i = 0; i < 8; i++) [x, y] = [must(x, i, { t: 'night', target: i }), must(y, i, { t: 'night', target: i })];
      same(x, y, 'night 2');
    }
  });

  it('a pack that is slow or split looks like anybody else', () => {
    const s = deal([WOLF, WOLF, SEER, HEALER, VILLAGER, VILLAGER, VILLAGER, VILLAGER]);
    const wolfLast = must(must(s, 4, { t: 'night', target: 5 }), 4, { t: 'done' });
    const wolfFirst = must(must(s, 0, { t: 'night', target: 5 }), 0, { t: 'done' });
    expect(publicView(wolfLast)).toEqual(publicView(wolfFirst));
  });

  it('the card has the same build for every role, in every phase', () => {
    for (const st of [{ ...init(people(8), { ...DEFAULT_SETTINGS, hunter: true }, 1, T0), roles: R8 }, deal(R8), night(deal(R8))])
      for (let i = 0; i < 8; i++) {
        const f = cardFace(publicView(st), privateView(st, i)!, i, name);
        expect(f.lines.length).toBe(3);
        expect(f.lines.every((l) => l.length > 0)).toBe(true);
      }
  });

  it('a quiet dawn reads the same after a rescue and after a night without a hunt', () => {
    const saved = night(deal(R8), { 0: 4, 2: 4 });
    const idle = night(deal(R8));
    expect(JSON.stringify(publicView(saved))).toBe(JSON.stringify(publicView(idle)));
    expect(LINES.peace.every((l) => !/guard|watch|sav|held/i.test(l('', '')))).toBe(true);
  });
});

describe('werewolf: the story', () => {
  it('stays with the host until the end, then tells everything', () => {
    let s = night(deal(R8), { 0: 4, 1: 0, 2: 4, 5: 0 });
    expect(publicView(s).log).toBeNull();
    s = vote(s, { 0: 5, 1: 0 });
    s = night(must(s, 1, { t: 'next' }), { 0: 4, 5: 0, 6: 1 });
    expect(publicView(s).nose).toBeNull();
    s = vote(s, all(8, 0));
    const p = publicView(s);
    const v = parseView(JSON.parse(JSON.stringify({ pub: p, priv: null })))!.pub;
    expect(v).toEqual(p);
    const text = story(v, name).map((c) => `${c.title}: ${c.lines.join(' ')}`);
    expect(text).toEqual([
      'Night 1: The werewolf chose P4. The healer guarded P4, and that saved a life. The seer looked at P0: a werewolf. Nobody was killed.',
      'Day 1: A tie: P0 and P5 had 1 vote each. Nobody was banished.',
      'Night 2: The werewolf chose P4. P4, a villager, did not wake up.',
      'Day 2: P0 had 6 of 7 votes. P0, a werewolf, was banished.',
    ]);
    expect(bestNose(v)).toEqual({ seats: [5], hit: 2, all: 2 });
    expect([fate(v, 0, name), fate(v, 4, name), fate(v, 7, name)]).toEqual(['banished on day 2', 'killed in night 2', 'survived']);
  });

  it('fits 24 KB with 50 players and endless days, dropping the oldest details first', () => {
    const roles = Array.from({ length: 50 }, (_, i) => (i < 12 ? WOLF : i === 12 ? SEER : i === 13 ? HEALER : i === 14 ? HUNTER : VILLAGER));
    let s = deal(roles, {}, 'big');
    const log: LogEntry[] = [];
    for (let d = 1; d <= 400; d++) log.push({ k: 'n', d, w: 40, g: 40, c: 41, x: -1, t: true }, { k: 'v', d, v: Array(50).fill(44), of: 50, x: -1 });
    s = { ...s, log, phase: 'over', winner: 'wolves' };
    expect(jsonSize({ pub: publicView(s), priv: null })).toBeLessThanOrEqual(24 * 1024);
    expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(s), priv: null })))).not.toBeNull();
    const kept = trimLog(log);
    expect(kept[kept.length - 1]).toEqual(log[log.length - 1]);
  });

  it('private views stay within 300 bytes with 50 players, a pack of 12 and a seer who knows everybody', () => {
    const roles = Array.from({ length: 50 }, (_, i) => (i >= 38 ? WOLF : i === 12 ? SEER : i === 13 ? HEALER : i === 14 ? HUNTER : VILLAGER));
    let s = deal(roles, { deadSee: true }, 'big');
    for (let i = 38; i < 50; i++) s = must(s, i, { t: 'night', target: 36 });
    s = { ...s, checks: roles.map((r) => (r === WOLF ? 1 : 0)) };
    const dead = { ...s, alive: s.alive.map((_, i) => i > 20) };
    for (const st of [s, dead]) for (let i = 0; i < 50; i++) expect(jsonSize(privateView(st, i)), `seat ${i}`).toBeLessThanOrEqual(300);
  });
});

describe('werewolf: one phone', () => {
  it('the table sees a killed hunter before the hunter gets the phone, and nothing runs out', () => {
    let s = night(deal(R8, {}, 'pass'), { 0: 3 });
    expect([s.phase, s.timer, summary(publicView(s)).passTo ?? null]).toEqual(['dawn', null, null]);
    s = must(s, 0, { t: 'next' });
    expect([s.phase, s.timer, summary(publicView(s)).passTo]).toEqual(['hunter', null, 3]);
    s = must(s, 3, { t: 'shoot', target: 4 });
    expect([s.phase, summary(publicView(s)).passTo ?? null]).toEqual(['day', null]);
    expect(s.news.map((e) => e.k)).toEqual(['killed', 'shot']);
  });

  it('the day clock rings but does not take the phone away from the talk', () => {
    const d = night(deal(R8, {}, 'pass'));
    expect(d.timer!.limitMs).toBe(dayMs(8, 'auto'));
    const up = tick(d, T0 + dayMs(8, 'auto'))!;
    expect([up.phase, up.timer]).toEqual(['day', null]);
    const v = must(up, 0, { t: 'ready', on: true });
    expect(v.phase).toBe('vote');
    const verdict = vote(v, {});
    expect([verdict.phase, verdict.timer]).toEqual(['verdict', null]);
  });

  it('the clock fits the table', () => {
    expect([5, 8, 16, 50].map((n) => dayMs(n, 'auto') / 1000)).toEqual([135, 180, 300, 360]);
    expect(dayMs(5, 2)).toBe(120_000);
    expect(engine.bot).toBeUndefined();
  });
});
