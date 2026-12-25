import { describe, expect, it } from 'vitest';
import game from '../src/games/forbidden-words';
import { ADULT, ADULT_COUNT, CARDS, FAMILY, FAMILY_COUNT } from '../src/games/forbidden-words/cards';
import { apply, HOLD_AFTER_BUZZ_MS, HOLD_MS, init, leave, parseAction, parseSettings, parseView, privateView, publicView, READY_MS, SUB_MS, summary, tick, unpackCard, type FWAction, type FWSettings, type FWState } from '../src/games/forbidden-words/engine';
import type { PlayerInfo } from '../src/games/types';
import { makeRng } from '../src/games/rng';
import { jsonSize, normalizeWord } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const base: FWSettings = { secs: 60, goal: 'p15', skips: 'limited', adult: false };
const T0 = 1_000_000;

function must(s: FWState, seat: number, a: FWAction, now = T0): FWState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const curTeam = (s: FWState) => s.turn % 2;
const opp = (s: FWState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => s.team[i] !== curTeam(s));
const mates = (s: FWState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => s.team[i] === curTeam(s) && i !== s.describer);
/** init + the describer starts the clock. */
function started(n: number, seed = 1, st = base): FWState {
  const s = init(players(n), st, seed, T0);
  return must(s, s.describer, { t: 'start' });
}
const cardOf = (s: FWState) => s.deck[s.di]!;

