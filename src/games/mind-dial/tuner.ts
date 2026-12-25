/**
 * The radio: a straight, lit glass scale with a travelling needle, a station window behind a shutter, two fine-tune knobs
 * and a slot for the main button. Plain HTML: everything that moves sits in a full-width carrier that is shifted by
 * translateX(v%), so the scale works at any size without measuring. Built once, then patched.
 */
import { h, svgEl } from '../../ui/dom';

export interface Pin {
  v: number;
  /** Initials on the flag. */
  text: string;
  color: string;
}

const clamp = (v: number): number => Math.max(0, Math.min(100, v));
/** Above this many pins the needles become a signal-strength picture (one bar per stretch of the scale). */
const CROWD = 16;
const BIN = 4;

export class Tuner {
  readonly el: HTMLElement;
  /** Slot between the knobs (lock button, status). */
  readonly slot = h('div', { class: 'md-slot' });
  private glass: HTMLElement;
  private track = h('div', { class: 'md-track' });
  private left = h('span', { class: 'md-end l' });
  private right = h('span', { class: 'md-end r' });
  private beams = h('div', { class: 'md-beams', attrs: { 'aria-hidden': 'true' } });
  private pins = h('div', { class: 'md-pins', attrs: { 'aria-hidden': 'true' } });
  private needle: HTMLElement;
  private tag = h('b', { class: 'md-tag' });
  private zones = h('div', { class: 'md-zones' });
  private lane: HTMLElement;
  private shutterText = h('span', { class: 'md-shut-text' });
  private hint = h('div', { class: 'md-hint', attrs: { hidden: '' } });
  private knobs: HTMLButtonElement[];
  private value = 50;
  private placed = false;
  private live = false;
  private dragging = false;
  private hold: ReturnType<typeof setTimeout> | null = null;
  private calm: ReturnType<typeof setTimeout> | null = null;
  private pinSig = '';
  private targetSig = '';
  /** The player moved the needle; `final` = finger up. */
  onChange: ((v: number, final: boolean) => void) | null = null;

