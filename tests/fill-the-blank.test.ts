import { describe, expect, it } from 'vitest';
import game from '../src/games/fill-the-blank';
import { ADULT_ANSWERS, ANSWERS, FAMILY_ANSWERS } from '../src/games/fill-the-blank/answers';
import { apply, AWAY_AFTER, CHOOSE_MS, HAND, init, judgeAfter, leave, LOST_AFTER, parseAction, parseSettings, parseView, privateView, publicView, readMs, resultMs, summary, tick, voteMs, type FBAction, type FBSettings, type FBState } from '../src/games/fill-the-blank/engine';
import { tooStrong } from '../src/games/fill-the-blank/language';
import { ADULT_PROMPTS, blanksOf, FAMILY_PROMPTS, PROMPTS } from '../src/games/fill-the-blank/prompts';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings: FBSettings = { target: 5, timer: 60, blanks: 1, adult: false };
const T0 = 1_000_000;
const ONE = PROMPTS.findIndex((_, i) => blanksOf(i) === 1);
const TWO = PROMPTS.findIndex((_, i) => blanksOf(i) === 2);
const bytes = (x: unknown): number => new TextEncoder().encode(JSON.stringify(x)).length;

const start = (n: number, st: Partial<FBSettings> = {}, prompt = ONE, seed = 7): FBState => ({ ...init(players(n), { ...settings, ...st }, seed, T0, 'online'), prompt });
function must(s: FBState, seat: number, a: FBAction, now = T0): FBState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}
const others = (s: FBState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => i !== s.judge && !s.gone[i]);
const cardsOf = (s: FBState, seat: number) => s.hands[seat]!.slice(0, blanksOf(s.prompt));
/** Every player except the judge sends the first cuttings of their hand. */
function playAll(s: FBState, now = T0, skip: number[] = []): FBState {
  let t = s;
  for (const i of others(s)) if (!t.played[i] && !skip.includes(i) && t.phase === 'submit') t = must(t, i, { t: 'play', cards: cardsOf(t, i) }, now);
  return t;
}
function readAll(s: FBState, now = T0): FBState {
  let t = s;
  while (t.seen < t.order!.length) t = must(t, t.judge, { t: 'show', page: t.seen }, now);
  return t;
}
const printed = (s: FBState, page = 0): FBState => must(readAll(playAll(s)), s.judge, { t: 'pick', page });

describe('content', () => {
  const norm = (x: string) => x.toLowerCase().replace(/^(a|an|the|one) /, '').replace(/[^a-z0-9_ ]/g, '');
  it('has enough headlines and cuttings, without duplicates', () => {
    expect(FAMILY_PROMPTS.length).toBeGreaterThanOrEqual(150);
    expect(ADULT_PROMPTS.length).toBeGreaterThanOrEqual(50);
    expect(ADULT_ANSWERS.length).toBeGreaterThanOrEqual(120);
    // 24 full hands, two cuttings on every page and a swapped hand must fit in the family deck.
    expect(FAMILY_ANSWERS.length).toBeGreaterThanOrEqual(24 * HAND + 23 * 2 + HAND);
    expect(new Set(ANSWERS.map(norm)).size).toBe(ANSWERS.length);
    expect(new Set(PROMPTS.map(norm)).size).toBe(PROMPTS.length);
    expect(PROMPTS.filter((_, i) => blanksOf(i) === 2).length).toBeGreaterThanOrEqual(25);
  });

  it('headlines and cuttings fit together: no article before a blank, no present-tense verb after one', () => {
    for (const p of PROMPTS) {
      expect([1, 2]).toContain(p.split('___').length - 1);
      expect(p).not.toMatch(/\b(a|an|the|my|his|her|our|their|every|each|one|two|many) ___/i);
      expect(p).not.toMatch(/___ (is|are|was|were|has|have|wins|win|takes|makes|does|gets)\b/);
      expect(p.length).toBeLessThanOrEqual(62);
    }
    for (const a of ANSWERS) {
      expect(a.length).toBeLessThanOrEqual(44);
      expect(a).toMatch(/^[a-z]/);
      expect(a).not.toMatch(/[.!?]$/);
      for (const w of a.split(' ')) expect(w.length).toBeLessThanOrEqual(16);
    }
  });

  it('passes its own word filter', () => {
    for (const t of [...FAMILY_ANSWERS, ...FAMILY_PROMPTS]) expect(tooStrong(t, false), t).toBe(false);
    for (const t of [...ADULT_ANSWERS, ...ADULT_PROMPTS]) expect(tooStrong(t, true), t).toBe(false);
  });
});

