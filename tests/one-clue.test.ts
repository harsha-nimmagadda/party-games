import { describe, expect, it } from 'vitest';
import { wordPool } from '../src/content/words';
import game from '../src/games/one-clue';
import {
  apply, CHECK_MS, CLUE_MS, GUESS_MS, init, judge, leave, parseAction, parseView, privateView, publicView, rating, REVEAL_MS, summary, tick, tooClose,
  R_DUP, R_MANUAL, R_MULTI, R_OK, R_SECRET, type OCAction, type OCState,
} from '../src/games/one-clue/engine';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings = { cards: 9 as const, difficulty: 'mixed' as const, adult: false };
const T0 = 1_000_000;

function must(s: OCState, seat: number, a: OCAction, now = T0): OCState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const givers = (s: OCState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => i !== s.guesser && !s.gone[i]);

/** Everyone writes a distinct clue; returns the check-phase state. */
function checking(n: number, seed = 1, clue = (i: number) => `zq${'abcdefghijklmnop'[i]}clue`): OCState {
  let s = init(players(n), settings, seed, T0);
  for (const g of givers(s)) s = must(s, g, { t: 'clue', text: clue(g) });
  expect(s.phase).toBe('check');
  return s;
}
function guessing(n: number, seed = 1): OCState {
  let s = checking(n, seed);
  const gs = givers(s);
  for (const g of gs) {
    s = must(s, g, { t: 'ok' });
    if (s.phase === 'guess') break;
  }
  expect(s.phase).toBe('guess');
  return s;
}

describe('one clue judging', () => {
  it('cancels duplicates, plurals and stems', () => {
    expect(judge(['Dog', 'dogs', 'bone'], [false, false, false], 'puppy')).toEqual([R_DUP, R_DUP, R_OK]);
    expect(judge(['jump', 'Jumping', 'hop'], [false, false, false], 'kangaroo')).toEqual([R_DUP, R_DUP, R_OK]);
    expect(judge(['the Moon', 'moon'], [false, false], 'night')[1]).toBe(R_OK); // "the Moon" is two words
    expect(judge(['berry', 'berries'], [false, false], 'jam')).toEqual([R_DUP, R_DUP]);
  });
  it('cancels the secret word, contained words and multi-word clues', () => {
    expect(judge(['lighthouse', 'lighthouses', 'sea'], [false, false, false], 'Lighthouse')).toEqual([R_SECRET, R_SECRET, R_OK]);
    expect(judge(['sunflowers', 'plant'], [false, false], 'sunflower')).toEqual([R_SECRET, R_OK]);
    expect(judge(['machine', 'time machine'], [false, false], 'time machine')).toEqual([R_SECRET, R_SECRET]);
    expect(judge(['ice cream', 'cold'], [false, false], 'cone')).toEqual([R_MULTI, R_OK]);
    expect(judge(['giant'], [false], 'ant')).toEqual([R_OK]);
    expect(tooClose('swimming', 'swim')).toBe(true);
    expect(tooClose('cat', 'category')).toBe(false);
  });
  it('invalid clues do not count as duplicates of each other; manual cancels apply last', () => {
    expect(judge(['sea', 'lighthouse', 'lighthouse'], [false, false, false], 'lighthouse')).toEqual([R_OK, R_SECRET, R_SECRET]);
    expect(judge(['a', 'b', null], [true, false, false], 'x')).toEqual([R_MANUAL, R_OK, -1]);
  });
  it('rating lines', () => {
    expect(rating(13, 13)).toBe('Perfect mind meld');
    expect(rating(0, 13)).toMatch(/mystery/i);
    expect(new Set([13, 12, 10, 7, 5, 2, 0].map((w) => rating(w, 13))).size).toBe(7);
  });
  it('word pools are big enough in every difficulty', () => {
    for (const d of [['easy'], ['easy', 'medium'], ['medium', 'hard']] as const) {
      expect(wordPool({ difficulty: [...d] }).length).toBeGreaterThan(60);
      expect(wordPool({ difficulty: [...d], adult: true }).length).toBeGreaterThan(60);
    }
  });
});

