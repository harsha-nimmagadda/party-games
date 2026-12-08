/**
 * DRAWING: a touch/mouse drawing pad, a compact stroke encoding for the wire, and a replaying renderer.
 *
 * Model: a sketch is a list of strokes on a square 1024 x 1024 logical canvas (resolution independent).
 *   Stroke = { c: colour index (PALETTE), s: size index (SIZES), p: [x0, y0, x1, y1, ...] integers 0..1023 }
 *
 * Wire format (encodeStrokes): base64url of bytes. Per stroke: 1 header byte (colour << 2 | size), varint point
 * count, first point as two varints, then zigzag-varint deltas (usually 1 byte each). Points closer than ~4 units are
 * dropped while drawing and each stroke is simplified (Ramer-Douglas-Peucker) when it ends, so a typical sketch
 * (25 strokes) is 1.5-4 KB of text. Keep game actions <= 4 KB: send strokes as they finish (onStroke) for live
 * games, or the whole sketch with a size check (`encodeStrokes(...).length`).
 *
 * Validate untrusted sketches with decodeStrokes(): it returns null for anything malformed or too big.
 * Rendering: SketchView replays strokes incrementally (only new strokes are drawn when the list grows), so it can
 * show a live drawing streamed stroke by stroke. Canvas only redraws on change or resize (no rAF loop).
 */
import { h } from '../ui/dom';

export const COORD_MAX = 1023;
export const PALETTE = ['#1b1035', '#ff3b5c', '#ff8a3d', '#ffd23f', '#3bbf5c', '#2d9bf0', '#8b5cf6', '#8b5a2b', '#ff7ad9', '#ffffff'] as const;
export const PALETTE_NAMES = ['Ink', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Brown', 'Pink', 'White'] as const;
/** Brush widths in logical units (of 1024). */
export const SIZES = [6, 16, 40] as const;
export const PAPER = '#fffdf6';

export interface Stroke {
  c: number;
  s: number;
  p: number[];
}

/** Hard limits for decodeStrokes (a sketch beyond these is rejected). */
export const MAX_STROKES = 400;
export const MAX_POINTS = 6000;

// ---- encoding ---------------------------------------------------------------------------------

function pushVarint(out: number[], v: number): void {
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}
const zig = (v: number) => (v << 1) ^ (v >> 31);
const unzig = (v: number) => (v >>> 1) ^ -(v & 1);

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function toB64(bytes: number[]): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!,
      b = bytes[i + 1],
      c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    s += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (b !== undefined) s += B64[(n >> 6) & 63]!;
    if (c !== undefined) s += B64[n & 63]!;
  }
  return s;
}
function fromB64(s: string): number[] | null {
  const out: number[] = [];
  let buf = 0,
    bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = B64.indexOf(s[i]!);
    if (v < 0) return null;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return out;
}

const clampCoord = (v: number) => Math.max(0, Math.min(COORD_MAX, Math.round(v)));

/** Strokes -> compact base64url string. Invalid values are clamped. */
export function encodeStrokes(strokes: readonly Stroke[]): string {
  const out: number[] = [];
  for (const st of strokes) {
    const n = Math.floor(st.p.length / 2);
    if (n === 0) continue;
    out.push(((Math.max(0, Math.min(PALETTE.length - 1, st.c | 0)) & 0x3f) << 2) | (Math.max(0, Math.min(SIZES.length - 1, st.s | 0)) & 3));
    pushVarint(out, n);
    let px = clampCoord(st.p[0]!),
      py = clampCoord(st.p[1]!);
    pushVarint(out, px);
    pushVarint(out, py);
    for (let i = 1; i < n; i++) {
      const x = clampCoord(st.p[i * 2]!),
        y = clampCoord(st.p[i * 2 + 1]!);
      pushVarint(out, zig(x - px));
      pushVarint(out, zig(y - py));
      px = x;
      py = y;
    }
  }
  return toB64(out);
}