  constructor() {
    const ticks = svgEl('svg', { class: 'md-ticks', viewBox: '0 0 100 10', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    for (let i = 0; i <= 50; i++) {
      const long = i % 5 === 0;
      ticks.append(svgEl('line', { x1: i * 2, x2: i * 2, y1: long ? 0 : 5, y2: 10, 'vector-effect': 'non-scaling-stroke', 'stroke-width': i === 25 ? 3 : long ? 2 : 1 }));
    }
    this.needle = h('div', { class: 'md-carrier md-mine', attrs: { hidden: '' } }, h('i', { class: 'md-needle' }), this.tag);
    this.lane = h('div', { class: 'md-lane' }, this.zones, h('i', { class: 'md-shutter l' }), h('i', { class: 'md-shutter r' }), this.shutterText);
    this.track.append(this.beams, ticks, this.pins, this.lane, this.needle);
    this.glass = h('div', { class: 'md-glass', attrs: { role: 'slider', 'aria-valuemin': '0', 'aria-valuemax': '100', tabindex: '-1' } }, h('div', { class: 'md-ends' }, this.left, this.right), this.track, h('i', { class: 'md-static' }), this.hint);
    const knob = (d: number, side: string, label: string) => {
      const b = h('button', { class: `md-knob ${side}`, attrs: { type: 'button', 'aria-label': label, title: label } }, h('i', { class: 'md-cap' }), h('span', { class: 'md-arrow', text: d < 0 ? '‹' : '›' }));
      b.addEventListener('pointerdown', (e) => {
        if (!this.live || e.button > 0) return;
        this.nudge(d, false);
        const again = () => {
          this.nudge(d, false);
          this.hold = setTimeout(again, 80);
        };
        this.stopHold();
        this.hold = setTimeout(again, 380);
      });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => this.hold && (this.stopHold(), this.nudge(0, true)));
      // Keyboard and assistive tech: a click without a pointer.
      b.addEventListener('click', (e) => (e as MouseEvent).detail === 0 && this.live && this.nudge(d, true));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      return b;
    };
    this.knobs = [knob(-1, 'l', 'A little to the left'), knob(1, 'r', 'A little to the right')];
    this.el = h('div', { class: 'md-radio' }, this.glass, this.knobs[0], this.slot, this.knobs[1]);
    this.glass.addEventListener('pointerdown', this.down);
    this.glass.addEventListener('pointermove', this.move);
    this.glass.addEventListener('pointerup', this.up);
    this.glass.addEventListener('pointercancel', this.up);
    document.addEventListener('keydown', this.key);
    this.setKnobs();
  }

  // ---- input ----------------------------------------------------------------------------------

  private at(e: PointerEvent): number {
    const r = this.track.getBoundingClientRect();
    return clamp(Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * 100));
  }
  private down = (e: PointerEvent): void => {
    if (!this.live || e.button > 0) return;
    this.dragging = true;
    try {
      this.glass.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic event */
    }
    e.preventDefault();
    this.glass.focus({ preventScroll: true });
    this.move1(this.at(e), false);
  };
  private move = (e: PointerEvent): void => {
    if (!this.dragging) return;
    const v = this.at(e);
    if (v !== this.value) this.move1(v, false);
  };
  private up = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.dragging = false;
    // A cancelled touch has no useful position: keep the last one.
    if (this.live) this.move1(e.type === 'pointerup' ? this.at(e) : this.value, true);
  };
  private key = (e: KeyboardEvent): void => {
    if (!this.live || e.altKey || e.ctrlKey || e.metaKey || document.documentElement.classList.contains('modal-open')) return;
    const f = document.activeElement;
    if (f instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) || f.isContentEditable)) return;
    const step = e.shiftKey ? 5 : 1;
    const to: Record<string, number> = { ArrowLeft: this.value - step, ArrowDown: this.value - step, ArrowRight: this.value + step, ArrowUp: this.value + step, Home: 0, End: 100 };
    if (!(e.key in to)) return;
    e.preventDefault();
    this.move1(clamp(to[e.key]!), true);
  };

  private move1(v: number, final: boolean): void {
    this.setNeedle(v, true);
    this.el.classList.add('tuning');
    if (this.calm) clearTimeout(this.calm);
    this.calm = setTimeout(() => this.el.classList.remove('tuning'), 220);
    this.onChange?.(v, final);
  }
  private nudge(d: number, final: boolean): void {
    if (this.live) this.move1(clamp(this.value + d), final);
  }
  private stopHold(): void {
    if (this.hold) clearTimeout(this.hold);
    this.hold = null;
  }

  // ---- state ----------------------------------------------------------------------------------

  setEnds(l: string, r: string): void {
    if (this.left.textContent === l && this.right.textContent === r) return;
    this.left.textContent = l;
    this.right.textContent = r;
    this.glass.setAttribute('aria-label', `Tuner from ${l} to ${r}`);
  }

  get current(): number {
    return this.value;
  }

  setLive(on: boolean): void {
    if (this.live !== on) {
      this.live = on;
      this.el.classList.toggle('live', on);
      this.glass.setAttribute('tabindex', on ? '0' : '-1');
      if (!on) {
        this.stopHold();
        this.dragging = false;
      }
    }
    for (const k of this.knobs) k.disabled = !on;
    this.hint.hidden = !on || this.placed;
  }

  /** The red needle. null = away. `placed` false = parked in the middle: hollow and grey, it does not count yet. */
  setNeedle(v: number | null, placed = true, tag = ''): void {
    this.needle.hidden = v === null;
    this.placed = placed && v !== null;
    if (v !== null) this.value = v;
    this.needle.classList.toggle('parked', !placed);
    this.needle.style.transform = `translateX(${this.value}%)`;
    this.tag.textContent = tag;
    this.tag.hidden = !tag;
    this.tag.classList.toggle('flip', this.value > 80);
    this.glass.setAttribute('aria-valuenow', String(this.value));
    this.glass.setAttribute('aria-valuetext', placed ? `${this.value} out of 100 towards ${this.right.textContent}` : 'Not tuned yet');
    this.hint.hidden = !this.live || this.placed;
    this.setKnobs();
  }

  setHint(text: string): void {
    if (this.hint.textContent !== text) this.hint.textContent = text;
  }

  private setKnobs(): void {
    this.el.style.setProperty('--turn', `${(this.value - 50) * 5}deg`);
  }

  /** The station with its 4 / 3 / 2 bands (null = shutter closed). `delayMs`: when the shutter starts to slide. */
  setTarget(t: number | null, opts: { delayMs?: number; closed?: string } = {}): void {
    const sig = `${t}`;
    this.shutterText.textContent = t === null ? (opts.closed ?? 'Hidden station') : '';
    if (sig === this.targetSig) return;
    this.targetSig = sig;
    this.el.style.setProperty('--open', `${opts.delayMs ?? 0}ms`);
    // Restart the slide: a transition that is still waiting would keep its old delay.
    this.lane.classList.remove('open');
    void this.lane.offsetWidth;
    this.lane.classList.toggle('open', t !== null);
    this.beams.classList.toggle('on', t !== null);
    this.zones.replaceChildren();
    this.beams.replaceChildren();
    if (t === null) return;
    const spans: [number, number, number][] = [[2, t - 14.5, t - 9.5], [3, t - 9.5, t - 4.5], [4, t - 4.5, t + 4.5], [3, t + 4.5, t + 9.5], [2, t + 9.5, t + 14.5]];
    for (const [pts, a0, b0] of spans) {
      const a = clamp(a0);
      const b = clamp(b0);
      if (b <= a) continue;
      const mk = (cls: string, text = '') => {
        const z = h('i', { class: `${cls} z${pts}`, text });
        z.style.left = `${a}%`;
        z.style.width = `${b - a}%`;
        return z;
      };
      this.zones.append(mk('md-zone', b - a >= 3.4 ? String(pts) : ''));
      this.beams.append(mk('md-beam'));
    }
  }

  /** Everyone's needles. `overMs`: they drop in one by one within this time (0 = just there). */
  setPins(list: Pin[], overMs = 0): void {
    const sig = JSON.stringify(list);
    if (sig === this.pinSig) return;
    this.pinSig = sig;
    this.el.classList.toggle('pinned', list.length > 0);
    this.pins.replaceChildren();
    if (list.length > CROWD) return this.setCrowd(list, overMs);
    // Flags close to each other go to different rows.
    const small = list.length > 6;
    const gap = small ? 7 : 9;
    const rows: number[] = [];
    const sorted = list.map((p, i) => ({ p, i })).sort((a, b) => a.p.v - b.p.v || a.i - b.i);
    const maxRows = small ? 5 : 3;
    sorted.forEach(({ p }, k) => {
      let row = rows.findIndex((last) => p.v - last >= gap);
      if (row < 0) row = rows.length < maxRows ? rows.length : rows.indexOf(Math.min(...rows));
      rows[row] = p.v;
      const flag = h('b', { class: 'md-flag', text: p.text });
      flag.style.background = p.color;
      const pin = h('div', { class: 'md-pin' }, h('i', { class: 'md-stem' }), flag);
      pin.style.setProperty('--row', String(row));
      pin.style.setProperty('--d', `${Math.round((k / Math.max(1, sorted.length)) * overMs)}ms`);
      const c = h('div', { class: `md-carrier${overMs ? ' drop' : ''}` }, pin);
      c.style.transform = `translateX(${p.v}%)`;
      this.pins.append(c);
    });
    this.pins.classList.toggle('small', small);
  }

  private setCrowd(list: Pin[], overMs: number): void {
    const n = 100 / BIN;
    const bins = Array<number>(n).fill(0);
    for (const p of list) bins[Math.min(n - 1, Math.floor(p.v / BIN))]! += 1;
    const top = Math.max(...bins);
    bins.forEach((c, i) => {
      if (!c) return;
      const bar = h('i', { class: `md-bar${overMs ? ' drop' : ''}` });
      bar.style.left = `${i * BIN}%`;
      bar.style.width = `${BIN}%`;
      bar.style.height = `${Math.max(8, (c / top) * 74)}%`;
      bar.style.setProperty('--d', `${Math.round((i / n) * overMs)}ms`);
      this.pins.append(bar);
    });
  }

  /** Burst of static over the glass that clears after `ms` (0 = none). */
  setStatic(ms: number): void {
    this.el.classList.toggle('clearing', ms > 0);
    if (ms > 0) this.el.style.setProperty('--clear', `${ms}ms`);
  }

  destroy(): void {
    this.stopHold();
    if (this.calm) clearTimeout(this.calm);
    document.removeEventListener('keydown', this.key);
    this.onChange = null;
    this.el.remove();
  }
}
