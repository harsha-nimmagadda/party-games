import { describe, expect, it } from 'vitest';
import game from '../src/games/sketch-rush';
import {
  apply,
  editDistance,
  FEED_MAX,
  GUESS_GAP_MS,
  guessPoints,
  hintsAt,
  init,
  judgeGuess,
  leave,
  MAX_DRAWERS_PER_ROUND,
  maskOf,
  parseAction,
  parseView,
  PICK_MS,
  poolFor,
  privateView,
  publicView,
  REVEAL_MS,
  STROKE_CHARS,
  summary,
  tick,
  DEFAULT_SETTINGS,
  type SRAction,
  type SRSettings,
  type SRState,
} from '../src/games/sketch-rush/engine';
import { encodeStrokes, simplify, type Stroke } from '../src/party/draw';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { MatchRunner } from '../src/shell/runner';
import { makeRng } from '../src/games/rng';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings: SRSettings = { rounds: 2, seconds: 80, level: 'mixed', words: 'all', adult: false };
const T0 = 1_000_000;
const DRAW_MS = settings.seconds * 1000;

function must(s: SRState, seat: number, a: SRAction, now = T0): SRState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}

/** A turn in the draw phase with a known word. */
function drawing(n: number, word = 'elephant', seed = 1, st: SRSettings = settings): SRState {
  let s = init(players(n), st, seed, T0);
  s = { ...s, choices: [word, 'zebra', 'kite'] };
  s = must(s, s.drawer, { t: 'pick', i: 0 });
  expect(s.phase).toBe('draw');
  return s;
}
const others = (s: SRState) => Array.from({ length: s.n }, (_, i) => i).filter((i) => i !== s.drawer);

/** A realistic scribble stroke (random walk, simplified like the pad does). */
function scribble(rng: ReturnType<typeof makeRng>, pts = 40): Stroke {
  let x = 100 + rng.int(800),
    y = 100 + rng.int(800);
  const p = [x, y];
  for (let i = 1; i < pts; i++) {
    x = Math.max(0, Math.min(1023, x + rng.int(41) - 20));
    y = Math.max(0, Math.min(1023, y + rng.int(41) - 20));
    p.push(x, y);
  }
  return { c: rng.int(10), s: rng.int(3), p: simplify(p) };
}
const strokeAction = (s: SRState, rng: ReturnType<typeof makeRng>, pts = 40): SRAction => ({ t: 'stroke', i: s.strokes.length, d: encodeStrokes([scribble(rng, pts)]) });