describe('word filter for written cuttings', () => {
  it('lets innocent words through: place names, birds, words that contain others', () => {
    for (const t of [
      'a weekend in Scunthorpe', 'the Penistone brass band', 'Essex and Sussex', 'a cocktail in Cockermouth', 'shiitake soup', 'shitake mushrooms', 'a classic assassin', 'bass guitar class', 'a pair of blue tits', 'two great tits and a coal tit',
      'pussy willow', 'a grape trapeze', 'a peacock', 'hancock', 'the Matsushita radio', 'an analysis of Uranus', 'Dick Whittington', 'a title and a subtitle', 'a chink in the armour', 'kaffir lime leaves', 'flame retardant pyjamas', 'a Maine coon',
      'faggots and peas', 'a field of rape', 'oilseed rape', 'hell of a damn queue', 'a bookkeeper', '455 cans', 'class of 1999', 'A B C D', 'a pricking thumb', 'snigger', 'a niggle', 'Mississippi', 'Therapist wanted', 'a saturated sponge', 'cummerbund', 'hello!!!', 'f', '***',
    ])
      expect(tooStrong(t, false), t).toBe(false);
  });
  it('stops strong language, also when it is dressed up a little', () => {
    for (const t of ['fuck', 'a FUCKING goose', 'motherfucker', 'fuuuuck', 'shiiit', 'f u c k this', 'f.u.c.k', 'f*ck', 's**t', 'sh1t', 'sh!t', '$hit', 'bullshit', 'what a cunt', 'a wanker', 'b1tch', 'an arsehole', 'pórn', 'shit-show', 'f\u200buck'.replace('\u200b', '')])
      expect(tooStrong(t, false), t).toBe(true);
  });
  it('with 18+ on only slurs are stopped', () => {
    expect(tooStrong('a shit sandwich', true)).toBe(false);
    expect(tooStrong('f*ck it', true)).toBe(false);
    for (const t of ['faggot', 'a r3tard', 'tranny']) for (const adult of [true, false]) expect(tooStrong(t, adult), t).toBe(true);
  });
  it('the host refuses them too, and nothing is used up', () => {
    const s = start(4);
    const a = others(s)[0]!;
    expect(apply(s, a, { t: 'play', cards: ['a shit goose'] }, T0)).toBeNull();
    expect(s.left[a]).toBe(1);
    expect(apply({ ...s, settings: { ...s.settings, adult: true } }, a, { t: 'play', cards: ['a shit goose'] }, T0)).not.toBeNull();
    expect(apply(s, a, { t: 'play', cards: ['a night out in Scunthorpe'] }, T0)).not.toBeNull();
  });
});