describe('forbidden words cards', () => {
  it('has enough cards, each with 5 distinct forbidden words', () => {
    expect(FAMILY_COUNT).toBeGreaterThanOrEqual(300);
    expect(ADULT_COUNT).toBeGreaterThanOrEqual(60);
    expect(CARDS.length).toBe(FAMILY_COUNT + ADULT_COUNT);
    const seen = new Set<string>();
    for (const c of CARDS) {
      expect(c.w.length, c.w).toBeGreaterThan(1);
      expect(c.f.length, c.w).toBe(5);
      expect(new Set(c.f.map((x) => normalizeWord(x))).size, c.w).toBe(5);
      expect(seen.has(normalizeWord(c.w)), `duplicate ${c.w}`).toBe(false);
      seen.add(normalizeWord(c.w));
    }
  });
  it('no forbidden word is (or trivially contains) the target word', () => {
    const toks = (x: string) => normalizeWord(x, { plural: true }).length;
    for (const c of CARDS) {
      const target = c.w.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      for (const f of c.f) {
        expect(normalizeWord(f, { plural: true }), `${c.w}/${f}`).not.toBe(normalizeWord(c.w, { plural: true }));
        for (const ft of f.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
          for (const tt of target) {
            if (ft.length < 3 || tt.length < 3) continue;
            const bad = ft === tt || (Math.min(ft.length, tt.length) >= 4 && (ft.startsWith(tt) || tt.startsWith(ft)));
            expect(bad, `${c.w} / ${f}`).toBe(false);
          }
      }
      expect(toks(c.w)).toBeGreaterThan(0);
    }
  });
  it('adult cards only appear behind the setting', () => {
    const fam = init(players(6), base, 3, T0);
    expect(Math.max(...fam.deck)).toBeLessThan(FAMILY_COUNT);
    expect(fam.deck.length).toBe(FAMILY_COUNT);
    const ad = init(players(6), { ...base, adult: true }, 3, T0);
    expect(ad.deck.length).toBe(CARDS.length);
    expect(ADULT.length).toBe(ADULT_COUNT);
    expect(FAMILY.length).toBe(FAMILY_COUNT);
  });
});

describe('forbidden words rules', () => {
  it('balances teams and starts in the ready phase', () => {
    for (const n of [4, 5, 7, 16, 40]) {
      const s = init(players(n), base, n, T0);
      const a = s.team.filter((t) => t === 0).length;
      expect(Math.abs(a - (n - a))).toBeLessThanOrEqual(1);
      expect(s.phase).toBe('ready');
      expect(s.team[s.describer]).toBe(0 + curTeam(s));
    }
  });

  it('only the describer can start; the card appears for describer and opponents only', () => {
    const s = init(players(6), base, 5, T0);
    expect(apply(s, mates(s)[0] ?? opp(s)[0]!, { t: 'start' }, T0)).toBeNull();
    for (let i = 0; i < 6; i++) expect(privateView(s, i)).toBeNull(); // nobody sees a card before the start
    const t = must(s, s.describer, { t: 'start' });
    expect(t.phase).toBe('turn');
    const c = cardOf(t);
    for (let i = 0; i < 6; i++) {
      const v = privateView(t, i);
      if (i === t.describer || t.team[i] !== curTeam(t)) expect(v).toEqual({ c, k: 0 });
      else expect(v).toBeNull();
    }
  });

  it('got it scores +1 and advances the card; only the describer, only with the current card number', () => {
    let s = started(6);
    const c0 = cardOf(s);
    expect(apply(s, mates(s)[0]!, { t: 'got', k: 0 }, T0)).toBeNull();
    expect(apply(s, opp(s)[0]!, { t: 'got', k: 0 }, T0)).toBeNull();
    expect(apply(s, s.describer, { t: 'got', k: 5 }, T0)).toBeNull();
    s = must(s, s.describer, { t: 'got', k: 0 });
    expect(s.scores[curTeam(s)]).toBe(1);
    expect(cardOf(s)).not.toBe(c0);
    expect(apply(s, s.describer, { t: 'got', k: 0 }, T0)).toBeNull(); // double tap on the old card
    expect(s.log).toEqual([[c0, 0, 1]]);
  });

  it('buzz: only opponents, one per card, takes back a point of this turn, stale buzz ignored', () => {
    let s = started(6);
    s = must(s, s.describer, { t: 'got', k: 0 });
    const o = opp(s);
    const at = T0 + HOLD_MS;
    expect(apply(s, mates(s)[0]!, { t: 'buzz', k: 1 }, at)).toBeNull();
    expect(apply(s, s.describer, { t: 'buzz', k: 1 }, at)).toBeNull();
    const c = cardOf(s);
    s = must(s, o[0]!, { t: 'buzz', k: 1 }, at);
    expect(s.scores[curTeam(s)]).toBe(0);
    expect(s.buzzN).toBe(1);
    expect(s.buzzBy).toBe(o[0]);
    expect(apply(s, o[1]!, { t: 'buzz', k: 1 }, at + 60_000)).toBeNull(); // second buzzer on the same card
    expect(s.log[1]).toEqual([c, 2, -1]);
    expect(publicView(s).buzz).toEqual({ n: 1, by: o[0] });
  });

  it('buzz: the button is dead at first on every new card, longer after a buzz', () => {
    let s = started(6);
    const [a, b] = opp(s);
    expect(publicView(s).hold).toBe(HOLD_MS);
    expect(apply(s, a!, { t: 'buzz', k: 0 }, T0 + HOLD_MS - 1)).toBeNull();
    // the describer clears card 0 just before a tap meant for it: the tap does not hit card 1
    s = must(s, s.describer, { t: 'got', k: 0 }, T0 + 5000);
    expect(apply(s, a!, { t: 'buzz', k: 0 }, T0 + 5050)).toBeNull();
    expect(apply(s, a!, { t: 'buzz', k: 1 }, T0 + 5050)).toBeNull();
    s = must(s, a!, { t: 'buzz', k: 1 }, T0 + 5000 + HOLD_MS);
    const t1 = T0 + 5000 + HOLD_MS;
    expect(publicView(s).hold).toBe(HOLD_AFTER_BUZZ_MS);
    expect(apply(s, b!, { t: 'buzz', k: 2 }, t1 + HOLD_AFTER_BUZZ_MS - 1)).toBeNull();
    expect(apply(s, b!, { t: 'buzz', k: 2 }, t1 + HOLD_AFTER_BUZZ_MS)).not.toBeNull();
  });

  it('buzz: whoever buzzed sits out the next card, unless they are the only watcher or share the phone', () => {
    let s = started(6);
    const [a, b] = opp(s);
    s = must(s, a!, { t: 'buzz', k: 0 }, T0 + 9000);
    expect(publicView(s).out).toBe(a);
    expect(apply(s, a!, { t: 'buzz', k: 1 }, T0 + 20_000)).toBeNull();
    expect(apply(s, b!, { t: 'buzz', k: 1 }, T0 + 20_000)).not.toBeNull();
    s = must(s, s.describer, { t: 'got', k: 1 }, T0 + 21_000);
    expect(publicView(s).out).toBe(-1);
    expect(apply(s, a!, { t: 'buzz', k: 2 }, T0 + 30_000)).not.toBeNull();
    // only one watcher left: they may always buzz
    let u = started(6);
    const w = opp(u);
    u = leave(leave(u, w[1]!, T0)!, w[2]!, T0)!;
    expect(u.phase).toBe('turn');
    u = must(u, w[0]!, { t: 'buzz', k: u.k }, T0 + 9000);
    expect(publicView(u).out).toBe(-1);
    expect(apply(u, w[0]!, { t: 'buzz', k: u.k }, T0 + 20_000)).not.toBeNull();
    // pass & play: one button for the whole team
    let p = init(players(4), base, 2, T0, 'pass');
    p = must(p, p.describer, { t: 'start' });
    p = must(p, opp(p)[0]!, { t: 'buzz', k: 0 }, T0 + 9000);
    expect(apply(p, opp(p)[0]!, { t: 'buzz', k: 1 }, T0 + 20_000)).not.toBeNull();
  });

  it('ten taps by one opponent cost at most one point, and no score ever drops below 0', () => {
    let s = started(4, 1);
    const o = opp(s)[0]!;
    for (let i = 0; i < 3; i++) s = must(s, s.describer, { t: 'got', k: s.k });
    for (let i = 0; i < 10; i++) s = apply(s, o, { t: 'buzz', k: s.k }, T0 + 2000 + i * 100) ?? s;
    expect(s.scores[curTeam(s)]).toBe(2);
    // both opponents buzzing for the whole turn cannot push the turn below 0
    for (let now = T0 + 3000; now < T0 + 59_000; now += 100) for (const x of opp(s)) s = apply(s, x, { t: 'buzz', k: s.k }, now) ?? s;
    expect(s.scores).toEqual([0, 0]);
    expect(s.delta).toBe(0);
    // points from earlier turns are safe from the buzzer
    let u = { ...started(4, 1), scores: [7, 7] as [number, number] };
    u = must(u, opp(u)[0]!, { t: 'buzz', k: 0 }, T0 + 9000);
    expect(u.scores).toEqual([7, 7]);
  });

  it('skip modes: free, penalty (-1) and limited (3 per turn)', () => {
    let s = started(6, 2, { ...base, skips: 'free' });
    for (let i = 0; i < 8; i++) s = must(s, s.describer, { t: 'skip', k: s.k });
    expect(s.scores[curTeam(s)]).toBe(0);
    s = started(6, 2, { ...base, skips: 'penalty' });
    s = must(s, s.describer, { t: 'skip', k: 0 });
    expect(s.scores[curTeam(s)]).toBe(0); // nothing to lose yet
    s = must(s, s.describer, { t: 'got', k: 1 });
    s = must(s, s.describer, { t: 'skip', k: 2 });
    expect(s.scores[curTeam(s)]).toBe(0);
    expect(s.log.map((e) => e[2])).toEqual([0, 1, -1]);
    s = started(6, 2, base);
    for (let i = 0; i < 3; i++) s = must(s, s.describer, { t: 'skip', k: s.k });
    expect(apply(s, s.describer, { t: 'skip', k: s.k }, T0)).toBeNull();
    expect(publicView(s).skipsLeft).toBe(0);
    expect(apply(s, s.describer, { t: 'got', k: s.k }, T0)).not.toBeNull();
  });

  it('time up ends the turn; the unfinished card scores nothing and the review lists everything', () => {
    let s = started(6);
    const c0 = cardOf(s);
    s = must(s, s.describer, { t: 'got', k: 0 });
    const c1 = cardOf(s);
    expect(tick(s, T0 + 59_000)).toBeNull();
    s = tick(s, T0 + 60_000)!;
    expect(s.phase).toBe('review');
    expect(s.scores[curTeam(s)]).toBe(1);
    expect(publicView(s).log).toEqual([[c0, 0, 1], [c1, 3, 0]]);
    expect(s.log.map((e) => e[0])).not.toContain(cardOf(s)); // everybody has seen it now: it is not dealt again
    expect(privateView(s, s.describer)).toBeNull();
    expect(apply(s, s.describer, { t: 'got', k: s.k }, T0)).toBeNull();
  });

  it('teams alternate and everybody describes once before anybody describes twice', () => {
    let s = init(players(8), { ...base, goal: 'p35' }, 9, T0);
    const seen: number[] = [];
    for (let turn = 0; turn < 8; turn++) {
      expect(curTeam(s)).toBe(turn % 2);
      seen.push(s.describer);
      s = must(s, s.describer, { t: 'start' });
      s = tick(s, s.clock.endsAt!)!;
      expect(s.phase).toBe('review');
      s = tick(s, s.clock.endsAt!)!; // review timeout -> next turn
      expect(s.phase).toBe('ready');
      s = { ...s, clock: { ...s.clock, endsAt: T0 + READY_MS } };
    }
    expect(new Set(seen).size).toBe(8);
  });

  it('an absent describer: the clock never starts by itself, the next teammate is called, then the turn is lost', () => {
    let s = init(players(8), base, 9, T0);
    const called = [s.describer];
    for (let i = 0; i < 2; i++) {
      s = tick(s, s.clock.endsAt!)!;
      expect(s.phase).toBe('ready');
      expect(s.team[s.describer]).toBe(0);
      expect(s.noShows).toBe(i + 1);
      called.push(s.describer);
    }
    expect(new Set(called).size).toBe(3);
    expect(apply(s, called[0]!, { t: 'start' }, s.clock.endsAt! - 1)).toBeNull(); // no longer theirs to start
    const started2 = must(s, s.describer, { t: 'start' });
    expect(started2.clock.limitMs).toBe(60_000); // a full turn for whoever does turn up
    s = tick(s, s.clock.endsAt!)!; // three calls in vain
    expect(s.phase).toBe('review');
    expect(publicView(s).log).toEqual([]);
    expect(s.scores).toEqual([0, 0]);
    s = must(s, 0, { t: 'next' });
    expect(curTeam(s)).toBe(1);
    // teams of two: both are called once
    let u = init(players(4), base, 9, T0);
    u = tick(u, u.clock.endsAt!)!;
    expect(u.phase).toBe('ready');
    expect(tick(u, u.clock.endsAt!)!.phase).toBe('review');
  });

  it('a teammate can step in for an absent describer after a while; watchers cannot', () => {
    const s = init(players(6), base, 5, T0);
    const m = mates(s)[0]!;
    expect(apply(s, m, { t: 'sub' }, T0 + SUB_MS - 1)).toBeNull();
    expect(apply(s, opp(s)[0]!, { t: 'sub' }, T0 + SUB_MS)).toBeNull();
    expect(apply(s, s.describer, { t: 'sub' }, T0 + SUB_MS)).toBeNull();
    const t = must(s, m, { t: 'sub' }, T0 + SUB_MS);
    expect(t.describer).toBe(m);
    expect(t.phase).toBe('ready');
    expect(apply(t, s.describer, { t: 'start' }, T0 + SUB_MS)).toBeNull();
    expect(privateView(t, m)).toBeNull();
    const p = init(players(4), base, 5, T0, 'pass'); // same room: at once
    expect(must(p, mates(p)[0]!, { t: 'sub' }).describer).toBe(mates(p)[0]);
  });

  it('score goal: reaching the target mid-round still gives the other team its turn; ties play on', () => {
    let s = started(4, 3);
    s = { ...s, scores: [0, 0] };
    const team = curTeam(s);
    s.scores[team] = 15;
    s = tick(s, T0 + 60_000)!;
    s = must(s, s.describer, { t: 'next' });
    expect(s.phase).toBe('ready'); // other team still to play
    s = must(s, s.describer, { t: 'start' });
    s = tick(s, T0 + 120_000)!;
    s = must(s, 0, { t: 'next' });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(team);
    // tie at the end of a round: keep going
    let t = started(4, 3);
    t = { ...t, scores: [16, 16] };
    t = tick(t, T0 + 60_000)!;
    t = must(t, 0, { t: 'next' });
    t = must(t, t.describer, { t: 'start' });
    t = tick(t, T0 + 200_000)!;
    t = must(t, 0, { t: 'next' });
    expect(t.phase).toBe('ready');
  });

  it('fixed rounds: ends after the chosen number of rounds, leader wins', () => {
    let s = init(players(4), { ...base, goal: 'r3' }, 4, T0);
    let rounds = 0;
    while (s.phase !== 'over' && rounds++ < 40) {
      expect(summary(publicView(s)).status).toContain(`Round ${Math.ceil(rounds / 2)} of 3`);
      s = must(s, s.describer, { t: 'start' });
      if (curTeam(s) === 0) s = must(s, s.describer, { t: 'got', k: 0 });
      s = tick(s, T0 + 10 ** 7)!;
      s = must(s, 0, { t: 'next' });
    }
    expect(s.phase).toBe('over');
    expect(s.turn).toBe(5);
    expect(publicView(s).round).toBe(3); // not "Round 4 of 3"
    expect(publicView(s).why).toBe('rounds');
    expect(summary(publicView(s)).outcome!.text).toBe('All done: 3 rounds played.');
    expect(s.winner).toBe(0);
    expect(summary(publicView(s)).outcome!.winners.every((w) => s.team[w] === 0)).toBe(true);
  });

  it('level after the last round: tie-breaks are named as such, then it is a draw', () => {
    let s = init(players(4), { ...base, goal: 'r3' }, 4, T0);
    const labels = new Set<string>();
    while (s.phase !== 'over') {
      labels.add(summary(publicView(s)).status!.split(' · ')[0]!);
      s = must(s, s.describer, { t: 'start' });
      s = must(tick(s, T0 + 10 ** 7)!, 0, { t: 'next' });
    }
    expect([...labels]).toEqual(['Round 1 of 3', 'Round 2 of 3', 'Round 3 of 3', 'Tie-break 1', 'Tie-break 2', 'Tie-break 3']);
    const o = summary(publicView(s)).outcome!;
    expect(o).toMatchObject({ winners: [], title: "It's a tie!", text: 'Still level after 3 rounds and 3 tie-breaks.' });
  });

  it('describer leaves before starting: a teammate takes the same turn', () => {
    const s = init(players(6), base, 6, T0);
    const r = leave(s, s.describer, T0 + 1000)!;
    expect(r.phase).toBe('ready');
    expect(r.turn).toBe(0);
    expect(r.team[r.describer]).toBe(0);
    expect(r.describer).not.toBe(s.describer);
    expect(r.clock.endsAt).toBe(T0 + 1000 + READY_MS);
    expect(leave(r, s.describer, T0)).toBeNull();
  });

  it('describer leaves mid-turn: the open card is put away and a teammate plays the time that was left', () => {
    let s = started(6, 6);
    s = must(s, s.describer, { t: 'got', k: 0 });
    const open = cardOf(s);
    const d = s.describer;
    const t = leave(s, d, T0 + 20_000)!;
    expect(t.phase).toBe('ready');
    expect(t.turn).toBe(s.turn);
    expect(t.log[t.log.length - 1]).toEqual([open, 4, 0]);
    for (let i = 0; i < 6; i++) expect(privateView(t, i)).toBeNull();
    expect(t.describer).not.toBe(d);
    expect(t.team[t.describer]).toBe(s.team[d]);
    const u = must(t, t.describer, { t: 'start' }, T0 + 25_000);
    expect(cardOf(u)).not.toBe(open);
    expect(u.clock.limitMs).toBe(40_000);
    expect(u.scores).toEqual(s.scores);
    // each describer gets their own page in the case file
    const v = tick(must(u, u.describer, { t: 'got', k: u.k }, T0 + 26_000), T0 + 70_000)!;
    expect(v.hist.map((h) => [h.d, h.p, h.c.map((x) => unpackCard(x)[1])])).toEqual([[d, 1, [0, 4]], [u.describer, 1, [0, 3]]]);
    expect(leave(s, d, T0 + 57_000)!.phase).toBe('review'); // hardly any time left: the turn is over
  });

  it('a team that shrinks to one gets a player from the other team, and never one who sees an open card', () => {
    // 5 players: 3 against 2. One of the two leaves in the middle of a turn.
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      let s = started(5, seed);
      if (mates(s).length === 2) {
        s = must(tick(s, T0 + 60_000)!, 0, { t: 'next' }, T0 + 60_000);
        s = must(s, s.describer, { t: 'start' }, T0 + 60_000);
      }
      expect(mates(s).length).toBe(1);
      const now = s.clock.endsAt! - 50_000;
      const open = cardOf(s);
      for (const who of [mates(s)[0]!, s.describer]) {
        const t = leave(s, who, now)!;
        expect(t.phase).toBe('ready');
        expect(t.moved.length).toBe(1);
        expect(t.log[t.log.length - 1]![0]).toBe(open);
        const u = must(t, t.describer, { t: 'start' }, now);
        expect(cardOf(u)).not.toBe(open);
        for (const m of mates(u).filter((i) => !u.gone[i])) expect(privateView(u, m)).toBeNull();
        for (const tm of [0, 1]) expect(u.team.filter((x, i) => x === tm && !u.gone[i]).length).toBe(2);
      }
    }
  });

  it('fewer than four people left: the match stops and the leaders win', () => {
    let s = started(4, 6);
    s = must(s, s.describer, { t: 'got', k: 0 });
    const lead = curTeam(s);
    const t = leave(s, opp(s)[0]!, T0)!;
    expect(t.phase).toBe('over');
    expect(t.winner).toBe(lead);
    const p = publicView(t);
    expect(p.why).toBe('short');
    expect(p.hist!.length).toBe(1);
    expect(summary(p).outcome!.text).toContain('too few players');
    expect(leave(init(players(4), base, 6, T0), 0, T0)!.winner).toBe(2);
  });

  it('people leaving at any moment: no secret reaches a guesser, no stall, and the match ends', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rng = makeRng(seed);
      const n = 4 + rng.int(9);
      let now = T0;
      let s = init(players(n), { ...base, secs: 45, goal: 'r3', skips: seed % 2 ? 'free' : 'penalty' }, seed, now);
      let steps = 0;
      const sawOpen = new Map<number, Set<number>>(); // card -> seats that saw it open
      while (s.phase !== 'over' && steps++ < 4000) {
        const pub = publicView(s);
        expect(parseView(JSON.parse(JSON.stringify({ pub, priv: null }))), `seed ${seed}`).not.toBeNull();
        if (s.phase === 'turn') {
          const c = cardOf(s);
          expect(pub.log.some((e) => e[0] === c)).toBe(false);
          expect(pub.pc).toBeNull();
          const seen = sawOpen.get(c) ?? new Set<number>();
          sawOpen.set(c, seen);
          for (let i = 0; i < n; i++) {
            const guesser = s.team[i] === curTeam(s) && i !== s.describer;
            expect(privateView(s, i) !== null).toBe(!guesser && !s.gone[i]);
            if (guesser) expect(seen.has(i)).toBe(false);
            else seen.add(i);
          }
          expect(s.gone[s.describer]).toBe(false);
          expect(mates(s).some((i) => !s.gone[i])).toBe(true);
          expect(opp(s).some((i) => !s.gone[i])).toBe(true);
        } else for (let i = 0; i < n; i++) expect(privateView(s, i)).toBeNull();
        expect(Math.min(...s.scores)).toBeGreaterThanOrEqual(0);
        now += 200 + rng.int(4000);
        const seat = rng.int(n);
        const a: FWAction = [{ t: 'start' }, { t: 'sub' }, { t: 'got', k: s.k }, { t: 'skip', k: s.k }, { t: 'buzz', k: s.k }, { t: 'next' }][rng.int(6)] as FWAction;
        s = (rng.int(40) === 0 ? leave(s, seat, now) : rng.int(3) ? apply(s, seat, a, now) : null) ?? tick(s, now) ?? s;
      }
      expect(s.phase, `seed ${seed}`).toBe('over');
      expect(publicView(s).round).toBeLessThanOrEqual(6);
    }
  });

  it('deck refills when exhausted (cards may repeat only after the whole deck)', () => {
    let s = started(4, 8, { ...base, skips: 'free' });
    const total = s.deck.length;
    const seenIds = new Set<number>();
    for (let i = 0; i < total + 5; i++) {
      seenIds.add(cardOf(s));
      s = must(s, s.describer, { t: 'skip', k: s.k });
    }
    expect(seenIds.size).toBe(total);
    expect(s.log.length).toBeLessThanOrEqual(60);
  });
});

