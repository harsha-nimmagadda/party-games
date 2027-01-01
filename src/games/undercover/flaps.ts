/** One row of split flaps. It clatters through other places and stops on the text it was given. */
import { h } from '../../ui/dom';
import { LOCATIONS, NAME_MAX } from './locations';

const STEP_MS = 85;
const reduced = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class FlapLine {
  readonly el: HTMLElement;
  private cells: HTMLElement[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private width = NAME_MAX) {
    for (let i = 0; i < width; i++) this.cells.push(h('i', { class: 'uc-cell', text: ' ' }));
    this.el = h('div', { class: 'uc-flaps', attrs: { role: 'img', 'aria-label': '' } }, ...this.cells);
  }

  private layout(text: string): string[] {
    const t = text.toUpperCase().slice(0, this.width);
    const pad = Math.floor((this.width - t.length) / 2);
    return [...(' '.repeat(pad) + t).padEnd(this.width)];
  }

  private write(i: number, c: string): void {
    const el = this.cells[i]!;
    if (el.textContent === c) return;
    el.textContent = c;
    el.classList.toggle('turn');
    el.classList.toggle('turn2', !el.classList.contains('turn'));
  }

  /** Show at once. */
  set(text: string, label = text): void {
    this.stop();
    this.el.setAttribute('aria-label', label);
    this.layout(text).forEach((c, i) => this.write(i, c));
  }

  /**
   * Turn through `steps` places, then settle from left to right. What turns past is picked at random from the whole list on this
   * device, so it says nothing about the real place.
   */
  spin(text: string, steps = 10, label = text): void {
    this.stop();
    if (reduced()) return this.set(text, label);
    this.el.setAttribute('aria-label', label);
    const end = this.layout(text);
    let k = 0;
    let from = this.layout('');
    this.timer = setInterval(() => {
      if (k % 2 === 0) from = this.layout(LOCATIONS[Math.floor(Math.random() * LOCATIONS.length)]!.name);
      const settled = k >= steps ? (k - steps + 1) * 3 : 0;
      for (let i = 0; i < this.width; i++) this.write(i, i < settled ? end[i]! : from[(i + k) % this.width]!);
      k++;
      if (settled >= this.width) this.stop();
    }, STEP_MS);
  }

  /** How long spin() takes. */
  spinMs(steps = 10): number {
    return reduced() ? 0 : (steps + Math.ceil(this.width / 3)) * STEP_MS;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
