import { describe, expect, it } from 'vitest';
import game from '../src/games/doodle-telephone';
import {
  apply, BACK_MIN_MS, bookPlan, cleanDrawing, CLOSE_MS, DRAW_CAP, drawingOf, GRACE_MS, HOLD_MS, init, LAST_CALL_MS, lastPage, leave, PAGE_MS, parseAction,
  parseView, privateView, publicView, SETUP_MS, summary, tick, type DTAction, type DTPub, type DTSettings, type DTState,
} from '../src/games/doodle-telephone/engine';
import { simplify } from '../src/games/_ink/wire';
import { decodeStrokes, encodeStrokes, type Stroke } from '../src/party/draw';
import type { PlayerInfo } from '../src/games/types';
import { jsonSize } from '../src/games/util';
import { makeRng } from '../src/games/rng';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));
const settings = (o: Partial<DTSettings> = {}): DTSettings => ({ ...game.settings.defaults, ...o });
const T0 = 1_000_000;
const SIZES = [4, 5, 6, 7, 8, 9, 10, 11, 12];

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

function started(n: number, o: Partial<DTSettings> = {}, seed = 1): DTState {
  let s = init(players(n), settings(o), seed, T0);
  for (let i = 0; i < n; i++) s = must(s, i, { t: 'pick', i: 0 });
  expect(s.phase).toBe('play');
  return s;
}
/** Everyone due (but `skip`) sends a page for the current step. */
function playStep(s: DTState, o: { skip?: number[]; now?: number; draw?: (seat: number) => string; say?: (seat: number) => string } = {}): DTState {
  const step = s.step;
  let t = s;
  for (let h = 0; h < s.n; h++) {
    const q = privateView(t, h);
    if (o.skip?.includes(h) || t.phase !== 'play' || t.step !== step || q?.ph !== 'play' || q.sent) continue;
    t = must(t, h, q.kind === 'd' ? { t: 'draw', step, d: (o.draw ?? ((x) => doodle(x * 10)))(h) } : { t: 'guess', step, text: (o.say ?? ((x) => `words ${x}`))(h) }, o.now);
  }
  return t;
}
const timeout = (s: DTState): DTState => tick(s, s.clock.endsAt!)!;
function played(n: number, o: Partial<DTSettings> = {}, seed = 1): DTState {
  let s = started(n, o, seed);
  while (s.phase === 'play') s = playStep(s);
  return s;
}
const openNow = (s: DTState) => s.books[s.order[s.at]!]!;
/** Turn pages until the open book is closed. */
function toClose(s: DTState): DTState {
  while (s.ri < openNow(s).length) s = must(s, 0, { t: 'next', book: s.order[s.at]!, idx: s.ri });
  return s;
}
function toOver(s: DTState): DTState {
  while (s.phase === 'reveal') s = timeout(s);
  return s;
}

describe('doodle telephone: the chain', () => {
  it('book plan: a sensible even length; nobody gets their own book, but at a table of 4 you begin with your own words', () => {
    expect(SIZES.map((n) => bookPlan(n, 6).len)).toEqual([4, 4, 4, 6, 6, 6, 6, 6, 6]);
    expect(SIZES.map((n) => bookPlan(n, 4).len)).toEqual([4, 4, 4, 4, 4, 4, 4, 4, 4]);
    expect(SIZES.map((n) => bookPlan(n, 'full').len)).toEqual([4, 4, 4, 6, 6, 8, 8, 10, 10]);
    expect(SIZES.map((n) => bookPlan(n, 'full').own)).toEqual(SIZES.map((n) => n === 4));
  });

  it('4 to 12 players: words and drawings alternate, one page each per step, no book twice, every book ends in words', () => {
    for (const n of SIZES) {
      for (const length of [4, 6, 'full'] as const) {
        for (const seed of [1, 2, 3]) {
          let s = started(n, { length }, seed);
          for (let k = 0; k < s.len; k++) {
            expect(s.step).toBe(k);
            expect([...s.holder].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
            for (let i = 0; i < n; i++) expect(privateView(s, i)).toMatchObject({ kind: k % 2 ? 'g' : 'd' });
            s = playStep(s);
          }
          expect(s.phase).toBe('reveal');
          for (const book of s.books) {
            expect(book.map((e) => e.k).join('')).toBe('p' + 'dg'.repeat(s.len / 2));
            const makers = book.slice(1).map((e) => e.by);
            expect(new Set(makers).size).toBe(makers.length);
            expect(makers.indexOf(book[0]!.by)).toBe(n === 4 ? 0 : -1);
          }
        }
      }
    }
  });

  it('the neighbour changes from step to step, so nobody can tell whose page they hold', () => {
    const before = (s: DTState, seat: number, k: number) => (((seat - s.offs[k]! + s.offs[k - 1]!) % s.n) + s.n) % s.n;
    let differs = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = started(8, {}, seed);
      if (new Set([1, 2, 3, 4, 5].map((k) => before(s, 0, k))).size > 1) differs++;
      expect(JSON.stringify(publicView(s))).not.toContain('offs');
      expect(Object.keys(privateView(s, 0)!).sort()).toEqual(['kind', 'mine', 'ph', 'sent', 'src', 'step']);
    }
    expect(differs).toBeGreaterThan(17);
  });
});