describe('sketch rush rules', () => {
  it('starts with a drawer privately picking from 3 distinct words', () => {
    const s = init(players(5), settings, 7, T0);
    expect(s.phase).toBe('pick');
    expect(new Set(s.choices).size).toBe(3);
    const pv = privateView(s, s.drawer)!;
    expect(pv.choices).toEqual(s.choices);
    for (const o of others(s)) expect(privateView(s, o)).toBeNull();
    const pub = JSON.stringify(publicView(s));
    for (const w of s.choices) expect(pub).not.toContain(JSON.stringify(w));
    expect(summary(publicView(s)).toAct).toEqual([s.drawer]);
    expect(apply(s, others(s)[0]!, { t: 'pick', i: 0 }, T0)).toBeNull();
  });

  it('picking times out to the first choice', () => {
    const s = init(players(3), settings, 2, T0);
    expect(tick(s, T0 + PICK_MS - 1)).toBeNull();
    const t = tick(s, T0 + PICK_MS)!;
    expect(t.phase).toBe('draw');
    expect(t.word).toBe(s.choices[0]);
  });

  it('the word shape is public, the word is not; hints reveal letters at 50% and 75% but never all', () => {
    let s = drawing(4, 'ice cream');
    expect(publicView(s).mask).toBe('___ _____');
    expect(privateView(s, s.drawer)).toEqual({ word: 'ice cream' });
    s = tick(s, T0 + DRAW_MS * 0.5)!;
    expect(s.shown).toBe(1);
    expect(tick(s, T0 + DRAW_MS * 0.6)).toBeNull();
    s = tick(s, T0 + DRAW_MS * 0.75)!;
    expect(s.shown).toBe(2);
    const m = publicView(s).mask!;
    expect(m.replace(/[_ ]/g, '').length).toBe(2);
    expect(hintsAt(3, 1)).toBe(1);
    expect(hintsAt(3, 0.5)).toBe(0);
    expect(hintsAt(2, 1)).toBe(0);
    expect(hintsAt(5, 0.6)).toBe(1);
    expect(maskOf("jack-o'-lantern", [0])).toBe("j___-_'-_______");
  });

  it('streams strokes: drawer only, in order, undo / clear, budget refuses past "canvas full"', () => {
    const rng = makeRng(5);
    let s = drawing(3);
    const guesser = others(s)[0]!;
    expect(apply(s, guesser, strokeAction(s, rng), T0)).toBeNull();
    s = must(s, s.drawer, strokeAction(s, rng));
    s = must(s, s.drawer, strokeAction(s, rng));
    expect(publicView(s).strokes.length).toBe(2);
    expect(apply(s, s.drawer, { t: 'stroke', i: 1, d: s.strokes[1]! }, T0)).toBeNull(); // stale resend
    s = must(s, s.drawer, { t: 'undo', k: 1 });
    expect(s.strokes.length).toBe(1);
    expect(apply(s, s.drawer, { t: 'undo', k: 1 }, T0)).toBeNull();
    s = must(s, s.drawer, { t: 'undo', k: 0 });
    expect(s.strokes).toEqual([]);
    expect(s.strokeChars).toBe(0);
    // Fill it up.
    let guard = 0;
    for (;;) {
      const t = apply(s, s.drawer, strokeAction(s, rng, 120), T0);
      if (!t) break;
      s = t;
      expect(guard++).toBeLessThan(400);
    }
    expect(s.strokeChars).toBeLessThanOrEqual(STROKE_CHARS);
    expect(publicView(s).full || s.strokeChars > STROKE_CHARS - 600).toBe(true);
    // Not drawing any more after the turn.
    const r = tick(s, T0 + DRAW_MS)!;
    expect(r.phase).toBe('reveal');
    expect(apply(r, r.drawer, strokeAction(r, rng), T0)).toBeNull();
  });

  it('wrong guesses go to the feed, correct ones never show the word, near misses stay private', () => {
    let s = drawing(5, 'elephant');
    const [a, b, c, d] = others(s);
    s = must(s, a!, { t: 'guess', g: 'mammoth' }, T0 + 1000);
    expect(publicView(s).feed).toEqual([{ s: a, g: 'mammoth' }]);
    expect(apply(s, a!, { t: 'guess', g: 'rhino' }, T0 + 1000 + GUESS_GAP_MS - 1)).toBeNull(); // anti-spam
    s = must(s, b!, { t: 'guess', g: 'Elephent' }, T0 + 2000); // close
    expect(publicView(s).feed.length).toBe(1);
    expect(privateView(s, b!)).toEqual({ close: { g: 'Elephent', n: 1 } });
    expect(privateView(s, a!)).toBeNull();
    s = must(s, c!, { t: 'guess', g: 'is it an elephant?' }, T0 + 2000); // contains the word: never broadcast
    expect(JSON.stringify(publicView(s)).toLowerCase()).not.toContain('eleph');
    s = must(s, d!, { t: 'guess', g: 'The Elephants!' }, T0 + 10_000); // plural + article = right
    expect(s.guessed[d!]).toBe(0);
    expect(publicView(s).feed[publicView(s).feed.length - 1]).toEqual({ s: d, ok: true });
    expect(privateView(s, d!)).toEqual({ word: 'elephant' });
    expect(s.scores[d!]).toBe(guessPoints((DRAW_MS - 10_000) / DRAW_MS, 0));
    expect(apply(s, d!, { t: 'guess', g: 'elephant' }, T0 + 20_000)).toBeNull(); // already got it
    expect(apply(s, s.drawer, { t: 'guess', g: 'elephant' }, T0 + 20_000)).toBeNull(); // drawer cannot guess
    expect(JSON.stringify(publicView(s)).toLowerCase()).not.toContain('eleph');
    expect(summary(publicView(s)).toAct).not.toContain(d);
  });

  it('when everyone got it the turn ends: speed / order scoring, drawer +2 per guesser, reveal shows the word', () => {
    let s = drawing(4, 'kite');
    const g = others(s);
    s = must(s, g[0]!, { t: 'guess', g: 'kite' }, T0 + 5_000);
    s = must(s, g[1]!, { t: 'guess', g: 'kites' }, T0 + 40_000);
    expect(s.phase).toBe('draw');
    s = must(s, g[2]!, { t: 'guess', g: 'KITE' }, T0 + 70_000);
    expect(s.phase).toBe('reveal');
    const r = publicView(s).result!;
    expect(r).toMatchObject({ word: 'kite', drawer: s.drawer, why: 'all' });
    expect(r.delta[s.drawer]).toBe(6);
    expect(r.delta[g[0]!]).toBeGreaterThan(r.delta[g[1]!]!);
    expect(r.delta[g[1]!]).toBeGreaterThan(r.delta[g[2]!]!);
    expect(s.scores).toEqual(r.delta);
    expect(privateView(s, s.drawer)).toBeNull();
    // Next: anyone; or the pause times out.
    const next = must(s, g[0]!, { t: 'next' });
    expect(next.phase).toBe('pick');
    expect(next.drawer).not.toBe(s.drawer);
    expect(tick(s, T0 + 70_000 + REVEAL_MS)!.phase).toBe('pick');
    expect(apply(next, 0, { t: 'next' }, T0)).toBeNull();
  });

  it('time out ends the turn; a drawer with no correct guesser scores nothing', () => {
    const s = drawing(3);
    const r = tick(s, T0 + DRAW_MS)!;
    expect(r.result).toMatchObject({ why: 'time', word: 'elephant' });
    expect(r.scores.every((v) => v === 0)).toBe(true);
  });

  it('everyone draws once per round; then the match is over with the top scorer winning', () => {
    let s = init(players(4), settings, 11, T0);
    const drawers: number[] = [];
    let now = T0;
    while (s.phase !== 'over') {
      if (s.phase === 'pick') {
        drawers.push(s.drawer);
        s = must(s, s.drawer, { t: 'pick', i: 1 }, now);
      } else if (s.phase === 'draw') {
        s = must(s, others(s)[0]!, { t: 'guess', g: s.word }, (now += 1000));
        now += DRAW_MS;
        s = tick(s, now)!;
      } else s = must(s, 0, { t: 'next' }, now);
    }
    expect(drawers.length).toBe(8);
    expect(new Set(drawers.slice(0, 4)).size).toBe(4);
    expect(drawers.slice(4)).toEqual(drawers.slice(0, 4));
    const sum = summary(publicView(s));
    const top = Math.max(...s.scores);
    expect(sum.outcome!.winners).toEqual(s.scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0));
    expect(top).toBeGreaterThan(0);
  });

  it('big rooms: at most 16 drawers per round, the rotation continues next round', () => {
    const s = init(players(50), { ...settings, rounds: 3 }, 3, T0);
    expect(s.plan.length).toBe(MAX_DRAWERS_PER_ROUND);
    let t = s;
    const seen: number[] = [];
    let now = T0;
    while (t.phase !== 'over') {
      if (t.phase === 'pick') seen.push(t.drawer);
      now += PICK_MS + DRAW_MS + REVEAL_MS;
      t = tick(t, now)!;
    }
    expect(seen.length).toBe(48);
    expect(new Set(seen).size).toBe(48);
  });

  it('leave(): drawer leaving skips / ends the turn, a guesser leaving can finish it, too few players ends the match', () => {
    const p = init(players(4), settings, 4, T0);
    const skip = leave(p, p.drawer, T0)!;
    expect(skip.phase).toBe('pick');
    expect(skip.drawer).not.toBe(p.drawer);
    const d = drawing(4);
    const gone = leave(d, d.drawer, T0)!;
    expect(gone.phase).toBe('reveal');
    expect(gone.result).toMatchObject({ why: 'left', word: 'elephant' });
    let e = drawing(3);
    const [a, b] = others(e);
    e = must(e, a!, { t: 'guess', g: 'elephant' });
    e = leave(e, b!, T0)!;
    expect(e.phase).toBe('reveal');
    expect(e.result!.why).toBe('all');
    const two = leave(drawing(2), 0, T0)!;
    expect(two.phase).toBe('over');
    expect(summary(publicView(two)).outcome).not.toBeNull();
    // A gone player is skipped as drawer.
    let f = init(players(3), settings, 9, T0);
    const order = f.plan;
    f = leave(f, order[1]!, T0)!;
    f = tick(tick(f, T0 + PICK_MS)!, T0 + PICK_MS + DRAW_MS)!;
    f = must(f, order[0]!, { t: 'next' });
    expect(f.drawer).toBe(order[2]);
  });

  it('judges guesses', () => {
    expect(judgeGuess('Elephants', 'elephant')).toBe('right');
    expect(judgeGuess('elepant', 'elephant')).toBe('close');
    expect(judgeGuess('elepnat', 'elephant')).toBe('close');
    expect(judgeGuess('cot', 'cat')).toBe('close');
    expect(judgeGuess('dog', 'cat')).toBe('wrong');
    expect(judgeGuess('my cat', 'cat')).toBe('close');
    expect(judgeGuess('ox', 'ax')).toBe('wrong');
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });

  it('word pools: settings filter, 18+ only when on, never empty', () => {
    const base = poolFor(DEFAULT_SETTINGS);
    expect(base.length).toBeGreaterThan(100);
    expect(poolFor({ ...DEFAULT_SETTINGS, adult: true }).length).toBeGreaterThan(base.length);
    for (const w of ['nature', 'everyday', 'people', 'fun'] as const) for (const l of ['easy', 'mixed', 'hard'] as const) expect(poolFor({ ...DEFAULT_SETTINGS, words: w, level: l }).length).toBeGreaterThanOrEqual(12);
  });
});