describe('one clue rules', () => {
  it('deals a deck of the chosen size with distinct words', () => {
    for (const cards of [9, 13, 17] as const) {
      const s = init(players(5), { ...settings, cards }, 7, T0);
      expect(s.deck.length).toBe(cards);
      expect(new Set(s.deck).size).toBe(cards);
      expect(s.phase).toBe('clue');
    }
  });

  it('clue phase: only givers, once each; moves on when all have written', () => {
    let s = init(players(4), settings, 3, T0);
    const gs = givers(s);
    expect(apply(s, s.guesser, { t: 'clue', text: 'hello' }, T0)).toBeNull();
    s = must(s, gs[0]!, { t: 'clue', text: 'one' });
    expect(apply(s, gs[0]!, { t: 'clue', text: 'again' }, T0)).toBeNull();
    expect(apply(s, gs[0]!, { t: 'guess', text: 'x' }, T0)).toBeNull();
    expect(summary(publicView(s)).toAct).toEqual(gs.slice(1));
    s = must(s, gs[1]!, { t: 'clue', text: 'two' });
    expect(s.phase).toBe('clue');
    s = must(s, gs[2]!, { t: 'clue', text: 'three' });
    expect(s.phase).toBe('check');
  });

  it('clue timeout moves on to the check even with missing clues', () => {
    let s = init(players(4), settings, 3, T0);
    s = must(s, givers(s)[0]!, { t: 'clue', text: 'solo' });
    expect(tick(s, T0 + 1000)).toBeNull();
    expect(tick(s, T0 + CLUE_MS)!.phase).toBe('check');
  });

  it('check: manual cancel toggles, auto-cancelled cannot be toggled, a majority of "looks good" starts the guess', () => {
    let s = checking(5, 2, (i) => (i % 2 ? 'twin' : `uniq${i}`));
    const gs = givers(s);
    const dupSeat = gs.find((g) => g % 2 === 1)!;
    expect(apply(s, gs[0]!, { t: 'cancel', seat: dupSeat }, T0)).toBeNull();
    const mine = gs.find((g) => g % 2 === 0)!;
    expect(apply(s, s.guesser, { t: 'cancel', seat: mine }, T0)).toBeNull();
    s = must(s, gs[0]!, { t: 'cancel', seat: mine });
    expect(s.manual[mine]).toBe(true);
    s = must(s, gs[1]!, { t: 'cancel', seat: mine });
    expect(s.manual[mine]).toBe(false); // toggled back
    s = must(s, gs[1]!, { t: 'cancel', seat: mine });
    // majority of 4 givers = 3
    s = must(s, gs[0]!, { t: 'ok' });
    s = must(s, gs[1]!, { t: 'ok' });
    expect(apply(s, gs[1]!, { t: 'ok' }, T0)).toBeNull();
    expect(s.phase).toBe('check');
    s = must(s, gs[0]!, { t: 'cancel', seat: mine }); // changes reset the votes
    expect(s.ok.some(Boolean)).toBe(false);
    for (const g of gs.slice(0, 3)) s = must(s, g, { t: 'ok' });
    expect(s.phase).toBe('guess');
    // survivors: the manual cancel (restored to R_OK? toggled twice -> cancelled again) and dups are gone
    const alive = s.order.map((i) => s.clues[i]);
    expect(alive).not.toContain('twin');
    expect(alive.length).toBeLessThan(4);
  });

  it('check timer starts the guess phase', () => {
    const s = checking(4);
    expect(tick(s, T0 + CHECK_MS - 1)).toBeNull();
    expect(tick(s, T0 + CHECK_MS)!.phase).toBe('guess');
  });

  it('correct guess wins the card (+1, rotates the guesser)', () => {
    let s = guessing(4, 5);
    const word = s.deck[0]!;
    const g = s.guesser;
    expect(apply(s, givers(s)[0]!, { t: 'guess', text: word }, T0)).toBeNull();
    s = must(s, g, { t: 'guess', text: ` THE ${word.toUpperCase()}! ` });
    expect(s.phase).toBe('reveal');
    expect(s.won).toBe(1);
    expect(s.pos).toBe(1);
    expect(s.scores[g]).toBe(1);
    expect(s.reveal).toMatchObject({ word, res: 'w' });
    s = must(s, 0, { t: 'next' });
    expect(s.phase).toBe('clue');
    expect(s.guesser).toBe((g + 1) % 4);
  });

  it('wrong guess loses this card and the next; pass loses only this card', () => {
    let s = guessing(4, 5);
    const first = s.deck[0]!;
    const second = s.deck[1]!;
    s = must(s, s.guesser, { t: 'guess', text: 'definitely not it zzz' });
    expect(s.won).toBe(0);
    expect(s.pos).toBe(2);
    expect(s.reveal).toMatchObject({ res: 'l', burned: second });
    expect(s.history.map((h) => h.r)).toEqual(['l', 'b']);
    expect(s.history[0]!.w).toBe(first);
    s = must(s, 1, { t: 'next' });
    expect(s.deck[s.pos]).not.toBe(second);
    // pass
    for (const g of givers(s)) s = must(s, g, { t: 'clue', text: `p${g}zzz` });
    for (const g of givers(s)) if (s.phase === 'check') s = must(s, g, { t: 'ok' });
    s = must(s, s.guesser, { t: 'pass' });
    expect(s.pos).toBe(3);
    expect(s.reveal).toMatchObject({ res: 'p', burned: null });
  });

  it('a wrong guess on the last card does not need a next card; the match ends after the reveal', () => {
    let s = guessing(3, 9);
    s = { ...s, pos: s.deck.length - 1 };
    s = must(s, s.guesser, { t: 'guess', text: 'nope nope' });
    expect(s.history[s.history.length - 1]!.r).toBe('l');
    expect(s.pos).toBe(s.deck.length);
    s = must(s, 0, { t: 'next' });
    expect(s.phase).toBe('over');
    expect(summary(publicView(s)).outcome).not.toBeNull();
  });

  it('guess timeout counts as a pass; reveal timeout moves on', () => {
    const s = guessing(4);
    expect(tick(s, T0 + GUESS_MS - 1)).toBeNull();
    const t = tick(s, T0 + GUESS_MS)!;
    expect(t.reveal?.res).toBe('p');
    expect(tick(t, T0 + GUESS_MS + REVEAL_MS)!.phase).toBe('clue');
  });

  it('illegal actions are rejected', () => {
    const s = init(players(3), settings, 1, T0);
    expect(apply(s, 0, { t: 'ok' }, T0)).toBeNull();
    expect(apply(s, 0, { t: 'next' }, T0)).toBeNull();
    expect(apply(s, 0, { t: 'pass' }, T0)).toBeNull();
    expect(apply(s, 7, { t: 'clue', text: 'x' }, T0)).toBeNull();
    expect(apply(s, -1, { t: 'clue', text: 'x' }, T0)).toBeNull();
  });

  it('leave: a vanished guesser restarts the same card, a vanished giver does not stall, too few players ends it', () => {
    let s = init(players(5), settings, 4, T0);
    const word = s.deck[s.pos];
    const g = s.guesser;
    let t = leave(s, g, T0)!;
    expect(t.phase).toBe('clue');
    expect(t.guesser).not.toBe(g);
    expect(t.deck[t.pos]).toBe(word);
    // giver leaving while the others have written
    s = t;
    const gs = givers(s);
    for (const x of gs.slice(1)) s = must(s, x, { t: 'clue', text: `w${x}zz` });
    s = leave(s, gs[0]!, T0)!;
    expect(s.phase).toBe('check');
    // down to 2 players: abort
    let u = init(players(3), settings, 4, T0);
    u = leave(u, 0, T0)!;
    expect(u.phase).toBe('over');
    expect(u.aborted).toBe(true);
    expect(summary(publicView(u)).outcome).not.toBeNull();
    expect(leave(u, 1, T0)).toBeNull();
  });
});