/** Untrusted string -> strokes, or null if malformed / out of range / over the limits. '' = empty sketch. */
export function decodeStrokes(s: unknown, limits: { maxStrokes?: number; maxPoints?: number } = {}): Stroke[] | null {
  if (typeof s !== 'string' || s.length > 64 * 1024) return null;
  const bytes = fromB64(s);
  if (!bytes) return null;
  const maxStrokes = limits.maxStrokes ?? MAX_STROKES;
  const maxPoints = limits.maxPoints ?? MAX_POINTS;
  let i = 0;
  const varint = (): number | null => {
    let v = 0,
      shift = 0;
    for (;;) {
      if (i >= bytes.length || shift > 28) return null;
      const b = bytes[i++]!;
      v |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return v >>> 0;
      shift += 7;
    }
  };
  const strokes: Stroke[] = [];
  let total = 0;
  while (i < bytes.length) {
    const head = bytes[i++]!;
    const c = head >> 2,
      sz = head & 3;
    if (c >= PALETTE.length || sz >= SIZES.length) return null;
    const n = varint();
    if (n === null || n < 1) return null;
    total += n;
    if (strokes.length >= maxStrokes || total > maxPoints) return null;
    let x = varint(),
      y = varint();
    if (x === null || y === null || x > COORD_MAX || y > COORD_MAX) return null;
    const p = [x, y];
    for (let k = 1; k < n; k++) {
      const dx = varint(),
        dy = varint();
      if (dx === null || dy === null) return null;
      x += unzig(dx);
      y += unzig(dy);
      if (x < 0 || y < 0 || x > COORD_MAX || y > COORD_MAX) return null;
      p.push(x, y);
    }
    strokes.push({ c, s: sz, p });
  }
  return strokes;
}

/** Ramer-Douglas-Peucker on a flat point list (keeps the ends). */
export function simplify(p: readonly number[], eps = 2.5): number[] {
  const n = p.length / 2;
  if (n <= 2) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[a * 2]!,
      ay = p[a * 2 + 1]!,
      bx = p[b * 2]!,
      by = p[b * 2 + 1]!;
    const dx = bx - ax,
      dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let best = -1,
      bestD = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * p[i * 2]! - dx * p[i * 2 + 1]! + bx * ay - by * ax) / len;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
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

// ---- rendering --------------------------------------------------------------------------------

const MAX_DPR = 2;

function paintStroke(ctx: CanvasRenderingContext2D, st: Stroke, scale: number): void {
  const p = st.p;
  ctx.strokeStyle = PALETTE[st.c] ?? PALETTE[0];
  ctx.fillStyle = ctx.strokeStyle;
  const w = (SIZES[st.s] ?? SIZES[0]) * scale;
  ctx.lineWidth = w;
  if (p.length <= 2) {
    ctx.beginPath();
    ctx.arc(p[0]! * scale, p[1]! * scale, w / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(p[0]! * scale, p[1]! * scale);
  // Quadratic smoothing through midpoints.
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = ((p[i]! + p[i + 2]!) / 2) * scale,
      my = ((p[i + 1]! + p[i + 3]!) / 2) * scale;
    ctx.quadraticCurveTo(p[i]! * scale, p[i + 1]! * scale, mx, my);
  }
  ctx.lineTo(p[p.length - 2]! * scale, p[p.length - 1]! * scale);
  ctx.stroke();
}

/**
 * Read-only canvas that shows a sketch. `set(strokes)` draws only what is new when the list grew (live streaming);
 * anything else (undo, clear, a different sketch) repaints. Fits a square in its container.
 */
export class SketchView {
  readonly el: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  protected ctx: CanvasRenderingContext2D | null;
  protected strokes: readonly Stroke[] = [];
  private drawn = 0;
  private drawnLast: Stroke | null = null;
  protected size = 0;
  private ro: ResizeObserver | null = null;

  constructor(className = '') {
    this.canvas = h('canvas', { class: 'pk-canvas' });
    this.el = h('div', { class: `pk-sketch ${className}`.trim() }, this.canvas);
    this.ctx = this.canvas.getContext('2d');
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this.el);
    }
  }

  private resize(): void {
    const r = this.el.getBoundingClientRect();
    const css = Math.max(1, Math.floor(Math.min(r.width, r.height || r.width)));
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const px = Math.round(css * dpr);
    if (px === this.canvas.width && this.size === css) return;
    this.size = css;
    this.canvas.style.width = this.canvas.style.height = `${css}px`;
    this.canvas.width = this.canvas.height = px;
    this.repaint();
  }

  /** Scale from logical units to canvas pixels. */
  protected get scale(): number {
    return this.canvas.width / (COORD_MAX + 1);
  }

  set(strokes: readonly Stroke[]): void {
    this.strokes = strokes;
    const grew = strokes.length >= this.drawn && (this.drawn === 0 || sameStroke(strokes[this.drawn - 1], this.drawnLast));
    if (grew) this.paintFrom(this.drawn);
    else this.repaint();
  }

  protected repaint(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawn = 0;
    this.drawnLast = null;
    this.paintFrom(0);
  }

  private paintFrom(from: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.lineCap = ctx.lineJoin = 'round';
    const sc = this.scale;
    for (let i = from; i < this.strokes.length; i++) paintStroke(ctx, this.strokes[i]!, sc);
    this.drawn = this.strokes.length;
    this.drawnLast = this.strokes[this.drawn - 1] ?? null;
  }

  destroy(): void {
    this.ro?.disconnect();
    this.el.remove();
  }
}