describe('sketch rush views', () => {
  it('redaction: only the drawer (and those who got it) see the word', () => {
    let s = drawing(6, 'giraffe', 3);
    const [a] = others(s);
    s = must(s, a!, { t: 'guess', g: 'giraffe' });
    const pub = publicView(s);
    expect(JSON.stringify({ ...pub, strokes: [] }).toLowerCase()).not.toContain('giraffe');
    for (let seat = 0; seat < s.n; seat++) {
      const json = JSON.stringify({ priv: privateView(s, seat) });
      expect(json.includes('giraffe')).toBe(seat === s.drawer || seat === a);
    }
    expect(JSON.stringify(s.hintOrder)).not.toBe('[]');
    expect(JSON.stringify(pub)).not.toContain('hintOrder');
    // Choices of the pick phase are private too, and other choices are never revealed.
    const p = init(players(4), settings, 9, T0);
    for (const o of others(p)) expect(JSON.stringify({ pub: { ...publicView(p), strokes: [] }, priv: privateView(p, o) })).not.toContain(p.choices[1]!);
  });

  it('parseView accepts real views and rejects malformed ones', () => {
    const rng = makeRng(2);
    let s = drawing(5, 'zebra');
    s = must(s, s.drawer, strokeAction(s, rng));
    s = must(s, others(s)[0]!, { t: 'guess', g: 'horse' });
    s = must(s, others(s)[1]!, { t: 'guess', g: 'zebr' });
    s = must(s, others(s)[2]!, { t: 'guess', g: 'zebra' });
    for (let seat = 0; seat < 5; seat++) {
      const v = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) }));
      expect(parseView(v)).toEqual(v);
    }
    const p = init(players(3), settings, 1, T0);
    const pv = JSON.parse(JSON.stringify({ pub: publicView(p), priv: privateView(p, p.drawer) }));
    expect(parseView(pv)).toEqual(pv);
    const r = JSON.parse(JSON.stringify({ pub: publicView(tick(s, T0 + DRAW_MS)!), priv: null }));
    expect(parseView(r)).toEqual(r);
    const good = JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, s.drawer) }));
    const bad = (f: (v: any) => void) => {
      const v = structuredClone(good);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.n = 1));
    bad((v) => (v.pub.strokes = ['!!!']));
    bad((v) => (v.pub.strokes = ['AAAA'])); // decodes to junk
    bad((v) => (v.pub.strokes = 5));
    bad((v) => (v.pub.feed = [{ s: 99, g: 'x' }]));
    bad((v) => (v.pub.feed = [{ s: 0, g: 'x', ok: true }]));
    bad((v) => (v.pub.feed = Array(FEED_MAX + 1).fill({ s: 0, g: 'x' })));
    bad((v) => (v.pub.guessed = [0]));
    bad((v) => (v.pub.scores[0] = -1));
    bad((v) => (v.pub.mask = 'x'.repeat(100)));
    bad((v) => (v.pub.timer = { n: 1, limitMs: -5 }));
    bad((v) => (v.pub.result = { word: 'x' }));
    bad((v) => (v.priv = { word: 5 }));
    bad((v) => (v.priv = { choices: [] }));
    bad((v) => (v.priv = { close: { g: 'x' } }));
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans and rejects junk', () => {
    expect(parseAction({ t: 'guess', g: '  big​  cat\n ' })).toEqual({ t: 'guess', g: 'big cat' });
    expect(parseAction({ t: 'pick', i: 2 })).toEqual({ t: 'pick', i: 2 });
    const d = encodeStrokes([{ c: 1, s: 1, p: [1, 2, 30, 40] }]);
    expect(parseAction({ t: 'stroke', i: 0, d })).toEqual({ t: 'stroke', i: 0, d });
    const two = encodeStrokes([
      { c: 1, s: 1, p: [1, 2] },
      { c: 1, s: 1, p: [3, 4] },
    ]);
    for (const x of [null, 'guess', {}, { t: 'nope' }, { t: 'guess', g: '   ' }, { t: 'guess', g: 5 }, { t: 'pick', i: 3 }, { t: 'pick', i: -1 }, { t: 'stroke', i: 0, d: two }, { t: 'stroke', i: 0, d: '' }, { t: 'stroke', i: 0, d: 'A'.repeat(5000) }, { t: 'stroke', i: -1, d }, { t: 'undo', k: -1 }, { t: 'undo' }]) {
      expect(parseAction(x)).toBeNull();
    }
    expect(jsonSize({ t: 'stroke', i: 0, d: encodeStrokes([scribble(makeRng(1), 400)]) })).toBeLessThan(4096);
  });

  it('budgets at 50 players: full canvas + full feed of long guesses <= 24 KB, private views <= 300 bytes', () => {
    const rng = makeRng(9);
    let s = drawing(50, 'hot air balloon', 4);
    let now = T0;
    for (;;) {
      const t = apply(s, s.drawer, strokeAction(s, rng, 60), now);
      if (!t) break;
      s = t;
    }
    const g = others(s);
    for (let k = 0; k < 40; k++) s = must(s, g[k]!, { t: 'guess', g: `${'w'.repeat(36)}${k}` }, (now += 1));
    for (let k = 40; k < 45; k++) s = must(s, g[k]!, { t: 'guess', g: 'hot air balloons' }, (now += 1));
    s = must(s, g[45]!, { t: 'guess', g: 'hot air baloon' }, (now += 1));
    const pub = publicView(s);
    expect(pub.full).toBe(true);
    expect(jsonSize(pub)).toBeLessThanOrEqual(24 * 1024);
    for (let seat = 0; seat < 50; seat++) expect(jsonSize(privateView(s, seat))).toBeLessThanOrEqual(300);
    const r = tick(s, now + DRAW_MS)!;
    expect(jsonSize(publicView(r))).toBeLessThanOrEqual(24 * 1024);
    const p = init(players(50), settings, 1, T0);
    expect(jsonSize(privateView(p, p.drawer))).toBeLessThanOrEqual(300);
  });

  it('game definition flags and settings', () => {
    expect(game.id).toBe('sketch-rush');
    expect(game.minPlayers).toBe(2);
    expect(game.maxPlayers).toBe(16);
    expect(game.bigRoomMax).toBe(50);
    expect(game.passAndPlay).toBe(false);
    expect(game.engine.bot).toBeUndefined();
    expect(game.settings.parse({ rounds: 9, seconds: 'x', level: 'nope', words: 1, adult: 'yes' })).toEqual(game.settings.defaults);
    expect(game.settings.parse({ rounds: 3, seconds: 60, level: 'hard', words: 'fun', adult: true })).toEqual({ rounds: 3, seconds: 60, level: 'hard', words: 'fun', adult: true });
    expect(game.settings.defaults.adult).toBe(false);
  });
});

