/**
 * The Mind Dial semi-circle: a persistent SVG (built once) with an optional draggable needle, the target bands
 * (2 / 3 / 4 points) and revealed needles. Only CSS transitions animate (transform / opacity); no rAF loop.
 */
import { svgEl } from '../../ui/dom';

const W = 300;
const H = 178;
const CX = 150;
const CY = 152;
const R_OUT = 140;
const R_IN = 78;
let uid = 0;

const ang = (p: number): number => Math.PI * (1 - p / 100);
const pt = (p: number, r: number): [number, number] => [CX + r * Math.cos(ang(p)), CY - r * Math.sin(ang(p))];
const f = (n: number): string => n.toFixed(2);

/** Annular sector between positions p0..p1 (0..100), radii r1..r2. */
function sector(p0: number, p1: number, r1: number, r2: number): string {
  const a = Math.max(0, Math.min(100, p0));
  const b = Math.max(0, Math.min(100, p1));
  const [x1, y1] = pt(a, r2);
  const [x2, y2] = pt(b, r2);
  const [x3, y3] = pt(b, r1);
  const [x4, y4] = pt(a, r1);
  return `M${f(x1)} ${f(y1)} A${r2} ${r2} 0 0 1 ${f(x2)} ${f(y2)} L${f(x3)} ${f(y3)} A${r1} ${r1} 0 0 0 ${f(x4)} ${f(y4)}Z`;
}

const rot = (p: number): string => `rotate(${f(((p - 50) / 100) * 180)}deg)`;

export interface NeedleSpec {
  v: number;
  color: string;
  /** Draw bigger (e.g. the team dial). */
  big?: boolean;
}

export class Dial {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private bands: SVGGElement;
  private needles: SVGGElement;
  private mine: SVGGElement;
  private ghost: SVGGElement;
  private value: number | null = null;
  private interactive = false;
  private dragging = false;
  /** Called while dragging (final = false) and on release (final = true). */
  onChange: ((v: number, final: boolean) => void) | null = null;

  constructor() {
    const id = `mdg${++uid}`;
    this.svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'md-dial-svg', role: 'slider', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Dial', tabindex: -1 });
    const grad = svgEl('linearGradient', { id, x1: 0, x2: 1, y1: 0, y2: 0 });
    for (const [o, c] of [['0', '#2de2e6'], ['0.5', '#a98bff'], ['1', '#ff4fa3']] as const) grad.append(svgEl('stop', { offset: o, 'stop-color': c }));
    const defs = svgEl('defs', {}, grad);
    const track = svgEl('path', { d: sector(0, 100, R_IN, R_OUT), fill: `url(#${id})`, class: 'md-track' });
    const rim = svgEl('path', { d: sector(0, 100, R_IN, R_OUT), class: 'md-rim', fill: 'none' });
    this.bands = svgEl('g', { class: 'md-bands' });
    this.needles = svgEl('g', { class: 'md-needles' });
    this.ghost = svgEl('g', { class: 'md-ghost' }, svgEl('line', { x1: CX, y1: CY, x2: CX, y2: CY - 126, class: 'md-ghost-line' }), svgEl('circle', { cx: CX, cy: CY - 126, r: 5, class: 'md-ghost-dot' }));
    this.mine = svgEl(
      'g',
      { class: 'md-mine' },
      svgEl('line', { x1: CX, y1: CY, x2: CX, y2: CY - 132, class: 'md-mine-line' }),
      svgEl('circle', { cx: CX, cy: CY - 132, r: 13, class: 'md-mine-knob' }),
    );
    const hub = svgEl('circle', { cx: CX, cy: CY, r: 16, class: 'md-hub' });
    this.svg.append(defs, track, this.bands, rim, this.needles, this.ghost, this.mine, hub);
    this.mine.style.display = 'none';
    this.ghost.style.display = 'none';
    this.el = document.createElement('div');
    this.el.className = 'md-dial';
    this.el.append(this.svg);
    this.svg.addEventListener('pointerdown', this.down);
    this.svg.addEventListener('pointermove', this.move);
    this.svg.addEventListener('pointerup', this.up);
    this.svg.addEventListener('pointercancel', this.up);
    this.svg.addEventListener('keydown', this.key);
  }

  private fromEvent(e: PointerEvent): number {
    const r = this.svg.getBoundingClientRect();
    const k = r.width / W;
    const dx = e.clientX - (r.left + CX * k);
    const dy = e.clientY - (r.top + CY * k);
    let a = Math.atan2(-dy, dx); // up = +
    if (a < 0) a = dx < 0 ? Math.PI : 0;
    return Math.round(((Math.PI - a) / Math.PI) * 100);
  }

