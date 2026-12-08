import { describe, expect, it } from 'vitest';
import game from '../src/games/doodle-telephone';
import {
  apply,
  bookPlan,
  cleanDrawing,
  DRAW_CAP,
  GRACE_MS,
  init,
  leave,
  parseAction,
  parseView,
  privateView,
  publicView,
  SETUP_MS,
  sourceFor,
  summary,
  tick,
  type DTAction,
  type DTPub,
  type DTSettings,
  type DTState,
} from '../src/games/doodle-telephone/engine';
import { decodeStrokes, encodeStrokes, type Stroke } from '../src/party/draw';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { makeRng } from '../src/games/rng';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings = (o: Partial<DTSettings> = {}): DTSettings => ({ ...game.settings.defaults, ...o });
const T0 = 1_000_000;

function must(s: DTState, seat: number, a: DTAction, now = T0): DTState {
  const t = apply(s, seat, a, now);
  expect(t, `${JSON.stringify(a).slice(0, 80)} by ${seat} in ${s.phase}`).not.toBeNull();
  return t!;
}

/** A small sketch (a line from x,y). */
const doodle = (x: number, y = 100): string => encodeStrokes([{ c: 0, s: 1, p: [x, y, x + 200, y + 150, x + 300, y + 20] }]);

/** A messy sketch whose encoding is just under `chars` characters (budget tests). */
function bigSketch(chars: number, seed = 1): string {
  const r = makeRng(seed);
  const strokes: Stroke[] = [];
  let enc = '';
  for (;;) {
    const p: number[] = [];
    let x = 100 + r.int(800),
      y = 100 + r.int(500);
    for (let i = 0; i < 40; i++) {
      x = Math.max(0, Math.min(1023, x + r.int(140) - 70));
      y = Math.max(0, Math.min(767, y + r.int(140) - 70));
      p.push(x, y);
    }
    const st: Stroke = { c: r.int(10), s: r.int(3), p };
    const next = encodeStrokes([...strokes, st]);
    if (next.length > chars) return enc;
    strokes.push(st);
    enc = next;
  }
}

/** Everyone picks their first word. */
function started(n: number, o: Partial<DTSettings> = {}, seed = 1): DTState {
  let s = init(players(n), settings(o), seed, T0);
  for (let i = 0; i < n; i++) s = must(s, i, { t: 'pick', i: 0 });
  expect(s.phase).toBe('play');
  return s;
}

/** Everyone due submits (drawings / guesses) for the current step. */
function playStep(s: DTState, now = T0, draw = (seat: number) => doodle(seat * 10), guess = (seat: number) => `guess ${seat}`): DTState {
  const step = s.step;
  let t = s;
  for (let b = 0; b < s.n; b++) {
    const h = s.holder[b]!;
    if (h < 0 || s.gone[h]) continue;
    const q = privateView(t, h);
    if (t.phase !== 'play' || t.step !== step || !q || q.ph !== 'play') continue;
    t = must(t, h, q.kind === 'd' ? { t: 'draw', step, d: draw(h) } : { t: 'guess', step, text: guess(h) }, now);
  }
  return t;
}