function sameStroke(a: Stroke | undefined, b: Stroke | null): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.c === b.c && a.s === b.s && a.p.length === b.p.length && a.p[0] === b.p[0] && a.p[a.p.length - 1] === b.p[b.p.length - 1];
}

export interface DrawPadOpts {
  /** A stroke was finished (send it for live drawing). */
  onStroke?: (stroke: Stroke) => void;
  /** Any change: stroke added, undo, clear. */
  onChange?: (strokes: Stroke[]) => void;
  /** Max strokes (further drawing is ignored). Default MAX_STROKES. */
  maxStrokes?: number;
  /** Max encoded size in characters; drawing stops growing past it. Default 6000. */
  maxChars?: number;
}

/**
 * Drawing pad: canvas + toolbar (colours, 3 brush sizes, undo, clear). Pointer events (touch, pen, mouse).
 * `strokes` is the current sketch; `setStrokes()` replaces it; `setEnabled(false)` locks it.
 */
export class DrawPad extends SketchView {
  readonly root: HTMLElement;
  color = 0;
  brush = 1;
  private live: Stroke | null = null;
  private enabled = true;
  private toolbar: HTMLElement;
  private mine: Stroke[] = [];

  constructor(private opts: DrawPadOpts = {}) {
    super('pk-drawpad');
    this.toolbar = h('div', { class: 'pk-tools' });
    this.root = h('div', { class: 'pk-draw' }, this.el, this.toolbar);
    this.canvas.style.touchAction = 'none';
    this.canvas.addEventListener('pointerdown', this.down);
    this.canvas.addEventListener('pointermove', this.move);
    this.canvas.addEventListener('pointerup', this.up);
    this.canvas.addEventListener('pointercancel', this.up);
    this.renderTools();
  }

  get strokesNow(): Stroke[] {
    return this.mine.slice();
  }

  setStrokes(strokes: Stroke[]): void {
    this.mine = strokes.slice();
    this.set(this.mine);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.root.classList.toggle('locked', !on);
    this.renderTools();
  }