  private down = (e: PointerEvent): void => {
    if (!this.interactive) return;
    this.dragging = true;
    try {
      this.svg.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
    this.set(this.fromEvent(e), false);
  };
  private move = (e: PointerEvent): void => {
    if (this.dragging) this.set(this.fromEvent(e), false);
  };
  private up = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.dragging = false;
    this.set(this.fromEvent(e), true);
  };
  private key = (e: KeyboardEvent): void => {
    if (!this.interactive) return;
    const step = e.shiftKey ? 5 : 1;
    const d = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : 0;
    if (!d) return;
    e.preventDefault();
    this.set(Math.max(0, Math.min(100, (this.value ?? 50) + d)), true);
  };

  private set(v: number, final: boolean): void {
    this.setValue(v);
    this.onChange?.(v, final);
  }

  /** Nudge by `d` units (the +/- buttons). */
  nudge(d: number): void {
    this.set(Math.max(0, Math.min(100, (this.value ?? 50) + d)), true);
  }

  get current(): number | null {
    return this.value;
  }

  setInteractive(on: boolean): void {
    this.interactive = on;
    this.el.classList.toggle('live', on);
    this.svg.setAttribute('tabindex', on ? '0' : '-1');
  }

  /** The player's own needle (null hides it). */
  setValue(v: number | null): void {
    this.value = v;
    this.mine.style.display = v === null ? 'none' : '';
    if (v !== null) {
      this.mine.style.transform = rot(v);
      this.svg.setAttribute('aria-valuenow', String(v));
    }
  }

  /** Dim marker used for the locked-in value of a dial that can no longer move. */
  setLocked(on: boolean): void {
    this.el.classList.toggle('locked', on);
  }

  /** Target bands (null hides). `animate` fades them in. */
  setTarget(t: number | null, animate = false, showAll = true): void {
    this.bands.replaceChildren();
    this.bands.classList.toggle('pop', animate);
    if (t === null) return;
    const zones: [number, string][] = [[14, 'z2'], [9, 'z3'], [4, 'z4']];
    for (const [w, cls] of zones) {
      if (!showAll && w !== 4) continue;
      const p = svgEl('path', { d: sector(t - w - 0.5, t + w + 0.5, R_IN, R_OUT), class: `md-band ${cls}` });
      this.bands.append(p);
    }
    const [x1, y1] = pt(t, R_IN - 4);
    const [x2, y2] = pt(t, R_OUT + 4);
    this.bands.append(svgEl('line', { x1: f(x1), y1: f(y1), x2: f(x2), y2: f(y2), class: 'md-target-line' }));
  }

  /** Revealed needles (from the centre). Swing from the middle to their place with a CSS transition. */
  setNeedles(list: NeedleSpec[], animate = false): void {
    this.needles.replaceChildren();
    const many = list.length > 20;
    const els: [SVGGElement, number][] = [];
    list.forEach((nd, i) => {
      const len = nd.big ? 128 : many ? 118 + (i % 3) * 6 : 118;
      const g = svgEl('g', { class: `md-needle${nd.big ? ' big' : ''}` }, svgEl('line', { x1: CX, y1: CY, x2: CX, y2: CY - len, stroke: nd.color, 'stroke-width': nd.big ? 6 : many ? 1.5 : 3, 'stroke-linecap': 'round', class: 'md-nl' }));
      if (!many) g.append(svgEl('circle', { cx: CX, cy: CY - len, r: nd.big ? 9 : 6, fill: nd.color, class: 'md-nd' }));
      g.style.transition = animate ? `transform .9s cubic-bezier(.2,1.3,.4,1) ${Math.min(i, 24) * 55}ms` : 'none';
      g.style.transform = animate ? 'rotate(0deg)' : rot(nd.v);
      this.needles.append(g);
      els.push([g, nd.v]);
    });
    if (animate) requestAnimationFrame(() => requestAnimationFrame(() => els.forEach(([g, v]) => (g.style.transform = rot(v)))));
  }

  /** A faint non-interactive marker (e.g. the team's dial while others bet). */
  setGhost(v: number | null, color = '#fff'): void {
    this.ghost.style.display = v === null ? 'none' : '';
    if (v !== null) {
      this.ghost.style.transform = rot(v);
      this.ghost.style.setProperty('--gc', color);
    }
  }

  destroy(): void {
    this.svg.removeEventListener('pointerdown', this.down);
    this.svg.removeEventListener('pointermove', this.move);
    this.svg.removeEventListener('pointerup', this.up);
    this.svg.removeEventListener('pointercancel', this.up);
    this.svg.removeEventListener('keydown', this.key);
    this.el.remove();
  }
}