describe('doodle telephone rules', () => {
  it('book plan: always an even number of pages; the owner draws first only on a full even circle', () => {
    expect(bookPlan(4, 'full')).toEqual({ len: 4, k0: 0 });
    expect(bookPlan(5, 'full')).toEqual({ len: 4, k0: 1 });
    expect(bookPlan(12, 'full')).toEqual({ len: 12, k0: 0 });
    expect(bookPlan(11, 'full')).toEqual({ len: 10, k0: 1 });
    expect(bookPlan(12, 6)).toEqual({ len: 6, k0: 1 });
    expect(bookPlan(5, 6)).toEqual({ len: 4, k0: 1 });
    expect(bookPlan(4, 4)).toEqual({ len: 4, k0: 0 });
  });

  it('setup: two distinct dealt words per player, pick one; writing only when allowed; timeout auto-picks', () => {
    const s = init(players(6), settings(), 7, T0);
    const all = s.deal.flat();
    expect(new Set(all).size).toBe(12);
    expect(apply(s, 0, { t: 'write', text: 'my own thing' }, T0)).toBeNull();
    let t = must(s, 0, { t: 'pick', i: 1 });
    expect(t.books[0]).toEqual([{ k: 'p', by: 0, v: s.deal[0]![1] }]);
    expect(apply(t, 0, { t: 'pick', i: 0 }, T0)).toBeNull(); // already chosen
    expect(tick(t, T0 + SETUP_MS - 1)).toBeNull();
    t = tick(t, T0 + SETUP_MS)!;
    expect(t.phase).toBe('play');
    expect(t.books[3]![0]!.v).toBe(s.deal[3]![0]);
    // Write mode.
    const w = must(init(players(4), settings({ prompts: 'write' }), 1, T0), 2, parseAction({ t: 'write', text: '  a  dancing  cactus ' })!);
    expect(w.books[2]![0]!.v).toBe('a dancing cactus');
  });

  it('books rotate: draw / guess alternate, everyone handles each book at most once, books end on a guess', () => {
    for (const n of [4, 5, 8]) {
      let s = started(n);
      const { len, k0 } = bookPlan(n, 'full');
      for (let k = 0; k < len; k++) {
        expect(s.phase).toBe('play');
        expect(s.step).toBe(k);
        for (let b = 0; b < n; b++) expect(s.holder[b]).toBe((b + k0 + k) % n);
        expect(publicView(s).kind).toBe(k % 2 === 0 ? 'd' : 'g');
        s = playStep(s, T0 + k);
      }
      expect(s.phase).toBe('reveal');
      for (const book of s.books) {
        expect(book.length).toBe(len + 1);
        expect(book.map((e) => e.k).join('')).toBe('p' + 'dg'.repeat(len / 2));
        const handlers = book.slice(1).map((e) => e.by);
        expect(new Set(handlers).size).toBe(handlers.length);
        if (n % 2) expect(handlers).not.toContain(book[0]!.by);
      }
    }
  });

  it('you see only the page right before yours', () => {
    let s = started(4);
    const q0 = privateView(s, 0)!;
    expect(q0).toEqual({ ph: 'play', step: 0, kind: 'd', src: s.books[0]![0]!.v }); // even table: draw your own word first
    s = playStep(s);
    const holder = s.holder[0]!;
    expect(privateView(s, holder)).toEqual({ ph: 'play', step: 1, kind: 'g', src: s.books[0]![1]!.v });
  });

  it('illegal: wrong step, wrong kind, double submit, gone player, next/star outside the reveal', () => {
    const s = started(4);
    expect(apply(s, 0, { t: 'draw', step: 1, d: doodle(1) }, T0)).toBeNull();
    expect(apply(s, 0, { t: 'guess', step: 0, text: 'x' }, T0)).toBeNull();
    const t = must(s, 0, { t: 'draw', step: 0, d: doodle(1) });
    expect(apply(t, 0, { t: 'draw', step: 0, d: doodle(2) }, T0)).toBeNull();
    expect(apply(t, 0, { t: 'next', book: 0, idx: 0 }, T0)).toBeNull();
    expect(apply(t, 0, { t: 'star', book: 0, entry: 1 }, T0)).toBeNull();
    expect(apply(t, 0, { t: 'pick', i: 0 }, T0)).toBeNull();
    const g = leave(t, 1, T0)!;
    expect(apply(g, 1, { t: 'draw', step: 0, d: doodle(2) }, T0)).toBeNull();
    expect(apply(s, 9, { t: 'draw', step: 0, d: doodle(2) }, T0)).toBeNull();
  });

  it('timeout: drawings go as they are, missing guesses become "(no guess)" and the next drawer gets the last real text', () => {
    let s = started(4, {}, 3);
    s = must(s, 0, { t: 'draw', step: 0, d: doodle(5) });
    const limit = 90_000;
    expect(publicView(s).timer!.limitMs).toBe(limit);
    expect(tick(s, T0 + limit)).toBeNull(); // grace for phones to auto-submit
    s = tick(s, T0 + limit + GRACE_MS)!;
    expect(s.step).toBe(1);
    expect(s.books[0]![1]!.v).toBe(doodle(5));
    expect(s.books[1]![1]).toEqual({ k: 'd', by: 1, v: '' });
    // Guess step: nobody answers.
    const end = s.clock.endsAt!;
    s = tick(s, end)!;
    expect(s.step).toBe(2);
    expect(s.books[0]![2]).toMatchObject({ k: 'g', v: '' });
    // Drawer of book 0 falls back to the prompt.
    expect(privateView(s, s.holder[0]!)).toMatchObject({ kind: 'd', src: s.books[0]![0]!.v });
    expect(sourceFor([{ k: 'p', by: 0, v: 'cat' }, { k: 'd', by: 1, v: '' }])).toBe('');
  });

  it('leave(): skipped in setup and in the rotation; the books keep alternating; too few players -> reveal', () => {
    let s = init(players(5), settings(), 2, T0);
    for (let i = 0; i < 4; i++) s = must(s, i, { t: 'pick', i: 0 });
    expect(s.phase).toBe('setup');
    s = leave(s, 4, T0)!;
    expect(s.phase).toBe('play'); // the gone player's book got their first dealt word
    expect(s.books[4]![0]!.v).toBe(s.deal[4]![0]);
    // Everybody but the one holding book 0 submits; then that player leaves -> the step ends.
    const h0 = s.holder[0]!;
    let t = playStep(s, T0, (seat) => (seat === h0 ? '' : doodle(seat)));
    expect(t.step).toBe(1);
    // Play on: gone seats are skipped, books just get fewer pages, kinds alternate per book.
    while (t.phase === 'play') {
      expect(t.holder.every((h) => h < 0 || !t.gone[h])).toBe(true);
      t = playStep(t);
    }
    for (const book of t.books) {
      book.slice(1).forEach((e, j) => expect(e.k).toBe(j % 2 === 0 ? 'd' : 'g'));
      expect(book.some((e, j) => j > 0 && e.by === 4)).toBe(false);
    }
    // A pending player leaving releases the step.
    let u = started(4);
    for (let i = 0; i < 3; i++) u = must(u, i, { t: 'draw', step: 0, d: doodle(i) });
    u = leave(u, 3, T0)!;
    expect(u.step).toBe(1);
    expect(u.books[3]!.length).toBe(1); // seat 3 was drawing their own book (even table): skipped
    // Only one player left -> straight to the reveal.
    u = leave(leave(u, 0, T0)!, 1, T0)!;
    expect(u.phase).toBe('reveal');
  });

  it('reveal: page by page, stale Next ignored, stars for others only once the book is complete', () => {
    let s = started(4);
    while (s.phase === 'play') s = playStep(s);
    expect(s.phase).toBe('reveal');
    let p = publicView(s);
    expect(p.reveal).toMatchObject({ book: 0, idx: 0, len: 5 });
    expect(summary(p).toAct).toEqual([0, 1, 2, 3]);
    expect(apply(s, 1, { t: 'star', book: 0, entry: 1 }, T0)).toBeNull(); // not complete yet
    s = must(s, 1, { t: 'next', book: 0, idx: 0 });
    expect(apply(s, 2, { t: 'next', book: 0, idx: 0 }, T0)).toBeNull(); // double tap
    for (let i = 1; i < 4; i++) s = must(s, 0, { t: 'next', book: 0, idx: i });
    p = publicView(s);
    expect(p.reveal!.idx).toBe(4);
    expect(p.reveal!.stars).not.toBeNull();
    // Old drawings drop out of the public view (UIs cache them), the newest two stay.
    expect(p.reveal!.entries.map((e) => e.v === null)).toEqual([false, true, false, false, false]);
    const book = s.books[0]!;
    const drawer = book[1]!.by;
    const guesser = book[2]!.by;
    expect(apply(s, drawer, { t: 'star', book: 0, entry: 1 }, T0)).toBeNull(); // own
    expect(apply(s, drawer, { t: 'star', book: 0, entry: 0 }, T0)).toBeNull(); // the prompt
    expect(apply(s, drawer, { t: 'star', book: 1, entry: 1 }, T0)).toBeNull(); // other book
    const other = [0, 1, 2, 3].find((x) => x !== drawer && x !== guesser)!;
    s = must(s, other, { t: 'star', book: 0, entry: 1 });
    s = must(s, other, { t: 'star', book: 0, entry: 2 });
    s = must(s, drawer, { t: 'star', book: 0, entry: 2 });
    expect(publicView(s).scores[drawer]).toBe(1);
    expect(publicView(s).scores[guesser]).toBe(2);
    s = must(s, drawer, { t: 'star', book: 0, entry: 2 }); // toggle off
    expect(publicView(s).scores[guesser]).toBe(1);
    // Finish all books.
    while (s.phase === 'reveal') s = must(s, 0, { t: 'next', book: s.rb, idx: s.ri });
    expect(s.phase).toBe('over');
    const end = publicView(s);
    const out = summary(end).outcome!;
    expect(out.winners).toEqual([drawer, guesser].sort((a, b) => a - b));
    expect(end.awards!.length).toBe(4);
    expect(end.awards![0]).toMatchObject({ owner: 0, prompt: book[0]!.v, last: book[4]!.v, doodle: { by: drawer, stars: 1 }, guess: { by: guesser, stars: 1 } });
    expect(end.best).toMatchObject({ book: 0, by: drawer, stars: 1 });
    for (let i = 0; i < 4; i++) expect(privateView(s, i)).toBeNull();
  });

  it('no stars: nobody wins, the match still ends', () => {
    let s = started(4);
    while (s.phase === 'play') s = playStep(s);
    while (s.phase === 'reveal') s = must(s, 2, { t: 'next', book: s.rb, idx: s.ri });
    expect(summary(publicView(s)).outcome).toMatchObject({ winners: [] });
  });
});

