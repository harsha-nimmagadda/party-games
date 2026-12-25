/**
 * The two moving props of the set:
 *  - PeekCard: the curtain in front of the actor's title card. It only opens while it is held (finger, mouse, Space or
 *    Enter) and the prompt is in the page only while it is open.
 *  - ReelClock: the acting clock as a reel of film running out, on top of the shared Countdown.
 */
import { Countdown } from '../../party/countdown';
import { h } from '../../ui/dom';
import { REEL } from './art';

const QUICK_MS = 260;

/** Tell the stylesheet how long the longest word is, so that it picks a size at which no word has to be split. */
export function sized(el: HTMLElement, text: string): HTMLElement {
  el.style.setProperty('--long', String(Math.max(1, ...text.split(/[\s-]+/).map((w) => w.length))));
  return el;
}

/** Font step for a title card: long sayings are set smaller. */
export const titleSize = (text: string): string => {
  const longest = Math.max(...text.split(/\s+/).map((w) => w.length));
  return text.length > 30 || longest > 13 ? 's' : text.length > 14 || longest > 10 ? 'm' : 'l';
};

export class PeekCard {
  readonly el: HTMLButtonElement;
  private title = h('span', { class: 'aio-peek-title' });
  private hint = h('span', { class: 'aio-peek-hint' });
  private text = '';
  private sub = '';
  private idle = '';
  private openedAt = 0;
  private open = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private onKeyDown = (e: KeyboardEvent) => this.key(e, true);
  private onKeyUp = (e: KeyboardEvent) => this.key(e, false);
  private onHide = () => this.close();

  constructor(private onPeek: () => void) {
    this.el = h(
      'button',
      { class: 'aio-peek', attrs: { type: 'button', 'aria-describedby': 'aio-peek-hint' } },
      h('span', { class: 'aio-peek-card' }, this.title),
      h('span', { class: 'aio-drape l', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'aio-drape r', attrs: { 'aria-hidden': 'true' } }),
      this.hint,
    );
    this.hint.id = 'aio-peek-hint';
    const b = this.el;
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      b.focus({ preventScroll: true });
      try {
        b.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is gone already */
      }
      this.show();
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'] as const) b.addEventListener(ev, () => this.close());
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    // Screen readers "click" without holding: show it for a moment.
    b.addEventListener('click', (e) => {
      if (e.detail !== 0 || this.open || performance.now() - this.openedAt < 700) return;
      this.show();
      this.timer = setTimeout(() => this.close(), 3000);
    });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onHide);
    document.addEventListener('visibilitychange', this.onHide);
    this.paint();
  }

  /** The card behind the curtain. A new card closes it. */
  set(text: string, sub: string, idle: string): void {
    if (text !== this.text) this.close();
    this.text = text;
    this.sub = sub;
    if (idle !== this.idle) {
      this.idle = idle;
      this.paint();
    }
  }

  /** Space anywhere on the page works too, unless another control has the focus. */
  private key(e: KeyboardEvent, down: boolean): void {
    if (e.key !== ' ' && !(e.key === 'Enter' && document.activeElement === this.el)) return;
    if (!this.el.isConnected || !this.el.offsetWidth) return;
    const f = document.activeElement;
    if (f !== this.el && f?.matches('button, input, textarea, select, a, summary, [tabindex]')) return;
    e.preventDefault();
    if (!down) this.close();
    else if (!e.repeat) this.show();
  }

  private show(): void {
    if (!this.text || this.open) return;
    this.stopTimer();
    this.open = true;
    this.openedAt = performance.now();
    this.title.className = `aio-peek-title ${titleSize(this.text)}`;
    this.title.replaceChildren(sized(h('b', { text: this.text }), this.text), h('small', { text: this.sub }));
    this.paint();
    this.onPeek();
  }

  close(): void {
    this.stopTimer();
    if (!this.open) return;
    this.open = false;
    this.title.replaceChildren();
    this.paint();
    if (performance.now() - this.openedAt < QUICK_MS) {
      this.hint.textContent = 'Keep holding to read it';
      this.timer = setTimeout(() => this.paint(), 1800);
    }
  }

  private stopTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private paint(): void {
    this.el.classList.toggle('open', this.open);
    this.hint.textContent = this.open ? 'Let go to hide it' : this.idle;
  }

  destroy(): void {
    this.close();
    this.stopTimer();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onHide);
    document.removeEventListener('visibilitychange', this.onHide);
  }
}

export class ReelClock {
  readonly el: HTMLElement;
  private cd = new Countdown();
  private num = h('span', { class: 'aio-reel-num' });
  private film: SVGElement;
  private timer: ReturnType<typeof setInterval> | null = null;
  private total = 1;

  constructor(onLow: () => void) {
    this.cd.lowSec = 10;
    this.cd.onLow = onLow;
    const art = h('span', { class: 'aio-reel-art', attrs: { 'aria-hidden': 'true' } });
    art.innerHTML = `<svg viewBox="0 0 100 100" focusable="false">${REEL}</svg>`; // fixed markup from art.ts
    this.film = art.querySelector('.film')!;
    this.el = h('div', { class: 'aio-reel', attrs: { role: 'timer', 'aria-label': 'Seconds left' } }, art, this.num);
    this.el.hidden = true;
  }

  /** `full`: what a whole reel stands for (after "Keep acting" the clock restarts with what was left). */
  sync(timer: { n: number; limitMs: number } | null, full: number, fast: boolean): void {
    this.cd.sync(timer ? timer.n : null, timer?.limitMs ?? 0);
    this.total = Math.max(1, full);
    this.el.hidden = !timer;
    this.el.classList.toggle('spin', !!timer && fast);
    if (timer && !this.timer) this.timer = setInterval(() => this.paint(), 250);
    if (!timer) this.stop();
    this.paint();
  }

  private paint(): void {
    const left = this.cd.left;
    const sec = Math.ceil(left / 1000);
    if (this.num.textContent !== String(sec)) this.num.textContent = String(sec);
    this.film.style.transform = `scale(${(0.6 + 0.4 * Math.min(1, left / this.total)).toFixed(4)})`;
    this.el.classList.toggle('low', sec <= 10);
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  destroy(): void {
    this.stop();
    this.cd.destroy();
  }
}
