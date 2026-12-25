/**
 * INK, part 4: the sheet you draw on, and its tools. Touch, pen and mouse; one finger draws, the rest is ignored, and the
 * page never scrolls or zooms under the drawing hand. After a pen was used, touches count as a resting palm.
 *
 * The tools are a separate element (`tools`) so a game can place them beside or under the sheet. Classes: .ink-tools >
 * .ink-colors > .ink-color, .ink-brushes > .ink-brush, .ink-acts > .ink-act; `on` marks the selected one. The game styles
 * them; give every button 44 px.
 */
import { decodeStrokes, encodeStrokes, simplify, type Stroke } from '../../party/draw';
import { h } from '../../ui/dom';
import { SHEET, sheetHeight, type InkLook } from './paint';
import { InkView } from './view';
import { inkCost, inkSize, type InkLimits } from './wire';

export interface InkPadOpts {
  limits: Pick<InkLimits, 'chars' | 'strokes' | 'stroke'>;
  /** Anything changed, also while a line grows: tell the host (InkLink.poke). */
  onChange?: () => void;
  /** The pen moved over the paper: units since the last call (for a scratching sound). */
  onMove?: (units: number) => void;
  /** The paper is full (called again on every try to go on). */
  onFull?: () => void;
  /** Words on the buttons. */
  labels?: Partial<Record<'thin' | 'medium' | 'thick' | 'eraser' | 'undo' | 'clear', string>>;
}

interface Sheet {
  strokes: Stroke[];
  codes: string[];
}

const EMPTY: Sheet = { strokes: [], codes: [] };
const ICON = {
  eraser: '<path d="M4 15 13 5q1.5-1.5 3 0l4 4q1.5 1.5 0 3l-8 8H8l-4-4q-.8-.6 0-1zM9 9.5l6.5 6.5" />',
  undo: '<path d="M9 5 4 10l5 5M4 10h10a5.5 5.5 0 0 1 0 11h-3" />',
  clear: '<path d="M6 3h8l5 5v13H6zM14 3v5h5M9.5 12l5 5M14.5 12l-5 5" />',
};
const icon = (d: string): SVGSVGElement => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = d;
  return s;
};

export class InkPad extends InkView {
  readonly tools: HTMLElement;
  color = 0;
  brush = 1;
  private sheet: Sheet = EMPTY;
  /** Earlier sheets, for undo (also undoes "new sheet"). */
  private past: Sheet[] = [];
  private cur: Stroke | null = null;
  private pointer: number | null = null;
  private enabled = false;
  private penSeen = false;
  private dirty = 0;
  private lastInk = 0;
  private buttons: { el: HTMLButtonElement; on?: () => boolean; can?: () => boolean }[] = [];

  constructor(
    look: InkLook,
    private opts: InkPadOpts,
  ) {
    super(look, 'ink-pad');
    this.canvas.style.touchAction = 'none';
    this.canvas.style.cursor = 'crosshair';
    this.canvas.addEventListener('pointerdown', this.down);
    this.canvas.addEventListener('pointermove', this.move);
    this.canvas.addEventListener('pointerup', this.up);
    this.canvas.addEventListener('pointercancel', this.up);
    this.canvas.addEventListener('contextmenu', noDefault);
    for (const ev of ['touchstart', 'touchmove', 'gesturestart'] as const) this.canvas.addEventListener(ev, noDefault, { passive: false });
    document.addEventListener('keydown', this.key);
    this.tools = this.buildTools();
    this.syncTools();
  }

  /** What the host should have: finished strokes and the one being drawn. */
  snapshot(): { strokes: string[]; live: string | null } {
    return { strokes: this.sheet.codes, live: this.cur ? encodeStrokes([{ ...this.cur, p: simplify(this.cur.p) }]) : null };
  }

  /** How full the paper is, 0..1. */
  get fill(): number {
    return Math.min(1, Math.max(inkSize(this.sheet.codes) / this.opts.limits.chars, this.sheet.codes.length / this.opts.limits.strokes));
  }

  get empty(): boolean {
    return this.sheet.strokes.length === 0 && !this.cur;
  }

