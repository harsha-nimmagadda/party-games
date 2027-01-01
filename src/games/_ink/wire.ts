/**
 * INK, part 1: the wire (pure, no DOM; engines import this file). See ink.ts for an overview.
 *
 * A drawing travels as a list of encoded strokes (one string each, src/party/draw.ts) plus the stroke still being drawn.
 * One message brings the host up to date whatever it missed: "keep your first `n` strokes, add these, and this is the
 * line I am on". Undo and "new sheet" are just a smaller `n`. `q` counts up, so a late or repeated message does no harm.
 *
 * How often: every message makes the host send the whole public view to everybody again.
 *  - Star room: the host uploads (guests x view). inkGap() keeps that under UPLOAD_PER_MS, between 7 times and
 *    under 2 times a second.
 *  - Big room: a player may send 8 actions a second and the mesh passes on at most one view per 500 ms, so more than
 *    2 messages a second would only be thrown away.
 * Viewers draw the missing part at the speed it arrives (view.ts), so lines still flow between two updates.
 */
import { decodeStrokes, encodeStrokes, type Stroke } from '../../party/draw';
import { isInt, isObj } from '../util';

export type { Stroke } from '../../party/draw';

export interface InkLimits {
  /** Whole drawing: characters (counted with inkCost) and strokes. */
  chars: number;
  strokes: number;
  /** One stroke. The pad starts a new one before a very long line reaches this. */
  stroke: number;
  /** Stroke characters in one message (the action must stay under 4 KB). */
  message: number;
}

export interface InkMsg {
  q: number;
  n: number;
  add: string[];
  live: string | null;
}

/** The host's copy. */
export interface InkState {
  strokes: string[];
  live: string | null;
  seq: number;
}

export const EMPTY_INK: InkState = { strokes: [], live: null, seq: 0 };

/** Characters a stroke takes in the view's JSON: the text, two quotes and a comma. */
export const inkCost = (d: string): number => d.length + 3;
export const inkSize = (list: readonly string[], live: string | null = null): number => list.reduce((a, d) => a + inkCost(d), live ? inkCost(live) : 0);

const B64URL = /^[A-Za-z0-9_-]+$/;
/** One valid stroke? */
export function strokeOk(d: unknown, max: number): d is string {
  if (typeof d !== 'string' || !d || d.length > max || !B64URL.test(d)) return false;
  return decodeStrokes(d, { maxStrokes: 1, maxPoints: 2000 })?.length === 1;
}

/** Untrusted message -> InkMsg or null. */
export function parseInk(x: unknown, lim: InkLimits): InkMsg | null {
  if (!isObj(x) || !isInt(x.q, 1, 1e9) || !isInt(x.n, 0, lim.strokes) || !Array.isArray(x.add) || x.add.length > lim.strokes) return null;
  if (!x.add.every((d) => strokeOk(d, lim.stroke))) return null;
  if (x.live !== null && !strokeOk(x.live, lim.stroke)) return null;
  const add = x.add as string[];
  const live = x.live as string | null;
  if (inkSize(add, live) > lim.message) return null;
  return { q: x.q, n: x.n, add, live };
}

/** Host: apply a message. null = old news, a gap (the sender will notice and repeat), or over the limits. */
export function applyInk(s: InkState, m: InkMsg, lim: InkLimits): InkState | null {
  if (m.q <= s.seq || m.n > s.strokes.length) return null;
  const strokes = [...s.strokes.slice(0, m.n), ...m.add];
  if (strokes.length > lim.strokes || inkSize(strokes, m.live) > lim.chars) return null;
  return { strokes, live: m.live, seq: m.q };
}

/** Host: the pen is taken away (time is up): the line in progress becomes a normal stroke. */
export function liftPen(s: InkState): InkState {
  return s.live ? { ...s, strokes: [...s.strokes, s.live], live: null } : s;
}

/**
 * Leave out points that do not change a line by more than `eps` (Ramer-Douglas-Peucker, ends kept). Measures to the piece
 * of line between two points, not to the endless line through them as src/party/draw.ts does: there a closed loop shrinks
 * to a dot, and a scribble to and fro loses its turning points.
 */
export function simplify(p: readonly number[], eps = 2.5): number[] {
  const n = p.length / 2;
  if (n <= 2) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[a * 2]!, ay = p[a * 2 + 1]!;
    const dx = p[b * 2]! - ax, dy = p[b * 2 + 1]! - ay;
    const len2 = dx * dx + dy * dy;
    let best = -1, bestD = eps;
    for (let i = a + 1; i < b; i++) {
      const x = p[i * 2]! - ax, y = p[i * 2 + 1]! - ay;
      const t = len2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / len2)) : 0;
      const d = Math.hypot(x - t * dx, y - t * dy);
      if (d > bestD) (bestD = d), (best = i);
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2]!, p[i * 2 + 1]!);
  return out;
}

const UPLOAD_PER_MS = 300;
/** Milliseconds between two messages. `others` = people the host sends to, `chars` = size of the drawing so far. */
export function inkGap(big: boolean, others: number, chars: number): number {
  return big ? 500 : Math.round(Math.min(600, Math.max(140, (others * (chars + 2500)) / UPLOAD_PER_MS)));
}

const RETRY_MS = 1800;

/**
 * Drawer's side: keeps the host's copy equal to the pad. Call poke() whenever the pad changed and confirm() with every
 * public view. Repeats what got lost.
 */
export class InkLink {
  private sure: string[] = [];
  private assumed: string[] = [];
  private assumedLive: string | null = null;
  private seq = 0;
  private lastAt = -1e9;
  private waiting = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private on = false;

  constructor(private o: { pull: () => { strokes: string[]; live: string | null }; send: (m: InkMsg) => void; gap: () => number; limits: InkLimits }) {}