describe('fill the blank rules', () => {
  it('deals seven different cuttings each, family only by default', () => {
    for (const n of [3, 8, 16, 24]) {
      const s = init(players(n), settings, 11, T0, 'online');
      const all = s.hands.flat();
      expect(s.hands.every((h) => h.length === HAND)).toBe(true);
      expect(new Set(all).size).toBe(all.length);
      expect(all.every((c) => c < FAMILY_ANSWERS.length)).toBe(true);
      expect(s.promptPile.every((p) => p < FAMILY_PROMPTS.length)).toBe(true);
    }
    const a = init(players(5), { ...settings, adult: true }, 3, T0, 'online');
    expect(a.pile.some((c) => c >= FAMILY_ANSWERS.length)).toBe(true);
  });

  it('only cuttings from the own hand, the right number, no repeats, never the judge, only once', () => {
    const s = start(4, {}, TWO);
    const a = others(s)[0]!;
    const h = s.hands[a]!;
    expect(apply(s, s.judge, { t: 'play', cards: s.hands[s.judge]!.slice(0, 2) }, T0)).toBeNull();
    expect(apply(s, a, { t: 'play', cards: s.hands[others(s)[1]!]!.slice(0, 2) }, T0)).toBeNull();
    expect(apply(s, a, { t: 'play', cards: [h[0]!] }, T0)).toBeNull();
    expect(apply(s, a, { t: 'play', cards: [h[0]!, h[0]!] }, T0)).toBeNull();
    const t = must(s, a, { t: 'play', cards: [h[3]!, h[1]!] });
    expect(t.played[a]).toEqual([h[3], h[1]]); // the order of the blanks
    expect(apply(t, a, { t: 'play', cards: h.slice(0, 2) }, T0)).toBeNull();
  });

  it('a written cutting works once per match, not once per round', () => {
    let s = start(4);
    const a = others(s)[0]!;
    s = must(s, a, { t: 'play', cards: ['my own words'] });
    expect(privateView(s, a)!.left).toBe(0);
    s = printed(s);
    for (let round = 2; round <= 5; round++) {
      s = { ...must(s, 0, { t: 'next' }), prompt: ONE };
      if (s.judge !== a) expect(apply(s, a, { t: 'play', cards: ['again'] }, T0)).toBeNull();
      const b = others(s).find((i) => i !== a)!;
      expect(privateView(s, b)!.left).toBe(1);
      s = printed(s, 0);
      if (s.phase === 'over') break;
    }
    expect(s.left[a]).toBe(0);
  });

  it('two written cuttings: both in one headline or one at a time; none when the setting is 0', () => {
    const s = start(4, { blanks: 2 }, TWO);
    const a = others(s)[0]!;
    expect(must(s, a, { t: 'play', cards: ['one', 'two'] }).left[a]).toBe(0);
    expect(must(s, a, { t: 'play', cards: [s.hands[a]![0]!, 'two'] }).left[a]).toBe(1);
    expect(apply(start(4, { blanks: 1 }, TWO), a, { t: 'play', cards: ['one', 'two'] }, T0)).toBeNull();
    expect(apply(start(4, { blanks: 0 }), others(start(4, { blanks: 0 }))[0]!, { t: 'play', cards: ['one'] }, T0)).toBeNull();
  });

  it('the judge turns the pages one by one, can go back, and prints only after reading them all', () => {
    let s = playAll(start(5));
    expect(s.phase).toBe('judge');
    expect(s.order!.slice().sort()).toEqual(others(s));
    const j = s.judge;
    expect(s.clock!.limitMs).toBe(readMs(4));
    expect(apply(s, others(s)[0]!, { t: 'show', page: 1 }, T0)).toBeNull();
    expect(apply(s, j, { t: 'show', page: 2 }, T0)).toBeNull(); // no skipping
    expect(apply(s, j, { t: 'pick', page: 0 }, T0)).toBeNull(); // not before all are read
    s = must(s, j, { t: 'show', page: 1 });
    const clock = s.clock;
    s = must(s, j, { t: 'show', page: 0 });
    expect(s.clock).toEqual(clock); // looking back gives no new time
    s = readAll(must(s, j, { t: 'show', page: 1 }));
    expect(s.clock!.limitMs).toBe(CHOOSE_MS);
    expect(apply(s, others(s)[0]!, { t: 'pick', page: 0 }, T0)).toBeNull();
    const sent = s.played;
    const t = must(s, j, { t: 'pick', page: 2 });
    const w = s.order![2]!;
    expect(t).toMatchObject({ phase: 'result', result: { how: 'judge', pages: [2], votes: null } });
    expect(t.scores[w]).toBe(1);
    expect(publicView(t).authors).toEqual(s.order);
    for (const i of others(s)) {
      expect(t.hands[i]!.length).toBe(HAND);
      for (const c of sent[i]!) expect(t.hands[i]).not.toContain(c);
    }
    const u = must(t, 0, { t: 'next' });
    expect(u.judge).toBe((j + 1) % 5);
    expect(u.judge).toBe(judgeAfter(publicView(t)));
    expect(tick(t, T0 + resultMs(4))!.round).toBe(2);
  });

  it('a headline that came in alone wins at once; no headline gives no point', () => {
    const s = start(4);
    const a = others(s)[1]!;
    expect(tick(s, T0 + 59_000)).toBeNull();
    const solo = tick(must(s, a, { t: 'play', cards: cardsOf(s, a) }), T0 + 60_000)!;
    expect(solo).toMatchObject({ phase: 'result', result: { how: 'solo', pages: [0] } });
    expect(solo.scores[a]).toBe(1);
    const none = tick(s, T0 + 60_000)!;
    expect(none).toMatchObject({ phase: 'result', result: { how: 'empty', pages: [] } });
    expect(none.scores).toEqual([0, 0, 0, 0]);
  });

  it('an idle judge: the others vote, never for their own page, and can change their vote', () => {
    const s = playAll(start(5));
    const v = tick(s, T0 + readMs(4))!;
    expect(v.phase).toBe('vote');
    expect(publicView(v).subs).toHaveLength(4);
    const [a, b, c, d] = v.order!;
    expect(apply(v, v.judge, { t: 'vote', page: 0 }, T0)).toBeNull();
    expect(apply(v, a!, { t: 'vote', page: 0 }, T0)).toBeNull();
    let t = must(v, a!, { t: 'vote', page: 1 });
    t = must(t, a!, { t: 'vote', page: 2 });
    expect(privateView(t, a!)!.vote).toBe(2);
    t = must(t, b!, { t: 'vote', page: 2 });
    t = must(t, c!, { t: 'vote', page: 0 });
    expect(JSON.stringify(publicView(t))).not.toContain('"votes":[');
    t = must(t, d!, { t: 'vote', page: 2 });
    expect(t).toMatchObject({ phase: 'result', result: { how: 'vote', pages: [2], votes: [1, 0, 3, 0] } });
    expect(t.scores[c!]).toBe(1);
  });

  it('votes: a tie gives a point to each, no votes give none, and it never takes longer than the clock', () => {
    const v = tick(playAll(start(5)), T0 + readMs(4))!;
    const [a, b] = v.order!;
    let t = must(v, a!, { t: 'vote', page: 1 });
    t = must(t, b!, { t: 'vote', page: 0 });
    const tie = tick(t, v.clock!.endsAt)!;
    expect(tie.result).toMatchObject({ how: 'vote', pages: [0, 1] });
    expect([tie.scores[a!], tie.scores[b!]]).toEqual([1, 1]);
    const none = tick(v, v.clock!.endsAt)!;
    expect(none.result).toMatchObject({ how: 'none', pages: [] });
    expect(none.scores.every((x) => x === 0)).toBe(true);
    expect(v.clock!.limitMs).toBe(voteMs(4));
  });

  it('two headlines and nobody neutral to vote: both win at once; with a neutral voter there is a vote', () => {
    const three = tick(playAll(start(3)), T0 + readMs(2))!;
    expect(three).toMatchObject({ phase: 'result', result: { how: 'shared', pages: [0, 1] } });
    expect(three.scores.reduce((x, y) => x + y)).toBe(2);
    const s = start(4);
    const lazy = others(s)[0]!;
    const four = tick(tick(playAll(s, T0, [lazy]), T0 + 60_000)!, T0 + 60_000 + readMs(2))!;
    expect(four.phase).toBe('vote');
    expect(must(must(must(four, lazy, { t: 'vote', page: 1 }), four.order![0]!, { t: 'vote', page: 1 }), four.order![1]!, { t: 'vote', page: 0 }).result!.pages).toEqual([1]);
  });

  it('a player who misses two rounds is not waited for, is not made judge, and is back with the first move', () => {
    let s = start(5, { target: 10 });
    const away = (s.judge + 3) % 5;
    for (let i = 0; i < AWAY_AFTER; i++) {
      s = tick(playAll(s, s.clock!.endsAt - 1000, [away]), s.clock!.endsAt)!;
      s = must(readAll(s, s.clock!.endsAt - 1), s.judge, { t: 'pick', page: 0 }, s.clock!.endsAt);
      if (i === 0) s = { ...must(s, s.judge, { t: 'next' }, s.clock!.endsAt), prompt: ONE };
    }
    expect(publicView(s).away[away]).toBe(true);
    expect(summary(publicView(s)).toAct).not.toContain(away); // not counted for "Next"
    expect(apply(s, away, { t: 'next' }, T0)).toBeNull(); // and cannot skip the page for everybody alone
    expect(judgeAfter(publicView(s))).not.toBe(away);
    const n = { ...must(s, s.judge, { t: 'next' }), prompt: ONE };
    expect(n.judge).not.toBe(away);
    expect(playAll(n, T0, [away]).phase).toBe('judge'); // no waiting
    const back = must(n, away, { t: 'play', cards: cardsOf(n, away) });
    expect(publicView(back).away[away]).toBe(false);
    expect(publicView(must(s, away, { t: 'here' })).away[away]).toBe(false);
    expect(apply(must(s, away, { t: 'here' }), away, { t: 'here' }, T0)).toBeNull();
  });

  it('when nearly everybody is absent, the match ends instead of running on alone', () => {
    let s = start(4, { target: 10 });
    let now = T0;
    for (let i = 0; i < 200 && s.phase !== 'over'; i++) {
      now = s.clock!.endsAt;
      s = tick(s, now)!;
    }
    expect(s).toMatchObject({ phase: 'over', ended: 'few' });
    expect(s.round).toBeLessThanOrEqual(LOST_AFTER * 2 + 2);
    expect(summary(publicView(s)).outcome!.winners).toEqual([]);
  });

  it('swap: once per match, before sending, all seven are new', () => {
    const s = start(4);
    const [a, b] = others(s);
    expect(apply(s, s.judge, { t: 'trade' }, T0)).toBeNull();
    const t = must(s, a!, { t: 'trade' });
    expect(t.hands[a!]!.length).toBe(HAND);
    expect(t.hands[a!]!.some((c) => s.hands[a!]!.includes(c))).toBe(false);
    expect(apply(t, a!, { t: 'trade' }, T0)).toBeNull();
    expect(apply(must(s, b!, { t: 'play', cards: cardsOf(s, b!) }), b!, { t: 'trade' }, T0)).toBeNull();
  });

  it('the first to the target wins; the results carry the printed headlines', () => {
    let s = start(3, { target: 3 });
    for (let i = 0; i < 40 && s.phase !== 'over'; i++) {
      if (s.phase === 'result') s = must(s, 0, { t: 'next' });
      s = playAll(s);
      s = must(readAll(s), s.judge, { t: 'pick', page: Math.max(0, s.order!.indexOf(1)) });
    }
    expect(s).toMatchObject({ phase: 'over', ended: 'target' });
    const pub = publicView(s);
    expect(summary(pub).outcome).toEqual({ winners: [1], text: 'First to 3 points.' });
    expect(pub.wins).toHaveLength(3);
    expect(pub.wins!.every((w) => w.seat === 1)).toBe(true);
    expect(privateView(s, 0)).toBeNull();
  });

  it('24 players over the longest match: hands stay full and without doubles', () => {
    let s = start(24, { target: 10 });
    for (let r = 0; r < 240 && s.phase !== 'over'; r++) {
      s = must(s, others(s)[r % 23]!, { t: 'play', cards: cardsOf(s, others(s)[r % 23]!) });
      const trader = others(s).find((i) => !s.traded[i] && !s.played[i]);
      if (trader !== undefined) s = must(s, trader, { t: 'trade' });
      s = playAll(s);
      s = must(readAll(s), s.judge, { t: 'pick', page: r % 23 });
      const all = s.hands.flat();
      expect(all).toHaveLength(24 * HAND);
      expect(new Set(all).size).toBe(all.length);
      if (s.phase !== 'over') s = must(s, 0, { t: 'next' });
    }
    expect(s.phase).toBe('over');
  });
});

