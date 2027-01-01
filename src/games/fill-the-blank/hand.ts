/**
 * The pile of cuttings: a row to swipe through (two rows where there is room), with arrows and a mark per cutting, so
 * every one can be reached by touch, mouse and keyboard and it is clear how many there are.
 */
import { h } from '../../ui/dom';
import { ANSWERS } from './answers';
import { mark } from './art';

/** A cutting in the headline: one from the hand, or the n-th written one. */
export type Cut = { id: number } | { own: number };
export const sameCut = (a: Cut | null, b: Cut | null): boolean => !!a && !!b && ('id' in a ? 'id' in b && a.id === b.id : 'own' in b && a.own === b.own);

export interface HandState {
  ids: number[];
  /** What is written on each written cutting that is left ('' = still empty). */
  own: string[];
  /** The match gives written cuttings, but mine are used up. */
  usedUp: boolean;
  /** Cuttings in the headline, by blank. */
  slots: (Cut | null)[];
  canTrade: boolean;
}

export class Hand {
  readonly el: HTMLElement;
  private row = h('div', { class: 'fb-row-cuts', attrs: { role: 'group', 'aria-label': 'Your cuttings' } });
  private dots = h('span', { class: 'fb-dots', attrs: { 'aria-hidden': 'true' } });
  private prev: HTMLButtonElement;
  private next: HTMLButtonElement;
  private trade: HTMLButtonElement;
  private cards: { cut: Cut | null; el: HTMLElement }[] = [];
  private key = '';
  private ro: ResizeObserver;

  constructor(private on: { pick: (c: Cut, el: HTMLElement) => void; trade: () => void }) {
    const arrow = (dir: -1 | 1) => {
      const b = h('button', { class: 'fb-arrow', attrs: { type: 'button', 'aria-label': dir < 0 ? 'Earlier cuttings' : 'More cuttings' }, on: { click: () => this.page(dir) } }, mark(dir < 0 ? 'left' : 'right'));
      return b;
    };
    this.prev = arrow(-1);
    this.next = arrow(1);
    this.trade = h('button', { class: 'btn fb-trade', text: 'Swap all 7', attrs: { type: 'button' }, on: { click: () => this.on.trade() } });
    this.el = h('div', { class: 'fb-hand' }, this.row, h('div', { class: 'fb-nav' }, this.prev, this.dots, this.next, this.trade));
    this.row.addEventListener('scroll', () => this.sync(), { passive: true });
    this.row.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || this.row.scrollWidth <= this.row.clientWidth + 2) return;
        e.preventDefault();
        this.row.scrollLeft += e.deltaY;
      },
      { passive: false },
    );
    this.row.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const at = this.cards.findIndex((c) => c.el === document.activeElement);
      const to = this.cards[at + d]?.el;
      if (!d || at < 0 || !to) return;
      e.preventDefault();
      to.focus();
    });
    this.ro = new ResizeObserver(() => this.sync());
    this.ro.observe(this.row);
  }

  update(s: HandState): void {
    const key = JSON.stringify([s.ids, s.own.length, s.usedUp]);
    if (key !== this.key) {
      this.key = key;
      this.cards = s.ids.map((id, i) => {
        const cut = { id };
        const el: HTMLButtonElement = h('button', { class: `fb-card v${id % 5}`, attrs: { type: 'button' }, on: { click: () => this.on.pick(cut, el) } }, h('span', { class: 'fb-paper' }, h('span', { text: ANSWERS[id] ?? '?' })));
        el.style.setProperty('--d', `${i * 45}ms`);
        return { cut, el };
      });
      s.own.forEach((_, i) => {
        const cut = { own: i };
        const el: HTMLButtonElement = h('button', { class: 'fb-card own', attrs: { type: 'button' }, on: { click: () => this.on.pick(cut, el) } }, h('span', { class: 'fb-paper' }, h('small'), h('span')));
        this.cards.push({ cut, el });
      });
      if (s.usedUp) this.cards.push({ cut: null, el: h('div', { class: 'fb-card own used' }, h('span', { class: 'fb-paper' }, h('small', { text: 'Your own words' }), h('span', { text: 'Used up for this match' }))) });
      this.row.replaceChildren(...this.cards.map((c) => c.el));
      this.dots.replaceChildren(...this.cards.map(() => h('i')));
      this.row.scrollLeft = 0;
    }
    for (const c of this.cards) {
      if (!c.cut) continue;
      const at = s.slots.findIndex((x) => sameCut(x, c.cut));
      c.el.classList.toggle('on', at >= 0);
      c.el.setAttribute('aria-pressed', String(at >= 0));
      c.el.querySelector('.fb-n')?.remove();
      if (at >= 0) c.el.append(s.slots.length > 1 ? h('b', { class: 'fb-n', text: String(at + 1) }) : h('b', { class: 'fb-n' }, mark('check')));
      if ('own' in c.cut) {
        const text = s.own[c.cut.own]!;
        const [small, big] = c.el.firstElementChild!.children as unknown as [HTMLElement, HTMLElement];
        small.textContent = s.own.length === 1 ? 'Once per match' : `${s.own.length} left this match`;
        big.textContent = text || 'Write your own words';
      }
    }
    this.trade.hidden = !s.canTrade;
    this.sync();
  }

  private page(dir: -1 | 1): void {
    const w = (this.cards[0]?.el.offsetWidth ?? 150) + 10;
    this.row.scrollBy({ left: dir * Math.max(w, Math.floor(this.row.clientWidth / w) * w), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  /** Arrows and marks follow the scroll position. */
  private sync(): void {
    const { scrollLeft, clientWidth, scrollWidth } = this.row;
    const all = scrollWidth <= clientWidth + 4;
    this.el.classList.toggle('all', all);
    this.prev.disabled = scrollLeft < 6;
    this.next.disabled = scrollLeft + clientWidth > scrollWidth - 6;
    this.el.classList.toggle('more', !this.next.disabled);
    this.cards.forEach((c, i) => {
      const mid = c.el.offsetLeft - this.row.offsetLeft + c.el.offsetWidth / 2 - scrollLeft;
      const dot = this.dots.children[i];
      dot?.classList.toggle('in', mid > 0 && mid < clientWidth);
      dot?.classList.toggle('on', c.el.classList.contains('on'));
    });
  }

  destroy(): void {
    this.ro.disconnect();
  }
}