describe('doodle telephone: pages', () => {
  it('first phrase: two different words each, writing only when allowed, take back, and a dealt word when time is up', () => {
    let s = init(players(6), settings(), 7, T0);
    expect(new Set(s.deal.flat()).size).toBe(12);
    expect(apply(s, 0, { t: 'write', text: 'mine' }, T0)).toBeNull();
    s = must(s, 0, { t: 'pick', i: 1 });
    expect(apply(s, 0, { t: 'pick', i: 0 }, T0)).toBeNull();
    s = must(must(s, 0, { t: 'back', step: -1 }), 0, { t: 'pick', i: 0 });
    s = must(must(s, 1, { t: 'pick', i: 1 }), 1, { t: 'back', step: -1 });
    expect(tick(s, T0 + SETUP_MS)).toBeNull(); // phones may still send
    s = tick(s, T0 + SETUP_MS + GRACE_MS)!;
    expect(s.books.map((b) => b[0]!.v)).toEqual(s.deal.map((d, i) => d[i === 1 ? 1 : 0]));
    const w = must(init(players(4), settings({ prompts: 'write' }), 1, T0), 2, parseAction({ t: 'write', text: '  a  dancing  cactus ' })!);
    expect(privateView(w, 2)).toMatchObject({ mine: 'a dancing cactus', sent: true });
  });

  it('illegal: wrong step, wrong kind, twice, somebody gone, reveal actions during play', () => {
    const s = started(5);
    expect(apply(s, 0, { t: 'draw', step: 1, d: doodle(1) }, T0)).toBeNull();
    expect(apply(s, 0, { t: 'guess', step: 0, text: 'x' }, T0)).toBeNull();
    const t = must(s, 0, { t: 'draw', step: 0, d: doodle(1) });
    for (const a of [{ t: 'draw', step: 0, d: doodle(2) }, { t: 'pick', i: 0 }, { t: 'next', book: 0, idx: 0 }, { t: 'hold', book: 0, idx: 0 }, { t: 'star', book: 0, entry: 1 }, { t: 'ready', book: 0 }, { t: 'back', step: 1 }, { t: 'back', step: -1 }] as DTAction[]) expect(apply(t, 0, a, T0)).toBeNull();
    expect(apply(leave(t, 1, T0)!, 1, { t: 'draw', step: 0, d: doodle(2) }, T0)).toBeNull();
    expect(apply(s, 9, { t: 'draw', step: 0, d: doodle(2) }, T0)).toBeNull();
    expect(apply(s, 1, { t: 'back', step: 0 }, T0)).toBeNull(); // nothing sent yet
  });

  it('taking a page back: the room waits again, the old page is used if nothing newer comes, not in the last seconds', () => {
    let s = started(5);
    for (const i of [0, 1, 2, 3]) s = must(s, i, { t: 'draw', step: 0, d: doodle(i) });
    s = must(s, 0, { t: 'back', step: 0 });
    expect(publicView(s).done).toEqual([false, true, true, true, false]);
    expect(privateView(s, 0)).toMatchObject({ mine: doodle(0), sent: false });
    s = must(s, 4, { t: 'draw', step: 0, d: doodle(4) });
    expect(s.step).toBe(0);
    const end = s.clock.endsAt! - GRACE_MS;
    expect(apply(s, 1, { t: 'back', step: 0 }, end - BACK_MIN_MS + 1)).toBeNull();
    expect(apply(s, 1, { t: 'back', step: 0 }, end - BACK_MIN_MS)).not.toBeNull();
    const own = s.holder.indexOf(0);
    expect(timeout(s).books[own]![1]).toMatchObject({ by: 0, v: doodle(0) });
    expect(must(s, 0, { t: 'draw', step: 0, d: doodle(77) }).books[own]![1]!.v).toBe(doodle(77));
    expect(leave(s, 0, T0)!.books[own]![1]!.v).toBe(doodle(0)); // left while changing it
  });

  it('a lost page: the next player answers the page before it, and the book still reads on', () => {
    let s = started(7);
    const slow = s.holder[0]!;
    s = playStep(s, { skip: [slow] });
    expect(tick(s, s.clock.endsAt! - 1)).toBeNull();
    s = timeout(s);
    expect(s.books[0]![1]).toEqual({ k: 'd', by: slow, v: '' });
    expect(privateView(s, s.holder[0]!)).toMatchObject({ kind: 'd', src: s.books[0]![0]!.v }); // draws the same words
    expect(publicView(s).timer!.limitMs).toBe(90_000); // somebody draws, so there is time to draw
    s = playStep(s);
    const teller = s.holder[0]!;
    expect(privateView(s, teller)).toMatchObject({ kind: 'g' });
    s = timeout(playStep(s, { skip: [teller] }));
    expect(privateView(s, s.holder[0]!)).toMatchObject({ kind: 'g', src: lastPage(s.books[0]!).v }); // same drawing again
    while (s.phase === 'play') s = playStep(s);
    // Every page answers the newest real page before it.
    for (const book of s.books) book.forEach((e, j) => j > 0 && e.v && expect(e.k).toBe(lastPage(book.slice(0, j)).k === 'd' ? 'g' : 'd'));
    // The reveal skips the lost ones, but names them.
    const seen: number[] = [];
    while (s.order[s.at] === 0 && s.ri < s.books[0]!.length) seen.push(s.ri), (s = timeout(s));
    expect(seen).toEqual([0, 2, 4, 5, 6]);
    expect(publicView(s).reveal!.entries[1]).toEqual({ k: 'd', by: slow, v: '' });
  });

  it('nobody sends anything: no empty books to read, the match still ends', () => {
    let s = started(4);
    while (s.phase === 'play') s = timeout(s);
    expect(s.phase).toBe('over');
    const p = publicView(s);
    expect(parseView(JSON.parse(JSON.stringify({ pub: p, priv: null })))).not.toBeNull();
    expect(summary(p).outcome).toMatchObject({ winners: [], noRanking: true });
  });

  it('leaving: never waited for, passed by in the books, sent pages stay, too few players go to the reveal', () => {
    let s = init(players(5), settings(), 2, T0);
    for (let i = 0; i < 4; i++) s = must(s, i, { t: 'pick', i: 0 });
    s = leave(s, 4, T0)!;
    expect(s.phase).toBe('play');
    expect(s.books[4]![0]!.v).toBe(s.deal[4]![0]);
    s = playStep(s, { skip: [2] });
    expect(s.step).toBe(0);
    s = leave(s, 2, T0)!; // the last one the room waited for
    expect(s.step).toBe(1);
    while (s.phase === 'play') s = playStep(s);
    for (const book of s.books) expect(book.slice(1).some((e) => e.by === 4 || e.by === 2)).toBe(false);
    let u = started(4);
    u = leave(leave(leave(must(u, 0, { t: 'draw', step: 0, d: doodle(1) }), 1, T0)!, 2, T0)!, 3, T0)!;
    expect(u.phase).toBe('reveal');
    expect(u.order).toEqual([0]);
  });
});