describe('forbidden words views', () => {
  it('the public view never contains the current card; privates only for describer + opponents', () => {
    const s = started(8, 11);
    const c = cardOf(s);
    const word = CARDS[c]!.w;
    const pubJson = JSON.stringify(publicView(s));
    expect(pubJson).not.toContain(word);
    expect(publicView(s).pc).toBeNull();
    expect(publicView(s).log).toEqual([]);
    for (const m of mates(s)) {
      const v = JSON.stringify({ pub: publicView(s), priv: privateView(s, m) });
      expect(v).not.toContain(`"c":${c},`);
      expect(privateView(s, m)).toBeNull();
    }
    // a teammate cannot learn the card from any other seat's private view either (they only get their own)
    expect(JSON.stringify(privateView(s, s.describer))).toContain(`"c":${c}`);
  });

  it('pass & play puts the card in the shared public view', () => {
    const s0 = init(players(4), base, 2, T0, 'pass');
    expect(s0.clock.endsAt).toBeNull();
    expect(tick(s0, T0 + 10 ** 9)).toBeNull();
    const s = must(s0, s0.describer, { t: 'start' });
    expect(tick(s, T0 + 10 ** 9)).not.toBeNull(); // the turn clock still runs
    expect(publicView(s).pc).toEqual({ c: cardOf(s), k: 0 });
    expect(summary(publicView(s)).passTo).toBeNull();
    const r = tick(s, T0 + 10 ** 9)!;
    expect(tick(r, T0 + 10 ** 12)).toBeNull(); // no review timeout in pass mode
    expect(publicView(r).pc).toBeNull();
  });

  it('round-trips through JSON and parseView; rejects junk', () => {
    let s = started(6, 4);
    s = must(s, s.describer, { t: 'got', k: 0 });
    for (const st of [init(players(6), base, 4, T0), s, tick(s, T0 + 60_000)!]) {
      for (let seat = 0; seat < 6; seat++) {
        const v = { pub: publicView(st), priv: privateView(st, seat) };
        expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
      }
    }
    const good = () => JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, s.describer) }));
    const bad = (f: (v: any) => void) => {
      const v = good();
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.teams = [0, 1]));
    bad((v) => (v.pub.teams[0] = 2));
    bad((v) => (v.pub.phase = 'nope'));
    bad((v) => (v.pub.scores = [1]));
    bad((v) => (v.pub.describer = 99));
    bad((v) => (v.pub.log = [[9999, 0, 0]]));
    bad((v) => (v.pub.log = [[1, 7, 0]]));
    bad((v) => (v.pub.log = null));
    bad((v) => (v.pub.hist = [{ d: 99, t: 0, p: 0, c: [] }]));
    bad((v) => (v.pub.hist = [{ d: 0, t: 0, p: 0, c: [10 ** 6] }]));
    bad((v) => (v.pub.why = 'because'));
    bad((v) => (v.pub.out = 6));
    bad((v) => (v.pub.moved = [77]));
    bad((v) => (v.pub.pc = { c: -1, k: 0 }));
    bad((v) => (v.pub.timer = { n: -1, limitMs: 5 }));
    bad((v) => (v.pub.buzz = { n: 1, by: 99 }));
    bad((v) => (v.priv = { c: 99999, k: 0 }));
    bad((v) => (v.priv = { c: 1 }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction and settings validation', () => {
    expect(parseAction({ t: 'start' })).toEqual({ t: 'start' });
    expect(parseAction({ t: 'got', k: 3 })).toEqual({ t: 'got', k: 3 });
    for (const x of [null, 5, 'got', {}, { t: 'nope' }, { t: 'got' }, { t: 'buzz', k: -1 }, { t: 'skip', k: 1.5 }, { t: 'skip', k: 'x' }, { t: 'zzz' }]) {
      expect(parseAction(x)).toBeNull();
    }
    expect(parseSettings({ secs: 5, goal: 'x', skips: 9, adult: 'y' })).toEqual(game.settings.defaults);
    expect(parseSettings(null)).toEqual(game.settings.defaults);
    expect(parseSettings({ secs: 90, goal: 'r8', skips: 'free', adult: true })).toEqual({ secs: 90, goal: 'r8', skips: 'free', adult: true });
  });

  it('size budgets at bigRoomMax (40 players)', () => {
    let s = started(40, 5, { ...base, adult: true, skips: 'free' });
    for (let i = 0; i < 70; i++) s = must(s, s.describer, { t: 'skip', k: s.k });
    for (let i = 0; i < 70; i++) s = must(s, s.describer, { t: 'got', k: s.k });
    const r = tick(s, T0 + 60_000)!;
    for (const st of [s, r]) {
      expect(jsonSize(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 40; seat++) expect(jsonSize(privateView(st, seat))).toBeLessThanOrEqual(300);
    }
    expect(jsonSize(publicView(r))).toBeLessThan(6000);
    // the longest possible match with full pages: the case file still fits
    let u = started(40, 5, { ...base, adult: true, skips: 'free' });
    let now = T0;
    while (u.phase !== 'over') {
      if (u.phase === 'ready') u = must(u, u.describer, { t: 'start' }, now);
      for (let i = 0; i < 60; i++) u = must(u, u.describer, { t: 'skip', k: u.k }, now);
      now += 60_000;
      u = must(tick(u, now)!, 0, { t: 'next' }, now);
    }
    expect(u.turn).toBe(39);
    expect(publicView(u).why).toBe('cap');
    expect(jsonSize(publicView(u))).toBeLessThanOrEqual(24 * 1024);
    expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(u), priv: null })))).not.toBeNull();
  });

  it('game definition flags', () => {
    expect(game.minPlayers).toBe(4);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBe(40);
    expect(game.passAndPlay).toBe(true);
    expect(game.engine.bot).toBeUndefined();
    expect(game.settings.summary(game.settings.defaults)).toContain('first to 25');
  });
});