  private renderTools(): void {
    const sw = PALETTE.map((col, i) => {
      const b = h('button', { class: `pk-swatch${i === this.color ? ' on' : ''}`, attrs: { type: 'button', 'aria-label': PALETTE_NAMES[i]!, 'aria-pressed': String(i === this.color) }, on: { click: () => ((this.color = i), this.renderTools()) } });
      b.style.setProperty('--sw', col);
      b.disabled = !this.enabled;
      return b;
    });
    const sizes = SIZES.map((_, i) => {
      const b = h('button', { class: `pk-size s${i}${i === this.brush ? ' on' : ''}`, attrs: { type: 'button', 'aria-label': ['Thin', 'Medium', 'Thick'][i]!, 'aria-pressed': String(i === this.brush) }, on: { click: () => ((this.brush = i), this.renderTools()) } }, h('i'));
      b.disabled = !this.enabled;
      return b;
    });
    const undo = h('button', { class: 'btn small', text: '↶ Undo', attrs: { type: 'button' }, on: { click: () => this.undo() } });
    const clear = h('button', { class: 'btn small danger', text: 'Clear', attrs: { type: 'button' }, on: { click: () => this.clear() } });
    undo.disabled = clear.disabled = !this.enabled || this.mine.length === 0;
    this.toolbar.replaceChildren(h('div', { class: 'pk-swatches' }, ...sw), h('div', { class: 'pk-sizes' }, ...sizes, undo, clear));
  }

  undo(): void {
    if (!this.mine.length) return;
    this.mine.pop();
    this.set(this.mine.slice());
    this.changed();
  }

  clear(): void {
    if (!this.mine.length) return;
    this.mine = [];
    this.set([]);
    this.changed();
  }

  private changed(): void {
    this.renderTools();
    this.opts.onChange?.(this.mine.slice());
  }

  private point(e: PointerEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const k = (COORD_MAX + 1) / Math.max(1, r.width);
    return [clampCoord((e.clientX - r.left) * k), clampCoord((e.clientY - r.top) * k)];
  }

  private down = (e: PointerEvent) => {
    if (!this.enabled || this.live || this.mine.length >= (this.opts.maxStrokes ?? MAX_STROKES)) return;
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);
    const [x, y] = this.point(e);
    this.live = { c: this.color, s: this.brush, p: [x, y] };
    this.paintLive();
  };

  private move = (e: PointerEvent) => {
    const st = this.live;
    if (!st) return;
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    let added = false;
    for (const ev of evs.length ? evs : [e]) {
      const [x, y] = this.point(ev);
      const lx = st.p[st.p.length - 2]!,
        ly = st.p[st.p.length - 1]!;
      if (Math.abs(x - lx) + Math.abs(y - ly) < 4) continue;
      st.p.push(x, y);
      added = true;
    }
    if (added) this.paintLive();
  };

  private up = () => {
    const st = this.live;
    if (!st) return;
    this.live = null;
    const done: Stroke = { c: st.c, s: st.s, p: simplify(st.p) };
    const next = [...this.mine, done];
    if (encodeStrokes(next).length > (this.opts.maxChars ?? 6000)) {
      // Too big for the wire: drop it and repaint without the live stroke.
      this.strokes = this.mine.slice();
      this.repaint();
      return;
    }
    this.mine = next;
    this.set(this.mine.slice());
    this.opts.onStroke?.(done);
    this.changed();
  };

  /** Paint the stroke in progress on top (cheap: only the last segment). */
  private paintLive(): void {
    const ctx = this.ctx;
    const st = this.live;
    if (!ctx || !st) return;
    const sc = this.scale;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = PALETTE[st.c] ?? PALETTE[0];
    ctx.lineWidth = (SIZES[st.s] ?? SIZES[0]) * sc;
    const n = st.p.length;
    ctx.beginPath();
    if (n <= 2) {
      ctx.arc(st.p[0]! * sc, st.p[1]! * sc, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.moveTo(st.p[n - 4]! * sc, st.p[n - 3]! * sc);
    ctx.lineTo(st.p[n - 2]! * sc, st.p[n - 1]! * sc);
    ctx.stroke();
  }

  override destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.down);
    this.canvas.removeEventListener('pointermove', this.move);
    this.canvas.removeEventListener('pointerup', this.up);
    this.canvas.removeEventListener('pointercancel', this.up);
    super.destroy();
    this.root.remove();
  }
}