describe('doodle telephone: the reveal', () => {
  it('page by page; a page turns by "next" (the room votes) or by itself, and can be held once', () => {
    let s = played(5);
    expect(publicView(s).reveal).toMatchObject({ book: 0, idx: 0, len: 5, held: false, stars: null });
    s = must(s, 1, { t: 'next', book: 0, idx: 0 });
    expect(apply(s, 2, { t: 'next', book: 0, idx: 0 }, T0)).toBeNull(); // stale
    expect(s.clock.limitMs).toBe(PAGE_MS.d);
    s = must(s, 3, { t: 'hold', book: 0, idx: 1 });
    expect(apply(s, 2, { t: 'hold', book: 0, idx: 1 }, T0)).toBeNull();
    expect(tick(s, T0 + HOLD_MS - 1)).toBeNull();
    s = tick(s, T0 + HOLD_MS)!;
    expect(publicView(s).reveal).toMatchObject({ idx: 2, held: false });
  });

  it('a closed book waits for everyone; more than half ready starts a last call; leavers are not waited for', () => {
    const s = toClose(played(5));
    expect(apply(s, 0, { t: 'next', book: 0, idx: s.ri }, T0)).toBeNull(); // no way to cut the others off
    expect(s.clock.limitMs).toBe(CLOSE_MS);
    let t = must(must(s, 0, { t: 'ready', book: 0 }), 1, { t: 'ready', book: 0 });
    expect(publicView(t).reveal).toMatchObject({ last: false, book: 0 });
    expect(apply(t, 0, { t: 'ready', book: 0 }, T0)).toBeNull();
    expect(summary(publicView(t)).toAct).toEqual([2, 3, 4]);
    t = must(t, 2, { t: 'ready', book: 0 });
    expect(publicView(t).reveal!.last).toBe(true);
    expect(tick(t, T0 + LAST_CALL_MS - 1)).toBeNull();
    expect(tick(t, T0 + LAST_CALL_MS)!.at).toBe(1);
    expect(must(must(t, 3, { t: 'ready', book: 0 }), 4, { t: 'ready', book: 0 }).at).toBe(1);
    expect(leave(leave(t, 3, T0)!, 4, T0)!.at).toBe(1);
    expect(tick(s, T0 + CLOSE_MS)!.at).toBe(1); // nobody there at all
  });

  it('one absent player never stalls the room (runner with the majority rule)', () => {
    let clock = T0;
    const r = new MatchRunner(game, players(4), settings(), { manual: true, now: () => clock, seed: 3, majorityNext: true });
    let guard = 0;
    while (!r.over && guard++ < 3000) {
      clock += 1000;
      const p = r.pub() as DTPub;
      for (const i of [0, 1, 2]) {
        const q = r.priv(i) as ReturnType<typeof privateView>;
        if (q && !q.sent) r.submit(i, q.ph === 'setup' ? { t: 'pick', i: 0 } : q.kind === 'd' ? { t: 'draw', step: q.step, d: doodle(i) } : { t: 'guess', step: q.step, text: 'hm' });
        if (p.reveal) r.submit(i, p.reveal.stars ? { t: 'ready', book: p.reveal.book } : { t: 'next', book: p.reveal.book, idx: p.reveal.idx });
      }
      r.tick();
    }
    expect(r.over).toBe(true);
    expect(clock - T0).toBeLessThan(10 * 60_000);
    r.stop();
  });

  it('stars: one drawing and one text per book, not your own, can be moved and taken off; ties share the win', () => {
    let s = toClose(played(5));
    const book = s.books[0]!;
    const [drawer, teller] = [book[1]!.by, book[2]!.by];
    const other = [0, 1, 2, 3, 4].find((x) => x !== drawer && x !== teller)!;
    for (const [seat, a] of [[drawer, { t: 'star', book: 0, entry: 1 }], [drawer, { t: 'star', book: 0, entry: 0 }], [drawer, { t: 'star', book: 1, entry: 1 }], [drawer, { t: 'star', book: 0, entry: 9 }]] as [number, DTAction][]) expect(apply(s, seat, a, T0)).toBeNull();
    s = must(must(s, other, { t: 'star', book: 0, entry: 1 }), other, { t: 'star', book: 0, entry: 2 });
    s = must(s, drawer, { t: 'star', book: 0, entry: 2 });
    expect(publicView(s).scores[teller]).toBe(2);
    s = must(s, drawer, { t: 'star', book: 0, entry: 2 });
    expect(publicView(s).scores[teller]).toBe(1);
    const end = publicView(toOver(s));
    const out = summary(end).outcome!;
    expect(out.winners).toEqual([drawer, teller].sort((a, b) => a - b));
    expect(out.text).toBe('1 gold star each');
    expect(end.best).toEqual([{ book: 0, entry: 1, stars: 1 }]);
    expect(end.books).toHaveLength(5);
    expect(end.books![0]!.e.map((e) => e.n)).toEqual([0, 1, 1, 0, 0]);
  });

  it('no stars: no winner and no ranking', () => {
    expect(summary(publicView(toOver(played(4)))).outcome).toMatchObject({ winners: [], noRanking: true });
  });
});