describe('players leaving', () => {
  it('while choosing: nobody waits for them; if the judge leaves, the others choose the winner together', () => {
    const s = start(5);
    const [a] = others(s);
    const l = leave(s, a!, T0)!;
    expect(l.phase).toBe('submit');
    expect(playAll(l).phase).toBe('judge');
    const last = playAll(s, T0, [a!]);
    expect(leave(last, a!, T0)!.phase).toBe('judge'); // the last one we waited for
    const j = leave(s, s.judge, T0)!;
    expect(j.phase).toBe('submit');
    expect(playAll(j).phase).toBe('vote');
    expect(summary(publicView(playAll(j))).toAct).toEqual(others(j));
  });

  it('while reading and voting: the round goes on, the page stays and keeps its secret', () => {
    const s = playAll(start(5));
    const author = s.order![1]!;
    const l = leave(s, author, T0)!;
    expect(l.order).toEqual(s.order);
    expect(publicView(l).authors).toBeNull();
    const v = leave(s, s.judge, T0)!;
    expect(v.phase).toBe('vote');
    let t = v;
    for (const i of others(v).slice(1)) t = must(t, i, { t: 'vote', page: t.order!.indexOf(i) === 0 ? 1 : 0 });
    expect(t.phase).toBe('vote');
    expect(leave(t, others(v)[0]!, T0)!.phase).toBe('result'); // the last vote we waited for
  });

  it('a player who left never wins the match, and fewer than three players end it in every phase', () => {
    const sub = start(3);
    const read = playAll(sub);
    const res = printed(sub);
    const gone = leave({ ...res, scores: [3, 3, 3].map((x, i) => (i === 1 ? 4 : x)) }, 1, T0)!;
    expect(gone).toMatchObject({ phase: 'over', ended: 'few' });
    expect(summary(publicView(gone)).outcome!.winners).toEqual([0, 2]);
    for (const s of [sub, read]) for (let i = 0; i < 3; i++) expect(leave(s, i, T0)).toMatchObject({ phase: 'over', ended: 'few' });
    for (const s of [sub, read, res, gone]) expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(leave(s, 0, T0)!), priv: null })))).not.toBeNull();
    expect(leave(gone, 1, T0)).toBeNull();
    expect(privateView(leave(start(5), 2, T0)!, 2)).toBeNull();
  });
});