  /** A drawing begins (or I came back to it): what the host has right now. */
  start(strokes: readonly string[], seq: number): void {
    this.stop();
    this.on = true;
    this.sure = strokes.slice();
    this.assumed = this.sure;
    this.assumedLive = null;
    this.seq = seq;
    this.waiting = false;
  }

  stop(): void {
    this.on = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  confirm(strokes: readonly string[], live: string | null, seq: number): void {
    if (!this.on) return;
    this.sure = strokes.slice();
    if (seq >= this.seq) {
      this.assumed = this.sure;
      this.assumedLive = live;
      this.seq = seq;
      this.waiting = false;
    }
    this.poke();
  }

  poke(): void {
    if (!this.on) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const now = Date.now();
    const wait = this.lastAt + this.o.gap() - now;
    if (wait > 0) {
      this.later(wait);
      return;
    }
    if (this.waiting && now - this.lastAt >= RETRY_MS) {
      // Never arrived: go on from what the host is known to have.
      this.assumed = this.sure;
      this.assumedLive = null;
      this.waiting = false;
    }
    const { strokes, live } = this.o.pull();
    let n = 0;
    while (n < strokes.length && n < this.assumed.length && strokes[n] === this.assumed[n]) n++;
    if (n === strokes.length && n === this.assumed.length && live === this.assumedLive) {
      if (this.waiting) this.later(RETRY_MS - (now - this.lastAt));
      return;
    }
    const add: string[] = [];
    let size = 0;
    for (let i = n; i < strokes.length; i++) {
      size += inkCost(strokes[i]!);
      if (add.length && size > this.o.limits.message) break;
      add.push(strokes[i]!);
    }
    const all = n + add.length === strokes.length;
    const line = all && live && size + inkCost(live) <= this.o.limits.message ? live : null;
    this.assumed = [...strokes.slice(0, n), ...add];
    this.assumedLive = line;
    this.lastAt = now;
    this.waiting = true;
    this.later(all && line === live ? RETRY_MS : this.o.gap());
    this.o.send({ q: ++this.seq, n, add, live: line });
  }

  private later(ms: number): void {
    if (!this.on) return;
    this.timer = setTimeout(() => this.poke(), Math.max(10, ms));
  }
}

// ---- small copies (galleries, books) -----------------------------------------------------------

const SMALL = 4;
const span = (s: Stroke): number => {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < s.p.length; i += 2) {
    x0 = Math.min(x0, s.p[i]!);
    x1 = Math.max(x1, s.p[i]!);
    y0 = Math.min(y0, s.p[i + 1]!);
    y1 = Math.max(y1, s.p[i + 1]!);
  }
  return x1 - x0 + (y1 - y0);
};

function encodeSmall(strokes: readonly Stroke[], eps: number): string {
  return encodeStrokes(
    strokes.map((s) => {
      const q = simplify(s.p, eps).map((v) => Math.min(255, Math.round(v / SMALL)));
      const p = q.slice(0, 2);
      for (let i = 2; i < q.length; i += 2) if (q[i] !== p[p.length - 2] || q[i + 1] !== p[p.length - 1]) p.push(q[i]!, q[i + 1]!);
      return { c: s.c, s: s.s, p };
    }),
  );
}

/** A lighter copy of a drawing on a quarter grid, at most `max` characters: rounder lines first, then without its smallest strokes. */
export function packSmall(strokes: readonly Stroke[], max: number): string {
  let d = '';
  for (const eps of [2.5, 4, 6, 9, 13, 18]) if ((d = encodeSmall(strokes, eps)).length <= max) return d;
  const order = strokes.map((_, i) => i).sort((a, b) => span(strokes[b]!) - span(strokes[a]!) || a - b);
  let lo = 0, hi = order.length;
  const keep = (k: number) => {
    const set = new Set(order.slice(0, k));
    return encodeSmall(strokes.filter((_, i) => set.has(i)), 18);
  };
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (keep(mid).length <= max) lo = mid;
    else hi = mid - 1;
  }
  return keep(lo);
}

/** Untrusted small copy -> strokes at full size, or null. */
export function unpackSmall(d: unknown, max: number): Stroke[] | null {
  if (typeof d !== 'string' || d.length > max) return null;
  const s = decodeStrokes(d);
  if (!s || s.some((x) => x.p.some((v) => v > 255))) return null;
  return s.map((x) => ({ ...x, p: x.p.map((v) => v * SMALL) }));
}

/** Small copies of several drawings that share `total` characters fairly: simple ones leave their rest to busy ones. */
export function packShare(list: readonly (readonly Stroke[])[], total: number): string[] {
  const full = list.map((s, i) => ({ i, d: packSmall(s, 1e6) })).sort((a, b) => a.d.length - b.d.length || a.i - b.i);
  const out: string[] = [];
  let left = total;
  full.forEach((f, k) => {
    const share = Math.floor(left / (full.length - k));
    const d = f.d.length <= share ? f.d : packSmall(list[f.i]!, share);
    out[f.i] = d;
    left -= d.length;
  });
  return out;
}

const cache = new Map<string, Stroke>();
/** Encoded strokes -> strokes. The same text gives the same object, so views can tell what is new. Bad ones are left out. */
export function readInk(list: readonly string[]): Stroke[] {
  const out: Stroke[] = [];
  if (cache.size > 3000) cache.clear();
  for (const d of list) {
    let s = cache.get(d);
    if (!s) {
      s = decodeStrokes(d, { maxStrokes: 1, maxPoints: 2000 })?.[0];
      if (!s) continue;
      cache.set(d, s);
    }
    out.push(s);
  }
  return out;
}