describe('doodle telephone views', () => {
  it('redaction: the public view never carries prompts, guesses or drawings during play; a seat sees only its own page', () => {
    let s = init(players(6), settings(), 11, T0);
    const words = s.deal.flat();
    const pubJson = () => JSON.stringify(publicView(s));
    for (const w of words) expect(pubJson()).not.toContain(w);
    for (let i = 0; i < 6; i++) {
      const json = JSON.stringify({ pub: publicView(s), priv: privateView(s, i) });
      for (const w of words) if (!s.deal[i]!.includes(w)) expect(json).not.toContain(w);
    }
    for (let i = 0; i < 6; i++) s = must(s, i, { t: 'pick', i: 1 });
    for (let k = 0; s.phase === 'play'; k++) {
      const pj = pubJson();
      for (const b of s.books) for (const e of b) if (e.v) expect(pj).not.toContain(e.v);
      for (let seat = 0; seat < 6; seat++) {
        const json = JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) });
        const mine = s.holder.indexOf(seat);
        for (let b = 0; b < 6; b++) {
          if (b === mine) continue;
          // Other books' pages never reach this seat (unless the same text happens to be there).
          for (const e of s.books[b]!) if (e.v && e.v.length > 8 && !s.books[mine]!.some((x) => x.v === e.v)) expect(json).not.toContain(e.v);
        }
      }
      s = playStep(s, T0, (seat) => doodle(seat * 31 + k * 7), (seat) => `zebra number ${seat}-${k}`);
    }
  });

  it('parseView accepts real views in every phase and rejects malformed ones', () => {
    let s = init(players(5), settings({ prompts: 'write' }), 4, T0);
    const views: unknown[] = [];
    const snap = () => {
      for (let seat = 0; seat < 5; seat++) views.push(JSON.parse(JSON.stringify({ pub: publicView(s), priv: privateView(s, seat) })));
    };
    snap();
    for (let i = 0; i < 5; i++) s = must(s, i, { t: 'write', text: `prompt ${i}` });
    while (s.phase === 'play') {
      snap();
      s = playStep(s);
    }
    while (s.phase === 'reveal') {
      snap();
      if (s.ri === s.books[s.rb]!.length - 1) s = must(s, s.books[s.rb]![1]!.by === 0 ? 1 : 0, { t: 'star', book: s.rb, entry: 1 });
      s = must(s, 0, { t: 'next', book: s.rb, idx: s.ri });
    }
    snap();
    for (const v of views) expect(parseView(v)).toEqual(v);

    const good = JSON.parse(JSON.stringify({ pub: publicView(started(5)), priv: privateView(started(5), 0) }));
    expect(parseView({ pub: good.pub, priv: null })).not.toBeNull();
    const bad = (f: (v: any) => void, base = good) => {
      const v = structuredClone(base);
      f(v);
      expect(parseView(v)).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.n = 3));
    bad((v) => (v.pub.n = 13));
    bad((v) => (v.pub.busy = [true]));
    bad((v) => (v.pub.scores[0] = -1));
    bad((v) => (v.pub.timer = { n: 1, limitMs: -5 }));
    bad((v) => (v.pub.kind = 'x'));
    bad((v) => (v.priv = { ph: 'play', step: 0, kind: 'g', src: '!!not a sketch' }));
    bad((v) => (v.priv = { ph: 'play', step: 0, kind: 'd', src: 'x'.repeat(500) }));
    bad((v) => (v.priv = { ph: 'setup', opts: ['a'], mine: null }));
    bad((v) => (v.priv = { ph: 'nope' }));
    const rev = views.find((v: any) => v.pub.reveal && v.pub.reveal.stars) as any;
    bad((v) => (v.pub.reveal.idx = 99), rev);
    bad((v) => (v.pub.reveal.entries[0].k = 'd'), rev);
    bad((v) => (v.pub.reveal.entries[1].v = 5), rev);
    bad((v) => (v.pub.reveal.stars[0] = [9, 9]), rev);
    const over = views[views.length - 1] as any;
    expect(over.pub.awards).not.toBeNull();
    bad((v) => (v.pub.awards[0].owner = 77), over);
    bad((v) => (v.pub.best = { book: 0, by: 0, v: '%%%', stars: 1 }), over);
    expect(parseView(null)).toBeNull();
    expect(parseView({ pub: 'x', priv: null })).toBeNull();
  });

  it('parseAction cleans text, validates drawings (shrinks big ones) and rejects junk', () => {
    expect(parseAction({ t: 'pick', i: 1 })).toEqual({ t: 'pick', i: 1 });
    expect(parseAction({ t: 'write', text: ' hi​ there ' })).toEqual({ t: 'write', text: 'hi there' });
    expect(parseAction({ t: 'guess', step: 2, text: '' })).toEqual({ t: 'guess', step: 2, text: '' });
    expect(parseAction({ t: 'guess', step: 2, text: 'x'.repeat(100) })).toEqual({ t: 'guess', step: 2, text: 'x'.repeat(40) });
    expect(parseAction({ t: 'draw', step: 0, d: '' })).toEqual({ t: 'draw', step: 0, d: '' });
    expect(parseAction({ t: 'draw', step: 0, d: doodle(3) })).toEqual({ t: 'draw', step: 0, d: doodle(3) });
    for (const x of [null, 5, 'pick', {}, { t: 'nope' }, { t: 'pick', i: 2 }, { t: 'write', text: '   ' }, { t: 'draw', step: 0, d: '***' }, { t: 'draw', step: -1, d: '' }, { t: 'draw', step: 0, d: 'A'.repeat(30_000) }, { t: 'guess', step: 0, text: 5 }, { t: 'next', book: 0 }, { t: 'star', book: 0, entry: 0 }]) {
      expect(parseAction(x)).toBeNull();
    }
    // A sketch over the cap is simplified until it fits.
    const big = bigSketch(9_000);
    expect(big.length).toBeGreaterThan(DRAW_CAP);
    const cleaned = cleanDrawing(big)!;
    expect(cleaned.length).toBeLessThanOrEqual(DRAW_CAP);
    expect(decodeStrokes(cleaned)!.length).toBeGreaterThan(0);
    expect(parseAction({ t: 'draw', step: 0, d: big })).toEqual({ t: 'draw', step: 0, d: cleaned });
    const fits = bigSketch(DRAW_CAP - 50);
    expect(cleanDrawing(fits)).toBe(fits);
  });

  it('size budgets at 12 players with maximal drawings: priv <= 8 KB, public <= 24 KB, actions ~6 KB', () => {
    let s = started(12, {}, 9);
    const sketches = Array.from({ length: 12 }, (_, i) => bigSketch(DRAW_CAP - 20, i + 1));
    expect(jsonSize({ t: 'draw', step: 0, d: sketches[0] })).toBeLessThanOrEqual(DRAW_CAP + 40);
    let maxPub = 0,
      maxPriv = 0;
    while (s.phase === 'play') {
      s = playStep(s, T0, (seat) => sketches[seat]!, (seat) => `a very long guess from ${seat}`.padEnd(40, '!'));
      maxPub = Math.max(maxPub, jsonSize(publicView(s)));
      for (let i = 0; i < 12; i++) maxPriv = Math.max(maxPriv, jsonSize(privateView(s, i)));
    }
    while (s.phase === 'reveal') {
      if (s.ri === s.books[s.rb]!.length - 1) {
        for (let i = 0; i < 12; i++) s = apply(s, i, { t: 'star', book: s.rb, entry: 1 }, T0) ?? s;
      }
      maxPub = Math.max(maxPub, jsonSize(publicView(s)));
      s = must(s, 0, { t: 'next', book: s.rb, idx: s.ri });
    }
    maxPub = Math.max(maxPub, jsonSize(publicView(s)));
    expect(maxPriv).toBeGreaterThan(5_000);
    expect(maxPriv).toBeLessThanOrEqual(8 * 1024);
    expect(maxPub).toBeGreaterThan(DRAW_CAP - 100); // one full drawing in the reveal window
    expect(maxPub).toBeLessThanOrEqual(24 * 1024);
  });

  it('settings parse clamps, flags', () => {
    expect(game.settings.parse({ prompts: 'x', drawSec: 5, guessSec: 'a', length: 99, words: 1, adult: 'yes' })).toEqual(game.settings.defaults);
    expect(game.settings.parse({ length: 6, adult: true }).length).toBe(6);
    expect(game.minPlayers).toBe(4);
    expect(game.maxPlayers).toBe(12);
    expect(game.bigRoomMax).toBeUndefined();
    expect(game.passAndPlay).toBe(false);
    expect(game.engine.bot).toBeUndefined();
    // Adult words only when enabled.
    const fam = init(players(12), settings(), 5, T0).deal.flat();
    expect(fam.length).toBe(24);
  });
});