describe('sketch rush full matches (MatchRunner, manual mode)', () => {
  for (const n of [2, 6, 16, 50]) {
    it(`${n} players`, () => {
      let clock = T0;
      const rng = makeRng(n);
      const r = new MatchRunner(game, players(n), { ...settings, rounds: n > 16 ? 1 : 2 }, { manual: true, now: () => clock, seed: n * 13, mode: n > 16 ? 'big' : 'online' });
      const st = () => r.state as SRState;
      let guard = 0;
      let turns = 0;
      while (!r.over && guard++ < 3000) {
        const s = st();
        for (const seat of [0, s.drawer, n - 1]) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        expect(jsonSize(r.pub())).toBeLessThanOrEqual(24 * 1024);
        switch (s.phase) {
          case 'pick':
            turns++;
            expect(r.submit(s.drawer, { t: 'pick', i: turns % 3 })).toBe(true);
            break;
          case 'draw': {
            // Draw a few strokes, undo one, then guesses: vary who gets it by turn.
            for (let k = 0; k < 5; k++) expect(r.submit(s.drawer, strokeAction(st(), rng))).toBe(true);
            expect(r.submit(s.drawer, { t: 'undo', k: 4 })).toBe(true);
            clock += 1000;
            const g = others(s);
            for (const seat of g) r.submit(seat, { t: 'guess', g: 'definitely wrong' });
            clock += 1000;
            const solvers = turns % 3 === 0 ? g : g.slice(0, Math.ceil(g.length / 2));
            for (const seat of solvers) expect(r.submit(seat, { t: 'guess', g: s.word })).toBe(true);
            if (st().phase === 'draw') {
              clock += DRAW_MS;
              r.tick();
            }
            expect(st().phase).toBe('reveal');
            break;
          }
          case 'reveal':
            expect(r.submit(n - 1, { t: 'next' })).toBe(true);
            break;
        }
      }
      expect(r.over).toBe(true);
      expect(turns).toBe(n > 16 ? 16 : n * 2);
      const out = r.summary().outcome!;
      expect(out.winners.length).toBeGreaterThan(0);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