describe('doodle telephone: views', () => {
  /** Nothing of any book in the public view; a seat sees only the page it must answer and its own. */
  function checkSecrets(s: DTState): void {
    if (s.phase === 'reveal' || s.phase === 'over') return; // pages turned there are meant to be seen
    const pub = JSON.stringify(publicView(s));
    const all = new Set([...s.deal.flat(), ...s.books.flat().map((e) => e.v), ...s.page.map((p) => p ?? '')].filter((v) => v.length > 2));
    for (const v of all) expect(pub.includes(`"${v}"`), v).toBe(false);
    for (let i = 0; i < s.n; i++) {
      const q = privateView(s, i);
      if (s.gone[i]) expect(q).toBeNull();
      const b = s.holder.indexOf(i);
      const may = new Set([s.page[i], ...(s.phase === 'setup' ? s.deal[i]! : b >= 0 ? [lastPage(s.books[b]!).v] : [])]);
      const json = JSON.stringify(q);
      for (const v of all) if (!may.has(v)) expect(json.includes(`"${v}"`), `seat ${i}: ${v}`).toBe(false);
      if (q?.ph === 'play') expect(json).not.toMatch(/"by"|"owner"|"from"/);
    }
  }

  it('secrets hold in every state before the reveal, also when people are slow, take pages back or leave mid-step', () => {
    for (const n of [4, 7, 12]) {
      let s = init(players(n), settings({ length: 'full' }), n, T0);
      checkSecrets(s);
      for (let i = 0; i < n; i++) (s = must(s, i, { t: 'pick', i: 1 })), checkSecrets(s);
      for (let k = 0; s.phase === 'play'; k++) {
        const o = { draw: (x: number) => doodle(x * 31 + k * 7), say: (x: number) => `zebra ${x} at ${k}` };
        const slow = s.holder.find((h) => h > 0)!;
        s = playStep(s, { ...o, skip: [slow, 0] });
        checkSecrets(s);
        const sent = s.sent.findIndex((x, i) => x && !s.gone[i]);
        if (sent >= 0 && s.phase === 'play') checkSecrets(must(s, sent, { t: 'back', step: s.step }));
        if (k === 1) s = leave(s, slow, T0)!;
        checkSecrets(s);
        s = playStep(s, { ...o, skip: [slow] });
        checkSecrets(s);
        if (s.phase === 'play' && s.step === k) (s = timeout(s)), checkSecrets(s);
      }
    }
  });

  it('the reveal never shows a page that was not turned yet', () => {
    let s = played(7);
    while (s.phase === 'reveal') {
      const r = publicView(s).reveal!;
      expect(r.entries).toHaveLength(Math.min(r.len, r.idx + 1));
      const json = JSON.stringify(publicView(s));
      for (const b of s.order.slice(s.at + 1)) expect(json).not.toContain(`"${s.books[b]![0]!.v}"`);
      s = timeout(s);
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
      s = playStep(s, { skip: [3] });
      snap();
      s = s.step === 2 ? timeout(s) : playStep(s);
    }
    while (s.phase === 'reveal') {
      snap();
      if (s.ri === openNow(s).length) for (let i = 0; i < 5; i++) s = apply(s, i, { t: 'star', book: s.order[s.at]!, entry: 1 }, T0) ?? s;
      snap();
      s = timeout(s);
    }
    snap();
    for (const v of views) expect(parseView(v)).toEqual(v);
    const good = JSON.parse(JSON.stringify({ pub: publicView(started(5)), priv: privateView(started(5), 0) }));
    const bad = (f: (v: any) => void, base: any = good) => {
      const v = structuredClone(base);
      f(v);
      expect(parseView(v), f.toString()).toBeNull();
    };
    bad((v) => (v.pub.phase = 'party'));
    bad((v) => (v.pub.n = 3));
    bad((v) => (v.pub.n = 13));
    bad((v) => (v.pub.id = 'x'));
    bad((v) => (v.pub.busy = [true]));
    bad((v) => (v.pub.scores[0] = -1));
    bad((v) => (v.pub.timer = { n: 1, limitMs: -5 }));
    bad((v) => (v.priv.sent = 1));
    bad((v) => (v.priv.mine = '!!'));
    bad((v) => (v.priv.src = 'x'.repeat(500)));
    bad((v) => (v.priv = { ph: 'setup', opts: ['a'], mine: null, sent: false }));
    bad((v) => (v.priv = { ph: 'nope', sent: false }));
    const rev = views.find((v: any) => v.pub.reveal?.stars);
    bad((v) => (v.pub.reveal.idx = 99), rev);
    bad((v) => (v.pub.reveal.entries[0].k = 'd'), rev);
    bad((v) => (v.pub.reveal.entries[1].v = null), rev);
    bad((v) => (v.pub.reveal.stars[0] = [9, 9]), rev);
    bad((v) => (v.pub.reveal.stars = null), rev);
    const over = views[views.length - 1];
    bad((v) => (v.pub.books[0].owner = 77), over);
    bad((v) => (v.pub.books[0].e[1].n = -1), over);
    bad((v) => (v.pub.best = [{ book: 0, entry: 0, stars: 1 }]), over);
    for (const x of [null, { pub: 'x', priv: null }]) expect(parseView(x)).toBeNull();
  });

  it('parseAction cleans text, keeps drawings on the sheet and under the cap, rejects junk', () => {
    expect(parseAction({ t: 'write', text: ' hi​ there ' })).toEqual({ t: 'write', text: 'hi there' });
    expect(parseAction({ t: 'guess', step: 2, text: 'x'.repeat(100) })).toEqual({ t: 'guess', step: 2, text: 'x'.repeat(40) });
    expect(parseAction({ t: 'draw', step: 0, d: doodle(3) })).toEqual({ t: 'draw', step: 0, d: doodle(3) });
    for (const x of [null, 5, 'pick', {}, { t: 'nope' }, { t: 'pick', i: 2 }, { t: 'write', text: '   ' }, { t: 'guess', step: 2, text: '' }, { t: 'draw', step: 0, d: '' }, { t: 'draw', step: 0, d: '***' }, { t: 'draw', step: -1, d: doodle(1) }, { t: 'draw', step: 0, d: 'A'.repeat(30_000) }, { t: 'guess', step: 0, text: 5 }, { t: 'back' }, { t: 'next', book: 0 }, { t: 'hold', book: 0 }, { t: 'ready' }, { t: 'star', book: 0, entry: 0 }]) expect(parseAction(x), JSON.stringify(x)?.slice(0, 50)).toBeNull();
    const big = bigSketch(9_000);
    const cleaned = cleanDrawing(big)!;
    expect(cleaned.length).toBeLessThanOrEqual(DRAW_CAP);
    expect(decodeStrokes(cleaned)!.length).toBeGreaterThan(0);
    const fits = bigSketch(DRAW_CAP - 50);
    expect(cleanDrawing(fits)).toBe(fits);
    expect(decodeStrokes(cleanDrawing(encodeStrokes([{ c: 1, s: 1, p: [5, 1000] }]))!)![0]!.p).toEqual([5, 767]);
  });

  it('ink: a closed loop keeps its shape and a scribble its turning points', () => {
    const loop = Array.from({ length: 41 }, (_, i) => [Math.round(500 + 200 * Math.cos((i / 20) * Math.PI)), Math.round(400 + 200 * Math.sin((i / 20) * Math.PI))]).flat();
    expect(simplify(loop).length / 2).toBeGreaterThan(10);
    expect(simplify([100, 100, 200, 100, 600, 100, 300, 100, 200, 100])).toEqual([100, 100, 600, 100, 200, 100]);
    expect(simplify([0, 0, 50, 1, 100, 0])).toEqual([0, 0, 100, 0]);
  });

  it('budgets with 12 players, the longest books, the longest words and busy drawings: action 4 KB, priv 4 KB, pub 24 KB; every drawing is there', () => {
    let s = started(12, { length: 'full' }, 9);
    const art = Array.from({ length: 12 }, (_, i) => bigSketch(DRAW_CAP - 10, i + 1));
    expect(Math.min(...art.map((d) => d.length))).toBeGreaterThan(3300);
    let pub = 0, priv = 0, act = 0;
    const measure = () => {
      const p = publicView(s);
      pub = Math.max(pub, jsonSize(p));
      for (let i = 0; i < 12; i++) priv = Math.max(priv, jsonSize(privateView(s, i)));
      // Somebody who comes back now has nothing but this view.
      const shown = p.reveal ? [{ e: p.reveal.entries, owner: p.reveal.book }] : (p.books ?? []);
      for (const b of shown) b.e.forEach((e, j) => e.k === 'd' && expect(drawingOf(e).length, `book ${b.owner} page ${j}`).toBeGreaterThan(0));
    };
    while (s.phase === 'play') {
      for (let i = 0; i < 11; i++) {
        const q = privateView(s, i)!;
        if (q.ph !== 'play') continue;
        const a: DTAction = q.kind === 'd' ? { t: 'draw', step: s.step, d: art[i]! } : { t: 'guess', step: s.step, text: '\u{1F600}'.repeat(40) };
        act = Math.max(act, jsonSize(a));
        s = must(s, i, a);
      }
      measure();
      s = playStep(s, { draw: (x) => art[x]!, say: () => 'w'.repeat(40) });
      measure();
    }
    while (s.phase === 'reveal') {
      if (s.ri === openNow(s).length) for (let i = 0; i < 12; i++) s = apply(s, i, { t: 'star', book: s.order[s.at]!, entry: 1 + 2 * (i % 5) }, T0) ?? s;
      measure();
      s = timeout(s);
    }
    measure();
    expect(act).toBeLessThanOrEqual(4096);
    expect(priv).toBeLessThanOrEqual(4096);
    expect(priv).toBeGreaterThan(3400);
    expect(pub).toBeLessThanOrEqual(24 * 1024);
    expect(pub).toBeGreaterThan(20_000);
  });

  it('settings and flags', () => {
    expect(game.settings.parse({ prompts: 'x', drawSec: 5, guessSec: 'a', length: 99, words: 1, adult: 'yes' })).toEqual(game.settings.defaults);
    expect(game.settings.parse({ length: 'full', adult: true })).toMatchObject({ length: 'full', adult: true });
    expect([game.minPlayers, game.maxPlayers, game.bigRoomMax, game.passAndPlay, game.engine.bot]).toEqual([4, 12, undefined, false, undefined]);
  });
});