describe('doodle telephone full matches (MatchRunner, manual mode)', () => {
  for (const [n, o] of [
    [4, {}],
    [7, { prompts: 'write', length: 6 }],
    [12, { length: 'full' }],
  ] as [number, Partial<DTSettings>][]) {
    it(`${n} players`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), settings(o), { manual: true, now: () => clock, seed: n * 13 });
      const st = () => r.state as DTState;
      let guard = 0;
      let leftOne = false;
      while (!r.over && guard++ < 2000) {
        const s = st();
        const pub = r.view(null).pub as DTPub;
        const sum = game.engine.summary(pub);
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        switch (s.phase) {
          case 'setup':
            for (const seat of sum.toAct) expect(r.submit(seat, seat % 2 && s.settings.prompts === 'write' ? { t: 'write', text: `thing ${seat}` } : { t: 'pick', i: seat % 2 })).toBe(true);
            break;
          case 'play': {
            // One step runs out the clock; at the big table someone leaves mid-match.
            if (n === 12 && s.step === 3 && !leftOne) {
              leftOne = true;
              r.leave(5);
              break;
            }
            if (s.step === 1) {
              clock += 200_000;
              r.tick();
              break;
            }
            for (const seat of sum.toAct) {
              const q = r.priv(seat) as { kind: 'd' | 'g'; step: number } | null;
              if (q) r.submit(seat, q.kind === 'd' ? { t: 'draw', step: q.step, d: doodle(seat * 20) } : { t: 'guess', step: q.step, text: `guess ${seat}` });
            }
            break;
          }
          case 'reveal': {
            const rv = pub.reveal!;
            if (rv.stars) for (const seat of sum.toAct) r.submit(seat, { t: 'star', book: rv.book, entry: rv.len - 1 });
            expect(r.submit(sum.toAct[0]!, { t: 'next', book: rv.book, idx: rv.idx })).toBe(true);
            break;
          }
          case 'over':
            break;
        }
      }
      expect(r.over).toBe(true);
      const out = r.summary().outcome!;
      expect(out.winners.length).toBeGreaterThan(0);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
