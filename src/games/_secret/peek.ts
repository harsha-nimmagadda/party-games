/** A card that is open only while it is held down. */
import { h } from '../../ui/dom';

export interface PeekOpts {
  /** What a screen reader says for the closed card. Never put the secret here. */
  label: string;
  /** The closed side: the same for every role. */
  cover: () => Node;
  /** The secret side. Built when the card opens and thrown away when it closes. */
  face: () => Node;
  /** First look since the last reset(). */
  onLook?: () => void;
  /** Every opening and closing, e.g. for a sound that is the same for every role. */
  onToggle?: (open: boolean) => void;
}

/** Activated without holding (a screen reader or switch "click" has no press and release): closes by itself. */
const CLICK_MS = 4000;

export class PeekCard {
  readonly el: HTMLButtonElement;
  private front = h('span', { class: 'sx-peek-face', attrs: { role: 'status', hidden: '' } });
  private key: string | null = null;
  private isOpen = false;
  private hasLooked = false;
  /** When a press last ended: the click that follows it is not a new request. */
  private releasedAt = -1e9;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private opts: PeekOpts) {
    this.el = h('button', { class: 'sx-peek', attrs: { type: 'button', 'aria-label': opts.label, 'aria-expanded': 'false', draggable: 'false' } }, h('span', { class: 'sx-peek-cover' }, opts.cover()), this.front);
    this.el.addEventListener('pointerdown', this.down);
    this.el.addEventListener('keydown', this.keyDown);
    this.el.addEventListener('click', this.click);
    this.el.addEventListener('contextmenu', this.block);
    // On the window, so that letting go anywhere, or losing the page, always closes the card.
    for (const ev of ['pointerup', 'pointercancel', 'blur', 'pagehide'] as const) window.addEventListener(ev, this.release);
    window.addEventListener('keyup', this.keyUp);
    document.addEventListener('visibilitychange', this.release);
  }

  get open(): boolean {
    return this.isOpen;
  }

  get looked(): boolean {
    return this.hasLooked;
  }

  /** Call on every update. A new key (next round, next person at the phone) closes the card and forgets the look. */
  reset(key: string): void {
    if (key === this.key) return;
    this.key = key;
    this.hasLooked = false;
    this.close();
  }

  close(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.isOpen) return;
    this.isOpen = false;
    this.front.hidden = true;
    this.front.replaceChildren();
    this.el.classList.remove('open');
    this.el.setAttribute('aria-expanded', 'false');
    this.opts.onToggle?.(false);
  }

  destroy(): void {
    this.close();
    for (const ev of ['pointerup', 'pointercancel', 'blur', 'pagehide'] as const) window.removeEventListener(ev, this.release);
    window.removeEventListener('keyup', this.keyUp);
    document.removeEventListener('visibilitychange', this.release);
  }

  private show(): void {
    if (this.isOpen || this.el.disabled) return;
    this.isOpen = true;
    this.front.replaceChildren(this.opts.face());
    this.front.hidden = false;
    this.el.classList.add('open');
    this.el.setAttribute('aria-expanded', 'true');
    this.opts.onToggle?.(true);
    if (this.hasLooked) return;
    this.hasLooked = true;
    this.opts.onLook?.();
  }

  private down = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.show();
  };
  private release = (e: Event): void => {
    if (e.type === 'pointerup' && this.isOpen) this.releasedAt = performance.now();
    this.close();
  };
  private keyDown = (e: KeyboardEvent): void => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault(); // no click, no page scroll
    if (!e.repeat) this.show();
  };
  private keyUp = (e: KeyboardEvent): void => {
    if (e.key === ' ' || e.key === 'Enter') this.close();
  };
  private click = (): void => {
    if (performance.now() - this.releasedAt < 500) return;
    if (this.isOpen) return this.close();
    this.show();
    this.timer = setTimeout(() => this.close(), CLICK_MS);
  };
  private block = (e: Event): void => e.preventDefault();
}
