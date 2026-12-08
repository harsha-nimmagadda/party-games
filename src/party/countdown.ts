/**
 * Countdown bar + seconds, driven by view fields. Views carry NO clock (the host's clock is not the guest's):
 * a timed phase puts its length and a counter in the public view, e.g. `{ limitMs: 60000, timer: 7 }`, and bumps the
 * counter whenever the timer (re)starts. The UI calls `sync(timer, limitMs)` on every update; when the counter
 * changes the bar restarts from full using the local clock. Accurate to network latency; someone who joins
 * mid-phase sees a full bar (acceptable). The engine's tick() decides when time is really up.
 *
 * Cheap: a 250 ms interval only while running (no requestAnimationFrame loop); the bar animates with a CSS transition.
 */
import { h } from '../ui/dom';

export class Countdown {
  readonly el: HTMLElement;
  private fill: HTMLElement;
  private text: HTMLElement;
  private key: string | number | null = null;
  private startedAt = 0;
  private limit = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSec = -1;
  /** Called once per second during the last `lowSec` seconds (e.g. play a tick sound). */
  onLow: ((secLeft: number) => void) | null = null;
  lowSec = 5;

  constructor() {
    this.fill = h('i', { class: 'pk-cd-fill' });
    this.text = h('span', { class: 'pk-cd-text' });
    this.el = h('div', { class: 'pk-cd', attrs: { role: 'timer', 'aria-live': 'off', hidden: '' } }, h('span', { class: 'pk-cd-bar' }, this.fill), this.text);
  }

  /**
   * `key`: the view's timer counter (null = no timer: hide). `limitMs`: the phase length.
   * `pausedLeftMs`: show a frozen bar with this much left (e.g. while a vote interrupts the clock).
   */
  sync(key: string | number | null, limitMs: number, pausedLeftMs?: number): void {
    if (key === null || limitMs <= 0) {
      this.stop();
      this.key = null;
      this.el.hidden = true;
      return;
    }
    this.el.hidden = false;
    if (pausedLeftMs !== undefined) {
      this.stop();
      this.key = `paused:${String(key)}`;
      this.limit = limitMs;
      this.render(Math.max(0, pausedLeftMs), false);
      this.el.classList.add('paused');
      return;
    }
    this.el.classList.remove('paused');
    if (key === this.key && this.limit === limitMs && this.timer) return;
    this.key = key;
    this.limit = limitMs;
    this.startedAt = performance.now();
    this.lastSec = -1;
    this.render(limitMs, false);
    this.stop();
    this.timer = setInterval(() => this.step(), 250);
    // Next frame: start the smooth CSS transition towards the next quarter second.
    this.step();
  }

  /** Milliseconds left by the local clock (0 when hidden or done). */
  get left(): number {
    if (this.key === null || !this.timer) return 0;
    return Math.max(0, this.limit - (performance.now() - this.startedAt));
  }

  private step(): void {
    const left = Math.max(0, this.limit - (performance.now() - this.startedAt));
    this.render(left, true);
    const sec = Math.ceil(left / 1000);
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      if (sec > 0 && sec <= this.lowSec) this.onLow?.(sec);
    }
    if (left <= 0) this.stop();
  }

  private render(left: number, smooth: boolean): void {
    const frac = this.limit > 0 ? left / this.limit : 0;
    this.fill.style.transition = smooth ? 'transform .25s linear' : 'none';
    this.fill.style.transform = `scaleX(${frac.toFixed(4)})`;
    const s = Math.ceil(left / 1000);
    this.text.textContent = s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
    this.el.classList.toggle('low', s <= this.lowSec && left > 0);
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  destroy(): void {
    this.stop();
    this.onLow = null;
  }
}