describe('fill the blank views', () => {
  it('pages become public one by one; authors, hands and written words stay secret until the verdict', () => {
    let s = start(5, {}, TWO);
    const a = others(s)[0]!;
    s = must(s, a, { t: 'play', cards: [s.hands[a]![0]!, 'SECRET-WRITING'] });
    for (let i = 0; i < 5; i++) expect(JSON.stringify({ pub: publicView(s), priv: privateView(s, i) })).not.toContain('SECRET-WRITING');
    s = playAll(s);
    for (let k = 1; k <= 4; k++) {
      const pub = publicView(s);
      expect(pub.subs).toHaveLength(k);
      expect(pub.total).toBe(4);
      expect(pub.authors).toBeNull();
      expect(JSON.stringify(pub.subs).includes('SECRET-WRITING')).toBe(s.order!.indexOf(a) < k);
      // Who has written cuttings left, or which page is whose, is for the owner only (the judge learns nothing either).
      expect(Object.keys(pub)).not.toContain('left');
      for (let i = 0; i < 5; i++) {
        const q = privateView(s, i)!;
        expect(q.own).toBe(i === s.judge ? null : s.order!.indexOf(i));
        expect(q.hand).toEqual(s.hands[i]);
        expect(JSON.stringify(q)).not.toContain('SECRET-WRITING');
      }
      if (k < 4) s = must(s, s.judge, { t: 'show', page: k });
    }
  });

  it('the public view is the same whoever wrote which page', () => {
    const s = readAll(playAll(start(6)));
    const swapped: FBState = { ...s, order: s.order!.slice().reverse(), played: s.played.slice() };
    s.order!.forEach((seat, i) => (swapped.played[swapped.order![i]!] = s.played[seat]!));
    expect(publicView(swapped)).toEqual(publicView(s));
  });

  it('the page order does not follow the seats or the order of sending', () => {
    const first = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = playAll(start(5, {}, ONE, seed));
      first.add(others(s).indexOf(s.order![0]!));
    }
    expect(first.size).toBe(4);
  });

  it('parseView round-trips every phase and rejects junk', () => {
    const s = start(5);
    const read = readAll(playAll(s));
    const vote = tick(read, T0 + CHOOSE_MS)!;
    const states = [s, read, must(vote, vote.order![0]!, { t: 'vote', page: 1 }), must(read, read.judge, { t: 'pick', page: 0 }), tick(s, T0 + 60_000)!, leave(leave(leave(read, 0, T0)!, 1, T0)!, 2, T0)!];
    for (const st of states)
      for (const seat of [null, 0, 1, 2, 3, 4]) {
        const v = { pub: publicView(st), priv: seat === null ? null : privateView(st, seat) };
        expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
      }
    const bad = (f: (v: any) => void) => {
      const v = JSON.parse(JSON.stringify({ pub: publicView(read), priv: privateView(read, 0) }));
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'nope'));
    bad((v) => (v.pub.n = 2));
    bad((v) => (v.pub.judge = 9));
    bad((v) => (v.pub.prompt = 99999));
    bad((v) => (v.pub.scores = [1]));
    bad((v) => (v.pub.away = null));
    bad((v) => (v.pub.subs = null));
    bad((v) => (v.pub.subs = [[99999]]));
    bad((v) => (v.pub.subs = [[]]));
    bad((v) => (v.pub.at = 4));
    bad((v) => (v.pub.total = 2));
    bad((v) => (v.pub.authors = [1, 2, 3, 4, 5, 6]));
    bad((v) => (v.pub.timer = { n: 1, limitMs: -5 }));
    bad((v) => (v.pub.result = { how: 'x', pages: [], votes: null }));
    bad((v) => (v.pub.result = { how: 'judge', pages: [7], votes: null }));
    bad((v) => (v.pub.phase = 'result'));
    bad((v) => (v.pub.wins = [{ seat: 0, prompt: 0, cards: [] }]));
    bad((v) => (v.priv.hand = [1, 2, 3, 4, 5, 6, 7, 8]));
    bad((v) => (v.priv.hand = [99999]));
    bad((v) => (v.priv.mine = [1, 2, 3]));
    bad((v) => (v.priv.left = 9));
    bad((v) => (v.priv.own = 'a'));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans text and rejects junk', () => {
    expect(parseAction({ t: 'play', cards: [3, '  hello\n  world  '] })).toEqual({ t: 'play', cards: [3, 'hello world'] });
    expect(parseAction({ t: 'play', cards: ['x'.repeat(200)] })).toEqual({ t: 'play', cards: ['x'.repeat(60)] });
    for (const t of ['show', 'pick', 'vote']) expect(parseAction({ t, page: 3 })).toEqual({ t, page: 3 });
    for (const t of ['trade', 'next', 'here']) expect(parseAction({ t })).toEqual({ t });
    for (const x of [null, 5, {}, { t: 'nope' }, { t: 'play' }, { t: 'play', cards: [] }, { t: 'play', cards: [1, 2, 3] }, { t: 'play', cards: [99999] }, { t: 'play', cards: [-1] }, { t: 'play', cards: ['   '] }, { t: 'play', cards: [{}] }, { t: 'pick', page: -1 }, { t: 'pick' }, { t: 'vote', page: 1.5 }]) expect(parseAction(x)).toBeNull();
  });

  it('settings and game flags', () => {
    expect(parseSettings({ target: 99, timer: 'x', blanks: 5, adult: 'yes' })).toEqual(game.settings.defaults);
    expect(parseSettings({ target: 10, timer: 90, blanks: 2, adult: true })).toEqual({ target: 10, timer: 90, blanks: 2, adult: true });
    expect(game.settings.defaults.adult).toBe(false);
    expect(game.settings.summary({ ...settings, blanks: 1 })).toContain('1 written cutting per match');
    expect([game.minPlayers, game.maxPlayers, game.bigRoomMax, game.passAndPlay]).toEqual([3, 16, 24, false]);
    expect(game.engine.bot).toBeUndefined();
  });

  it('budgets at 24 players, in bytes, with the longest written words in every phase', () => {
    const long = '\u{1F9C0}'.repeat(60);
    let s = start(24, { blanks: 2, target: 3 }, TWO);
    for (const i of others(s)) s = must(s, i, { t: 'play', cards: [long, long] });
    const read = readAll(s);
    const vote = tick(read, T0 + CHOOSE_MS)!;
    const res = must(read, read.judge, { t: 'pick', page: 3 });
    const w = s.order![3]!;
    const end: FBState = { ...res, phase: 'over', ended: 'target', wins: Array.from({ length: 20 }, () => ({ seat: w, prompt: TWO, cards: [long, long] })) };
    expect(parseView(JSON.parse(JSON.stringify({ pub: publicView(end), priv: null })))).not.toBeNull();
    for (const st of [start(24), s, read, vote, res, end]) {
      expect(bytes(publicView(st))).toBeLessThanOrEqual(24 * 1024);
      for (let seat = 0; seat < 24; seat++) expect(bytes(privateView(st, seat))).toBeLessThanOrEqual(300);
    }
    expect(jsonSize({ t: 'play', cards: [long, long] })).toBeLessThan(4096);
  });
});

