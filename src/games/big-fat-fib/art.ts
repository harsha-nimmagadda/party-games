/** Drawn pieces of the museum: the brass plaque with the fact, the curator's stamp, the brass bell, and how people look. */
import { avatar } from '../../party/kit';
import { h } from '../../ui/dom';
import type { Seat } from '../types';
import { longestWord } from '../_reveal/reveal';
import { BLANK } from './questions';

export const face = (name: string, seat: Seat): HTMLElement => avatar(name, seat, 'sm');

function art(cls: string, box: string, inner: string): HTMLElement {
  const el = h('span', { class: cls, attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="${box}">${inner}</svg>`; // fixed markup from this file only
  return el;
}

/** The stamp in the curator's hand: turned wooden handle, brass collar, rubber foot. */
export const stampTool = (): HTMLElement =>
  art('bf-tool', '0 0 80 92', `<ellipse cx="40" cy="15" rx="15" ry="14" fill="#8a5429"/><ellipse cx="35" cy="10" rx="5" ry="4" fill="#b97a44"/><path d="M33 26h14l5 32H28z" fill="#7b4a24"/><path d="M36 28h3l-2 28h-4z" fill="#a4683a"/><rect x="24" y="56" width="32" height="8" rx="2" fill="#e6bf66"/><rect x="24" y="61" width="32" height="3" fill="#a87a2c"/><rect x="8" y="64" width="64" height="17" rx="3" fill="#5d3517"/><rect x="11" y="81" width="58" height="8" rx="2" fill="#2b2420"/>`);

export const bell = (): HTMLElement =>
  art('bf-bell', '0 0 64 64', `<path d="M32 6a5 5 0 0 1 5 5c9 2 14 9 14 19 0 9 2 12 6 15v4H7v-4c4-3 6-6 6-15 0-10 5-17 14-19a5 5 0 0 1 5-5z" fill="#e6bf66" stroke="#6b4a14" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 20c-4 4-4 12-4 18" fill="none" stroke="#fff3cf" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="54" r="5" fill="#a87a2c" stroke="#6b4a14" stroke-width="2.5"/>`);

/** TRUE / FIB as the stamp leaves it on the paper. */
export const print = (truth: boolean): HTMLElement => h('span', { class: `bf-print ${truth ? 't' : 'f'}`, text: truth ? 'TRUE' : 'FIB' });

/** The fact on brass. The blank is an empty label holder until `fill` slides the true answer in. */
export class Plaque {
  readonly el: HTMLElement;
  private top = h('small', { class: 'bf-plaque-top' });
  private main = h('p', { class: 'bf-plaque-main' });
  private sub = h('small', { class: 'bf-plaque-sub' });
  private key = '';

  constructor() {
    this.el = h('div', { class: 'bf-plaque' }, this.top, this.main, this.sub);
  }

  set(top: string, fact: string, sub = '', fill: string | null = null): void {
    const key = JSON.stringify([top, fact, sub, fill]);
    if (key === this.key) return;
    this.key = key;
    this.top.textContent = top;
    this.top.hidden = !top;
    this.sub.textContent = sub;
    this.sub.hidden = !sub;
    this.main.replaceChildren(...factNodes(fact, fill));
    this.main.style.setProperty('--long', String(longestWord(fact.replace(BLANK, fill ?? ''))));
    const len = fact.length + (fill?.length ?? 0);
    this.el.classList.toggle('long', len > 78);
    this.el.classList.toggle('short', len < 46);
  }
}

/** The fact as text with its blank, empty or filled. Text that touches the blank stays on its line. */
export function factNodes(fact: string, fill: string | null): (HTMLElement | Text)[] {
  const i = fact.indexOf(BLANK);
  if (i < 0) return [document.createTextNode(fact)];
  const a = fact.slice(0, i);
  const b = fact.slice(i + BLANK.length);
  const head = a.match(/\S*$/)![0];
  const tail = b.match(/^\S*/)![0];
  const blank = h('span', { class: `bf-blank${fill ? ' filled' : ''}`, text: fill ?? '' });
  if (!fill) blank.append(h('span', { class: 'bf-sr', text: 'blank' }));
  return [document.createTextNode(a.slice(0, a.length - head.length)), h('span', { class: fill ? '' : 'bf-keep' }, head, blank, tail), document.createTextNode(b.slice(tail.length))];
}