  /** Start with a clean sheet, or with what was already drawn (came back after a reload). */
  load(codes: readonly string[] = []): void {
    this.lift();
    const strokes: Stroke[] = [];
    const ok: string[] = [];
    for (const d of codes) {
      const s = decodeStrokes(d, { maxStrokes: 1 })?.[0];
      if (s) strokes.push(s), ok.push(d);
    }
    this.sheet = { strokes, codes: ok };
    this.past = strokes.map((_, i) => ({ strokes: strokes.slice(0, i), codes: ok.slice(0, i) }));
    this.show();
    this.syncTools();
  }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    if (!on) this.lift();
    this.enabled = on;
    this.tools.classList.toggle('locked', !on);
    this.syncTools();
  }

  undo(): void {
    this.lift();
    const last = this.past.pop();
    if (last) this.replace(last);
  }

  clear(): void {
    this.lift();
    if (!this.sheet.strokes.length) return;
    this.remember();
    this.replace(EMPTY);
  }

  private replace(s: Sheet): void {
    this.sheet = s;
    this.changed();
    this.syncTools();
  }

  private remember(): void {
    this.past.push(this.sheet);
    if (this.past.length > 500) this.past.shift();
  }

  private changed(): void {
    this.dirty ||= requestAnimationFrame(() => {
      this.dirty = 0;
      this.show();
    });
    this.opts.onChange?.();
  }

  private show(): void {
    this.set(this.sheet.strokes, this.cur, true);
  }

  // ---- pointer ----------------------------------------------------------------------------------

  /** Position on the sheet, or null when well outside. */
  private point(e: PointerEvent): [number, number] | null {
    const r = this.canvas.getBoundingClientRect();
    const k = SHEET / Math.max(1, r.width);
    const x = Math.round((e.clientX - r.left) * k), y = Math.round((e.clientY - r.top) * k);
    const hh = sheetHeight(this.look);
    if (x < -10 || y < -10 || x > SHEET + 10 || y > hh + 10) return null;
    return [Math.max(0, Math.min(SHEET - 1, x)), Math.max(0, Math.min(hh - 1, y))];
  }

  private down = (e: PointerEvent): void => {
    if (e.pointerType === 'pen') this.penSeen = true;
    if (!this.enabled || this.pointer !== null || e.button > 0) return;
    if (e.pointerType === 'touch' && (this.penSeen || e.width > 60 || e.height > 60)) return;
    const at = this.point(e);
    if (!at) return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (this.isFull(80)) {
      this.opts.onFull?.();
      return;
    }
    this.pointer = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* a pointer that is already gone */
    }
    this.remember();
    this.begin(at);
    this.opts.onMove?.(0);
  };

  private begin(at: [number, number]): void {
    this.cur = { c: this.color, s: this.brush, p: at.slice() };
    this.lastInk = 0;
    this.changed();
  }

  private move = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointer) return;
    const list = e.getCoalescedEvents?.() ?? [];
    let way = 0;
    for (const ev of list.length ? list : [e]) {
      const at = this.point(ev);
      if (!at) {
        // Off the paper: the line stops at the edge and starts anew when the hand comes back.
        this.finish();
        continue;
      }
      if (!this.cur) {
        if (this.isFull(80)) return this.stopFull();
        this.begin(at);
        continue;
      }
      const p = this.cur.p;
      const d = Math.hypot(at[0] - p[p.length - 2]!, at[1] - p[p.length - 1]!);
      if (d < 4) continue;
      way += d;
      p.push(at[0], at[1]);
      if (p.length - this.lastInk > 30) {
        this.lastInk = p.length;
        const size = encodeStrokes([{ ...this.cur, p: simplify(p) }]).length;
        if (this.isFull(size + 200)) return this.stopFull();
        if (size > this.opts.limits.stroke - 300) {
          this.finish();
          this.begin(at);
        }
      }
    }
    if (way) {
      this.changed();
      this.opts.onMove?.(way);
    }
  };

  private up = (e: PointerEvent): void => {
    if (e.pointerId === this.pointer) this.lift();
  };

  private stopFull(): void {
    this.lift();
    this.opts.onFull?.();
  }

  private lift(): void {
    this.pointer = null;
    this.finish();
  }

  private isFull(more: number): boolean {
    return inkSize(this.sheet.codes) + more > this.opts.limits.chars || this.sheet.codes.length >= this.opts.limits.strokes;
  }

  /** The current line becomes a stroke. */
  private finish(): void {
    const st = this.cur;
    if (!st) return;
    this.cur = null;
    const done: Stroke = { c: st.c, s: st.s, p: simplify(st.p) };
    const code = encodeStrokes([done]);
    if (inkSize(this.sheet.codes) + inkCost(code) <= this.opts.limits.chars) this.sheet = { strokes: [...this.sheet.strokes, done], codes: [...this.sheet.codes, code] };
    this.changed();
    this.syncTools();
  }

  private key = (e: KeyboardEvent): void => {
    if (!this.enabled || e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || document.activeElement?.matches('input, textarea')) return;
    e.preventDefault();
    this.undo();
  };

  // ---- tools --------------------------------------------------------------------------------------

  private buildTools(): HTMLElement {
    const { look } = this;
    const L = { thin: 'Thin', medium: 'Medium', thick: 'Thick', eraser: 'Eraser', undo: 'Undo', clear: 'New sheet', ...this.opts.labels };
    const make = (cls: string, label: string, click: () => void, on?: () => boolean, can?: () => boolean) => {
      const el = h('button', { class: cls, attrs: { type: 'button', 'aria-label': label, title: label }, on: { click: () => (click(), this.syncTools()) } });
      this.buttons.push({ el, on, can });
      return el;
    };
    let lastColor = this.color;
    const colors = look.colors.flatMap((c, i) => {
      if (i === look.eraser) return [];
      const b = make('ink-color', c.name, () => (this.color = lastColor = i), () => this.color === i);
      b.style.setProperty('--ink', c.ink);
      b.append(h('i'));
      return [b];
    });
    const top = look.widths[2];
    const brushes = look.widths.map((w, i) => {
      const b = make(`ink-brush b${i}`, [L.thin, L.medium, L.thick][i]!, () => (this.brush = i), () => this.brush === i);
      const dot = h('i');
      dot.style.width = dot.style.height = `${Math.round(5 + 19 * Math.sqrt(w / top) * (w / top))}px`;
      b.append(dot);
      return b;
    });
    const acts: HTMLElement[] = [];
    if (look.eraser >= 0) {
      const b = make('ink-act eraser', L.eraser, () => (this.color = this.color === look.eraser ? lastColor : look.eraser), () => this.color === look.eraser);
      b.append(icon(ICON.eraser));
      acts.push(b);
    }
    const undo = make('ink-act undo', L.undo, () => this.undo(), undefined, () => this.past.length > 0);
    undo.append(icon(ICON.undo));
    const clear = make('ink-act clear', L.clear, () => this.clear(), undefined, () => this.sheet.strokes.length > 0);
    clear.append(icon(ICON.clear));
    acts.push(undo, clear);
    return h('div', { class: 'ink-tools', attrs: { role: 'toolbar', 'aria-label': 'Drawing tools' } }, h('div', { class: 'ink-colors' }, ...colors), h('div', { class: 'ink-brushes' }, ...brushes), h('div', { class: 'ink-acts' }, ...acts));
  }

  private syncTools(): void {
    for (const { el, on, can } of this.buttons) {
      if (on) {
        el.classList.toggle('on', on());
        el.setAttribute('aria-pressed', String(on()));
      }
      el.disabled = !this.enabled || (can ? !can() : false);
    }
  }

  override destroy(): void {
    this.opts = { limits: this.opts.limits };
    this.lift();
    if (this.dirty) cancelAnimationFrame(this.dirty);
    document.removeEventListener('keydown', this.key);
    this.tools.remove();
    super.destroy();
  }
}

function noDefault(e: Event): void {
  if (e.cancelable) e.preventDefault();
}