describe('one clue redaction and parsing', () => {
  it('the guesser never sees the word or the cancelled clues; the public view never has secrets', () => {
    let s = init(players(5), { ...settings }, 11, T0);
    const word = s.deck[0]!;
    const g = s.guesser;
    const gs = givers(s);
    s = must(s, gs[0]!, { t: 'clue', text: 'secretclueaaa' });
    s = must(s, gs[1]!, { t: 'clue', text: 'twinclue' });
    s = must(s, gs[2]!, { t: 'clue', text: 'twinclue' });
    s = must(s, gs[3]!, { t: 'clue', text: 'xylophoneclue' });
    expect(s.phase).toBe('check');
    for (const stage of [s, ...[0, 1, 2].map(() => s)]) {
      const pubJson = JSON.stringify(publicView(stage));
      expect(pubJson).not.toContain(word);
      expect(pubJson).not.toContain('secretclueaaa');
      expect(pubJson).not.toContain('twinclue');
      expect(JSON.stringify({ p: publicView(stage), q: privateView(stage, g) })).not.toContain(word);
    }
    expect(privateView(s, g)).toBeNull();
    const q = privateView(s, gs[0]!)!;
    expect(q.role === 'giver' && q.word).toBe(word);
    // guess phase
    for (const x of gs.slice(0, 3)) s = must(s, x, { t: 'ok' });
    expect(s.phase).toBe('guess');
    const gv = JSON.stringify({ p: publicView(s), q: privateView(s, g) });
    expect(gv).not.toContain(word);
    expect(gv).not.toContain('twinclue');
    expect(gv).toContain('secretclueaaa');
    expect(gv).toContain('xylophoneclue');
    const pq = privateView(s, g)!;
    expect(pq.role).toBe('guesser');
    // after the guess the public view reveals everything, nobody has secrets
    s = must(s, g, { t: 'pass' });
    expect(JSON.stringify(publicView(s))).toContain(word);
    for (let i = 0; i < 5; i++) expect(privateView(s, i)).toBeNull();
  });

  it('parseAction cleans and rejects', () => {
    expect(parseAction({ t: 'clue', text: '  hello​   world ' })).toEqual({ t: 'clue', text: 'hello world' });
    expect(parseAction({ t: 'clue', text: 'x'.repeat(100) })).toEqual({ t: 'clue', text: 'x'.repeat(24) });
    for (const bad of [null, 5, {}, { t: 'clue' }, { t: 'clue', text: '   ' }, { t: 'clue', text: 4 }, { t: 'guess', text: '' }, { t: 'cancel', seat: -1 }, { t: 'cancel', seat: 'a' }, { t: 'nope' }]) {
      expect(parseAction(bad)).toBeNull();
    }
    expect(parseAction({ t: 'cancel', seat: 3 })).toEqual({ t: 'cancel', seat: 3 });
  });

  it('parseView round-trips every phase and rejects garbage', () => {
    let s = init(players(4), settings, 6, T0);
    const stages: OCState[] = [s];
    for (const g of givers(s)) s = must(s, g, { t: 'clue', text: `c${g}qq` });
    stages.push(s);
    for (const g of givers(s)) if (s.phase === 'check') s = must(s, g, { t: 'ok' });
    stages.push(s);
    s = must(s, s.guesser, { t: 'guess', text: 'wrong' });
    stages.push(s);
    for (const st of stages) {
      for (let seat = 0; seat < 4; seat++) {
        const v = { pub: publicView(st), priv: privateView(st, seat) };
        expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
      }
      expect(parseView({ pub: publicView(st), priv: null })).not.toBeNull();
    }
    const good = JSON.parse(JSON.stringify({ pub: publicView(stages[1]!), priv: privateView(stages[1]!, givers(stages[1]!)[0]!) }));
    expect(parseView(good)).not.toBeNull();
    const mut = (f: (v: any) => void) => {
      const c = JSON.parse(JSON.stringify(good));
      f(c);
      return parseView(c);
    };
    expect(parseView(null)).toBeNull();
    expect(parseView({})).toBeNull();
    expect(mut((v) => (v.pub.phase = 'zzz'))).toBeNull();
    expect(mut((v) => (v.pub.guesser = 99))).toBeNull();
    expect(mut((v) => (v.pub.scores = [1]))).toBeNull();
    expect(mut((v) => (v.pub.timer = { n: 'x', limitMs: 1 }))).toBeNull();
    expect(mut((v) => (v.pub.history = [{ w: 1, r: 'w', g: null }]))).toBeNull();
    expect(mut((v) => (v.priv.role = 'boss'))).toBeNull();
    expect(mut((v) => (v.priv.rows = [{ s: 0, t: 'x', r: 9 }]))).toBeNull();
    expect(mut((v) => (v.pub.cards = 99))).toBeNull();
  });

  it('settings parse clamps', () => {
    expect(game.settings.parse({ cards: 5, difficulty: 'x', adult: 'yes' })).toEqual(game.settings.defaults);
    expect(game.settings.parse({ cards: 17, difficulty: 'hard', adult: true })).toEqual({ cards: 17, difficulty: 'hard', adult: true });
  });

  it('game definition flags', () => {
    expect(game.minPlayers).toBe(3);
    expect(game.maxPlayers).toBe(12);
    expect(game.bigRoomMax).toBeUndefined();
    expect(game.passAndPlay).toBe(false);
    expect(game.engine.bot).toBeUndefined();
  });
});