describe('doodle telephone: full matches (MatchRunner)', () => {
  for (const n of SIZES) {
    it(`${n} players, one leaves on the way`, () => {
      let clock = T0;
      const r = new MatchRunner(game, players(n), settings({ prompts: n % 2 ? 'write' : 'pick', length: n > 9 ? 'full' : 6 }), { manual: true, now: () => clock, seed: n * 13, majorityNext: true });
      let guard = 0;
      while (!r.over && guard++ < 4000) {
        const s = r.state as DTState;
        const pub = r.pub() as DTPub;
        clock += 500;
        for (let seat = 0; seat < n; seat++) expect(game.engine.parseView(JSON.parse(JSON.stringify(r.view(seat))))).not.toBeNull();
        if (s.phase === 'play' && s.step === 2 && !r.gone.has(1)) r.leave(1);
        for (const seat of game.engine.summary(pub).toAct) {
          const q = r.priv(seat) as ReturnType<typeof privateView>;
          if (q?.ph === 'setup') r.submit(seat, n % 2 ? { t: 'write', text: `thing ${seat}` } : { t: 'pick', i: 1 });
          else if (q?.ph === 'play' && q.step === s.step) r.submit(seat, q.kind === 'd' ? { t: 'draw', step: q.step, d: doodle(seat * 20) } : { t: 'guess', step: q.step, text: `words ${seat}` });
          else if (pub.reveal?.stars) r.submit(seat, { t: 'star', book: pub.reveal.book, entry: 1 }), r.submit(seat, { t: 'ready', book: pub.reveal.book });
          else if (pub.reveal) r.submit(seat, { t: 'next', book: pub.reveal.book, idx: pub.reveal.idx });
        }
        r.tick();
      }
      expect(r.over).toBe(true);
      expect(r.summary().outcome!.winners.length).toBeGreaterThan(0);
      for (let seat = 0; seat < n; seat++) expect(r.view(seat).priv).toBeNull();
      r.stop();
    });
  }
});
