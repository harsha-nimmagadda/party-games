/**
 * The departures board with every place: three platforms of twelve. One platform at a time on phones, all three side by side
 * on big screens (the stylesheet decides). Crossed-off places are notes for this player only: they never leave this device.
 */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import type { Seat } from '../types';
import { LOCATIONS, PER_PLATFORM, PLATFORMS } from './locations';
import { play } from './sounds';

/** read: only a list. mark: a tap crosses a place off. pick: a tap chooses a place. */
export type BoardMode = 'read' | 'mark' | 'pick';

const storeKey = (seat: Seat): string => `pg.undercover.marks.${seat}`;

/** Crossed-off places of one player in one round. Anything from another match or round is forgotten. */
export function loadMarks(match: string, round: number, seat: Seat): Set<number> {
  try {
    const x = JSON.parse(readStore(storeKey(seat)) ?? 'null') as { match?: unknown; round?: unknown; off?: unknown } | null;
    if (x && x.match === match && x.round === round && Array.isArray(x.off)) return new Set(x.off.filter((v): v is number => Number.isInteger(v) && v >= 0 && v < LOCATIONS.length));
  } catch {
    /* junk in the store: start empty */
  }
  return new Set();
}

export const saveMarks = (match: string, round: number, seat: Seat, off: ReadonlySet<number>): void => writeStore(storeKey(seat), JSON.stringify({ match, round, off: [...off] }));

export class PlacesBoard {
  readonly el: HTMLElement;
  /** A place was chosen (pick mode). */
  onPick: ((loc: number) => void) | null = null;
  private mode: BoardMode = 'read';
  private key = '';
  private owner: { match: string; round: number; seat: Seat } | null = null;
  private off = new Set<number>();
  private picked: number | null = null;
  private page = 0;
  private tiles: HTMLButtonElement[];
  private tabs: HTMLButtonElement[];
  private pages: HTMLElement[];

  constructor() {
    this.tiles = LOCATIONS.map((l, i) => h('button', { class: 'uc-place', attrs: { type: 'button' }, on: { click: () => this.tap(i) } }, h('span', { text: l.name })));
    this.tabs = PLATFORMS.map((_, i) => h('button', { class: 'uc-tab', attrs: { type: 'button' }, on: { click: () => this.show(i) } }));
    this.pages = PLATFORMS.map((p, i) => h('div', { class: 'uc-page', attrs: { role: 'group', 'aria-label': p } }, h('h4', { text: p }), h('div', { class: 'uc-places' }, ...this.tiles.slice(i * PER_PLATFORM, (i + 1) * PER_PLATFORM))));
    this.el = h('section', { class: 'uc-board', attrs: { 'aria-label': 'All places' } }, h('div', { class: 'uc-tabs', attrs: { role: 'group', 'aria-label': 'Platforms' } }, ...this.tabs), h('div', { class: 'uc-pages' }, ...this.pages));
    this.show(0);
  }

  get choice(): number | null {
    return this.picked;
  }

  /** Call on every update. `owner` (mark mode) says whose notes these are. */
  sync(mode: BoardMode, owner: { match: string; round: number; seat: Seat } | null): void {
    const key = owner ? `${owner.match}:${owner.round}:${owner.seat}` : '';
    if (key === this.key && mode === this.mode) return;
    if (key !== this.key) this.off = owner ? loadMarks(owner.match, owner.round, owner.seat) : new Set();
    this.key = key;
    this.owner = owner;
    this.mode = mode;
    this.picked = null;
    this.render();
  }

  private tap(i: number): void {
    if (this.mode === 'pick') {
      this.picked = i;
      play('flap');
      this.onPick?.(i);
    } else if (this.mode === 'mark' && this.owner) {
      if (!this.off.delete(i)) this.off.add(i);
      saveMarks(this.owner.match, this.owner.round, this.owner.seat, this.off);
      play('flap');
    }
    this.render();
  }

  private show(page: number): void {
    this.page = page;
    this.render();
  }

  private render(): void {
    this.el.dataset.mode = this.mode;
    this.tiles.forEach((t, i) => {
      const off = this.off.has(i);
      const on = this.picked === i;
      t.classList.toggle('off', off);
      t.classList.toggle('on', on);
      t.disabled = this.mode === 'read';
      if (this.mode === 'read') t.removeAttribute('aria-pressed');
      else t.setAttribute('aria-pressed', String(this.mode === 'pick' ? on : off));
      t.setAttribute('aria-label', `${LOCATIONS[i]!.name}${off ? ', crossed off' : ''}`);
    });
    this.tabs.forEach((t, i) => {
      const on = i === this.page;
      const open = this.tiles.slice(i * PER_PLATFORM, (i + 1) * PER_PLATFORM).filter((x) => !x.classList.contains('off')).length;
      t.classList.toggle('on', on);
      t.setAttribute('aria-pressed', String(on));
      t.replaceChildren(h('b', { text: PLATFORMS[i]! }), h('small', { text: `${open} left` }));
      this.pages[i]!.classList.toggle('on', on);
    });
  }
}