describe('forbidden words full matches (MatchRunner, manual mode)', () => {
  for (const [n, mode] of [[4, 'online'], [9, 'online'], [16, 'online'], [5, 'pass']] as const) {
    it(`${n} players (${mode})`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { secs: 45, goal: 'p15', skips: 'limited', adult: n === 9 }, { manual: true, now: () => clock, seed: n * 13, mode });
      const st = () => r.state as FWState;
      let guard = 0;
      while (!r.over && guard++ < 2000) {
        const s = st();
        for (let seat = 0; seat < n; seat++) {
          const v = JSON.parse(JSON.stringify(r.view(seat)));
          expect(game.engine.parseView(v)).not.toBeNull();
          const priv = v.priv as { c: number } | null;
          const sees = s.phase === 'turn' && (seat === s.describer || s.team[seat] !== curTeam(s));
          expect(priv !== null).toBe(sees);
        }
        switch (s.phase) {
          case 'ready':
            expect(r.submit(s.describer, { t: 'start' })).toBe(true);
            break;
          case 'turn': {
            // Describer scores a few, an opponent buzzes sometimes, then time runs out.
            const k = s.k;
            if (k < 6) expect(r.submit(s.describer, { t: 'got', k })).toBe(true);
            else if (k < 7) {
              clock += HOLD_MS;
              expect(r.submit(opp(s)[0]!, { t: 'buzz', k })).toBe(true);
            }
            else if (k < 8) expect(r.submit(s.describer, { t: 'skip', k })).toBe(true);
            else {
              clock += 45_000;
              r.tick();
            }
            break;
          }
          case 'review':
            expect(r.submit(Array.from({ length: n }, (_, i) => i).find((i) => i !== s.describer)!, { t: 'next' })).toBe(true);
            break;
          default:
            break;
        }
      }
      expect(r.over).toBe(true);
      const sum = r.summary();
      expect(sum.outcome).not.toBeNull();
      expect(sum.teams!.length).toBe(n);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
