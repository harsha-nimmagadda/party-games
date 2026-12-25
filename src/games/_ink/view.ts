/**
 * INK, part 3: a sheet that shows a drawing. The canvas is see-through, so the paper is plain CSS behind it, and it takes
 * the biggest size that fits its element (give the element a size; it never pushes the page).
 */
import type { Stroke } from '../../party/draw';
import { h } from '../../ui/dom';
import { lineOf, paintLine, SHEET, sheetHeight, type InkLook, type Line } from './paint';

const MAX_DPR = 2;
const calm = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class InkView {
  readonly el: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  /** Told whenever the paper changes size (CSS pixels). */
  onSize: ((w: number, h: number) => void) | null = null;
  protected ctx: CanvasRenderingContext2D | null;
  /** Finished strokes, painted once. */
  private baked: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D | null;
  private done: Stroke[] = [];
  private strokes: readonly Stroke[] = [];
  private live: Stroke | null = null;
  /** How much of the first stroke after `done` is on screen, and the drawing speed in units per ms. */
  private shown = 0;
  private speed = 0;
  private lastSet = 0;
  private raf = 0;
  private frameAt = 0;
  private lines = new WeakMap<Stroke, Line>();
  private open: { st: Stroke; n: number; l: Line } | null = null;
  private ro: ResizeObserver | null = null;
  private onEnd: (() => void) | null = null;

  constructor(
    readonly look: InkLook,
    className = '',
  ) {
    this.canvas = h('canvas', { class: 'ink-canvas' });
    this.baked = document.createElement('canvas');
    this.el = h('div', { class: `ink-sheet ${className}`.trim() }, this.canvas);
    this.el.style.cssText = 'display:flex;align-items:center;justify-content:center;min-width:0;min-height:0;overflow:hidden';
    this.canvas.style.display = 'block';
    this.ctx = this.canvas.getContext('2d');
    this.bctx = this.baked.getContext('2d');
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.fit());
      this.ro.observe(this.el);
    }
  }

  /**
   * Show these strokes and the line in progress. What is new gets drawn at about the speed it arrives; `instant` skips
   * that (joining late, looking back). Strokes are compared by identity: see readInk().
   */
  set(strokes: readonly Stroke[], live: Stroke | null = null, instant = false): void {
    const now = performance.now();
    const every = Math.max(140, Math.min(650, now - this.lastSet));
    this.lastSet = now;
    const before = this.at(this.done.length);
    this.strokes = strokes;
    this.live = live;
    let same = 0;
    while (same < this.done.length && same < strokes.length && this.done[same] === strokes[same]) same++;
    if (same < this.done.length) this.rebake(same);
    const next = this.at(this.done.length);
    // The line in progress grew: go on where it was. Anything else starts from its beginning.
    if (!before || !next || before.c !== next.c || before.s !== next.s || before.p[0] !== next.p[0] || before.p[1] !== next.p[1]) this.shown = 0;
    if (instant || calm()) this.finishNow();
    else {
      this.speed = this.left() / every;
      if (this.speed > 0) this.run();
      else this.paint();
    }
  }

  /** Draw the whole picture again, stroke by stroke, in `ms`. */
  replay(ms: number, onEnd?: () => void): void {
    this.rebake(0);
    this.shown = 0;
    if (calm()) {
      this.finishNow();
      onEnd?.();
      return;
    }
    this.onEnd = onEnd ?? null;
    this.speed = this.left() / Math.max(1, ms);
    this.run();
  }

  /** A picture of the sheet as it is (for paper that gets torn off). */
  copy(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    if (c.width && c.height) c.getContext('2d')?.drawImage(this.canvas, 0, 0);
    return c;
  }

  private at(i: number): Stroke | null {
    return this.strokes[i] ?? (i === this.strokes.length ? this.live : null);
  }

  protected line(st: Stroke, open: boolean): Line {
    if (open) {
      const c = this.open;
      if (c && c.st === st && c.n === st.p.length) return c.l;
      const l = lineOf(st, this.look, true);
      this.open = { st, n: st.p.length, l };
      return l;
    }
    let l = this.lines.get(st);
    if (!l) this.lines.set(st, (l = lineOf(st, this.look)));
    return l;
  }

  private left(): number {
    let sum = -this.shown;
    for (let i = this.done.length; i <= this.strokes.length; i++) {
      const s = this.at(i);
      // A dot has no length but still takes a moment.
      if (s) sum += Math.max(12, this.line(s, i === this.strokes.length).length);
    }
    return Math.max(0, sum);
  }

  private bake(st: Stroke): void {
    this.done.push(st);
    if (this.bctx) paintLine(this.bctx, st, this.line(st, false), this.look);
  }

  private rebake(count: number): void {
    const keep = this.done.slice(0, count);
    this.done = [];
    if (this.bctx) {
      this.bctx.setTransform(1, 0, 0, 1, 0, 0);
      this.bctx.clearRect(0, 0, this.baked.width, this.baked.height);
      const k = this.baked.width / SHEET;
      this.bctx.setTransform(k, 0, 0, k, 0, 0);
    }
    for (const s of keep) this.bake(s);
  }

  private finishNow(): void {
    for (let i = this.done.length; i < this.strokes.length; i++) this.bake(this.strokes[i]!);
    this.shown = this.live ? this.line(this.live, true).length : 0;
    this.stop();
    this.paint();
  }

  private run(): void {
    if (this.raf) return;
    this.frameAt = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame = (t: number): void => {
    this.raf = 0;
    let move = this.speed * Math.max(0, Math.min(100, t - this.frameAt));
    this.frameAt = t;
    while (this.done.length < this.strokes.length) {
      const st = this.strokes[this.done.length]!;
      const rest = Math.max(12, this.line(st, false).length) - this.shown;
      if (move < rest) break;
      move -= Math.max(0, rest);
      this.bake(st);
      this.shown = 0;
    }
    this.shown += move;
    let more = this.done.length < this.strokes.length;
    if (!more && this.live) {
      const { length } = this.line(this.live, true);
      more = this.shown < length;
      this.shown = Math.min(this.shown, length);
    } else if (!more) this.shown = 0;
    this.paint();
    if (more) this.raf = requestAnimationFrame(this.frame);
    else {
      const end = this.onEnd;
      this.onEnd = null;
      end?.();
    }
  };

  /** Finished strokes plus the visible part of the next one. */
  protected paint(): void {
    const { ctx, canvas } = this;
    if (!ctx || !canvas.width || !this.baked.width) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.baked, 0, 0);
    const st = this.at(this.done.length);
    if (!st) return;
    const k = canvas.width / SHEET;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    paintLine(ctx, st, this.line(st, this.done.length === this.strokes.length), this.look, this.shown);
  }

  private fit(): void {
    const w = this.el.clientWidth, hh = this.el.clientHeight;
    if (!w || !hh) return;
    const ratio = sheetHeight(this.look) / SHEET;
    const css = Math.max(1, Math.floor(Math.min(w, hh / ratio)));
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const px = Math.round(css * dpr), py = Math.round(css * ratio * dpr);
    if (px === this.canvas.width && py === this.canvas.height) return;
    this.canvas.style.width = `${css}px`;
    this.canvas.style.height = `${Math.round(css * ratio)}px`;
    this.canvas.width = this.baked.width = px;
    this.canvas.height = this.baked.height = py;
    this.rebake(this.done.length);
    this.paint();
    this.onSize?.(css, Math.round(css * ratio));
  }

  destroy(): void {
    this.stop();
    this.ro?.disconnect();
    this.onEnd = null;
    this.el.remove();
  }
}