describe('fill the blank full matches (MatchRunner, manual mode)', () => {
  for (const [n, extra] of [[3, {}], [7, { blanks: 2 }], [16, { target: 3 }], [24, { adult: true, target: 3 }]] as [number, Partial<FBSettings>][]) {
    it(`${n} players, with idle judges, late players, people leaving and majority "Next"`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), { ...settings, ...extra }, { manual: true, majorityNext: true, now: () => clock, seed: n * 13, mode: n > 16 ? 'big' : 'online' });
      const st = () => r.state as FBState;
      const seen = new Set<string>();
      let guard = 0;
      while (!r.over && guard++ < 6000) {
        const s = st();
        seen.add(s.phase);
        const toAct = r.summary().toAct;
        for (const seat of [0, n - 1]) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        const wait = () => {
          clock = s.clock!.endsAt;
          r.tick();
          expect(st()).not.toBe(s);
        };
        if (s.round === 4 && n > 5 && !s.gone[2]) r.leave(2);
        else if (s.phase === 'submit') {
          for (const seat of toAct) {
            if (seat === n - 1 && s.round % 4 === 0) continue;
            const need = blanksOf(s.prompt);
            const cards = s.left[seat]! > 0 && seat % 3 === 0 ? ['Custom ' + seat, ...s.hands[seat]!.slice(0, need - 1)] : s.hands[seat]!.slice(0, need);
            expect(r.submit(seat, { t: 'play', cards })).toBe(true);
          }
          if (st().phase === 'submit') (clock = st().clock!.endsAt), r.tick();
        } else if (s.phase === 'judge') {
          if (s.round % 3 === 2) wait();
          else if (s.seen < s.order!.length) expect(r.submit(s.judge, { t: 'show', page: s.seen })).toBe(true);
          else expect(r.submit(s.judge, { t: 'pick', page: s.round % s.order!.length })).toBe(true);
        } else if (s.phase === 'vote') {
          for (const seat of toAct) if (st().phase === 'vote') r.submit(seat, { t: 'vote', page: s.order![0] === seat ? 1 : 0 });
          expect(st().phase).not.toBe('vote');
        } else if (s.phase === 'result') {
          for (const seat of toAct) if (st().round === s.round && !r.over) expect(r.submit(seat, { t: 'next' })).toBe(true);
          expect(st().round === s.round + 1 || r.over).toBe(true);
        }
      }
      expect(r.over).toBe(true);
      if (n > 3) expect(seen.has('vote')).toBe(true);
      const out = r.summary().outcome!;
      expect(out.winners.length).toBeGreaterThan(0);
      for (const w of out.winners) expect(st().scores[w]).toBeGreaterThanOrEqual(st().settings.target);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
