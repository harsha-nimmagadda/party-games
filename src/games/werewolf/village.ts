/**
 * The village is the player list: one house per player with the name under it, a lit window while they live, lanterns at the
 * door for votes. Kept for the whole match and changed in place, so that windows can go out and lanterns can walk.
 */
import { h } from '../../ui/dom';
import type { PlayerInfo, Seat } from '../types';
import { art, house, LANTERN } from './art';

export interface HouseState {
  seat: Seat;
  lit: boolean;
  /** The window goes out now, in front of everybody. */
  dying?: boolean;
  /** One or two words under the name ("out", "Seer", "ready"). */
  tag?: string;
  /** Lanterns at the door. */
  lanterns?: number;
  /** What the lanterns mean, for screen readers ("2 accuse"). */
  lanternText?: string;
  tap?: boolean;
  on?: boolean;
  me?: boolean;
  /** Not part of this choice. */
  dim?: boolean;
}

const MAX_LANTERNS = 5;
const longest = (name: string): number => Math.max(1, ...name.split(/\s+/).map((w) => Array.from(w).length));

interface House {
  el: HTMLButtonElement;
  tag: HTMLElement;
  door: HTMLElement;
  lanterns: number;
}

export class Village {
  readonly el = h('div', { class: 'ww-village', attrs: { role: 'group' } });
  onTap: (s: Seat) => void = () => undefined;
  private houses = new Map<Seat, House>();
  private order = '';

  constructor(private players: readonly PlayerInfo[]) {
    const n = players.length;
    this.el.classList.toggle('many', n > 9);
    const long = Math.max(4, ...players.map((p) => longest(p.name)));
    this.el.style.setProperty('--long', String(long));
  }

  update(label: string, states: HouseState[], walk = false): void {
    this.el.setAttribute('aria-label', label);
    const order = states.map((s) => s.seat).join();
    for (const st of states) this.paint(st, walk);
    if (order === this.order) return;
    this.order = order;
    this.el.replaceChildren(...states.map((s) => this.houses.get(s.seat)!.el));
  }

  /** Bring a house into view (it may be below the fold in a large village). */
  show(s: Seat): void {
    this.houses.get(s)?.el.scrollIntoView?.({ block: 'nearest' });
  }

  private build(s: Seat): House {
    const name = this.players[s]?.name ?? '?';
    const tag = h('small', { class: 'ww-tag' });
    const door = h('span', { class: 'ww-lanterns', attrs: { 'aria-hidden': 'true' } });
    const el = h('button', { class: 'ww-house', attrs: { type: 'button' }, on: { click: () => this.onTap(s) } }, h('span', { class: 'ww-plot' }, art('ww-hut', house(s)), door), h('b', { text: name }), tag);
    el.style.setProperty('--w', String(longest(name)));
    const made = { el, tag, door, lanterns: 0 };
    this.houses.set(s, made);
    return made;
  }

  private paint(st: HouseState, walk: boolean): void {
    const x = this.houses.get(st.seat) ?? this.build(st.seat);
    const c = x.el.classList;
    c.toggle('lit', st.lit);
    c.toggle('dying', !!st.dying);
    c.toggle('on', !!st.on);
    c.toggle('me', !!st.me);
    c.toggle('dim', !!st.dim);
    c.toggle('tap', !!st.tap);
    x.el.disabled = !st.tap;
    if (st.tap) x.el.setAttribute('aria-pressed', String(!!st.on));
    else x.el.removeAttribute('aria-pressed');
    const tag = [st.me ? 'you' : '', st.tag ?? ''].filter(Boolean).join(', ');
    if (x.tag.textContent !== tag) x.tag.textContent = tag;
    const name = this.players[st.seat]?.name ?? '?';
    x.el.setAttribute('aria-label', [name, st.lit ? '' : 'no longer alive', tag, st.lanternText ?? ''].filter(Boolean).join(', '));
    const n = st.lanterns ?? 0;
    if (n === x.lanterns) return;
    x.lanterns = n;
    x.door.replaceChildren(
      ...Array.from({ length: n > MAX_LANTERNS ? 2 : n }, (_, i) => {
        const l = art(`ww-lantern${walk ? ' walk' : ''}`, LANTERN);
        l.style.setProperty('--i', String(i));
        l.style.setProperty('--from', `${(i % 2 ? 1 : -1) * (46 + i * 14)}px`);
        return l;
      }),
      ...(n > MAX_LANTERNS ? [h('b', { text: `×${n}` })] : []),
    );
  }
}