describe('one clue size budgets (12 players, 17 cards)', () => {
  it('views stay small', () => {
    let s = init(players(12), { cards: 17, difficulty: 'hard', adult: true }, 3, T0);
    for (const g of givers(s)) s = must(s, g, { t: 'clue', text: 'abcdefghijklmnopqrstuvwx' });
    expect(s.phase).toBe('check');
    for (let seat = 0; seat < 12; seat++) expect(jsonSize(privateView(s, seat))).toBeLessThan(2000);
    expect(jsonSize(publicView(s))).toBeLessThan(24 * 1024);
    // a full history
    const h = Array.from({ length: 17 }, () => ({ w: 'a long secret word', r: 'l' as const, g: 'x'.repeat(40) }));
    expect(jsonSize(publicView({ ...s, history: h }))).toBeLessThan(24 * 1024);
  });
});

describe('one clue full matches (MatchRunner, manual mode)', () => {
  for (const n of [3, 7, 12]) {
    it(`${n} players`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { cards: 9, difficulty: 'mixed', adult: false }, { manual: true, now: () => clock, seed: n * 13 });
      const st = () => r.state as OCState;
      let guard = 0;
      let card = 0;
      while (!r.over && guard++ < 800) {
        const s = st();
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        switch (s.phase) {
          case 'clue':
            for (const g of givers(s)) expect(r.submit(g, { t: 'clue', text: `w${g}x${card}` })).toBe(true);
            break;
          case 'check':
            // one manual cancel, then everyone says it looks good
            expect(r.submit(givers(s)[0]!, { t: 'cancel', seat: givers(s)[1]! })).toBe(true);
            for (const g of givers(s)) r.submit(g, { t: 'ok' });
            break;
          case 'guess': {
            card++;
            // Win on even cards, miss on 3rd, pass otherwise.
            if (card % 3 === 1) expect(r.submit(s.guesser, { t: 'guess', text: s.deck[s.pos]! })).toBe(true);
            else if (card % 3 === 2) expect(r.submit(s.guesser, { t: 'guess', text: 'wrong answer' })).toBe(true);
            else expect(r.submit(s.guesser, { t: 'pass' })).toBe(true);
            break;
          }
          case 'reveal':
            if (card % 2) expect(r.submit(0, { t: 'next' })).toBe(true);
            else {
              clock += REVEAL_MS;
              r.tick();
            }
            break;
          case 'over':
            break;
        }
      }
      expect(r.over).toBe(true);
      const sum = r.summary();
      expect(sum.outcome!.text).toContain('of 9 cards');
      const pub = r.pub() as ReturnType<typeof publicView>;
      expect(pub.history.length).toBeGreaterThanOrEqual(5);
      expect(pub.won).toBeGreaterThan(0);
      expect(pub.pos).toBe(9);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }

  it('all-pass and timeouts-only matches also finish', () => {
    let clock = T0;
    const r = new MatchRunner(game, players(4), settings, { manual: true, now: () => clock, seed: 5 });
    let guard = 0;
    while (!r.over && guard++ < 200) {
      clock += 120_000;
      r.tick();
    }
    expect(r.over).toBe(true);
    expect((r.pub() as ReturnType<typeof publicView>).won).toBe(0);
    expect(r.summary().outcome!.winners).toEqual([]);
  });
});
