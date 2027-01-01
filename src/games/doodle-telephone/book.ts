/** Pages and books: shared by the match screen and the results. */
import { avatar } from '../../party/avatar';
import { h, type Child } from '../../ui/dom';
import { InkView } from '../_ink/ink';
import type { PlayerInfo, Seat } from '../types';
import { sameWord } from '../util';
import { can, line } from './art';
import { drawingOf, type EndEntry, type RevEntry } from './engine';
import { LOOK } from './look';
import { bestCopy } from './memory';

/** Words on a 4:3 page: as big as the longest word and the whole text allow (`--f`, in % of the page width). */
export function words(text: string, cls = ''): HTMLElement {
  const long = Math.max(1, ...text.split(/\s+/).map((w) => w.length));
  const f = Math.min(15, 86 / (0.66 * long), Math.sqrt(5600 / (1.25 * 0.66 * 1.45 * Math.max(1, text.length))));
  const el = h('p', { class: `dt-words ${cls}`.trim(), text });
  el.style.setProperty('--f', Math.max(5.4, f).toFixed(2));
  return el;
}

/** Names as the reader sees them. */
export class Names {
  constructor(
    private players: readonly PlayerInfo[],
    readonly me: Seat | null,
  ) {}
  of = (s: Seat): string => this.players[s]?.name ?? '?';
  who = (s: Seat): string => (s === this.me ? 'You' : this.of(s));
  book = (s: Seat): string => (s === this.me ? 'Your book' : `${this.of(s)}'s book`);
  face = (s: Seat, size: 'sm' | 'md' = 'sm'): HTMLElement => avatar(this.of(s), s, size);
}

/** "Lee's page got lost", "Your page and Lee's page got lost". */
export function lostText(names: Names, seats: Seat[]): string {
  const own = seats.map((s) => (s === names.me ? 'your page' : `${names.of(s)}'s page`));
  const t = own.length > 1 ? `${own.slice(0, -1).join(', ')} and ${own[own.length - 1]}` : own[0]!;
  return `${t[0]!.toUpperCase()}${t.slice(1)} got lost on the way.`;
}

/** Pages lost just before entry `j`. */
export function lostBefore(entries: readonly RevEntry[], j: number): Seat[] {
  const out: Seat[] = [];
  for (let i = j - 1; i > 0 && !entries[i]!.v; i--) out.unshift(entries[i]!.by);
  return out;
}

/** What entry `j` answers: the newest real page before it. */
export const answers = (entries: readonly RevEntry[], j: number): RevEntry | null => entries.slice(0, j).reverse().find((e) => e.v) ?? null;

/** "Sam drew “cat on a boat”" */
export function caption(names: Names, entries: readonly RevEntry[], j: number): HTMLElement {
  const e = entries[j]!;
  const src = answers(entries, j);
  const text: Child[] =
    e.k === 'p' ? [h('b', { text: names.who(e.by) }), ' started with'] : e.k === 'd' ? [h('b', { text: names.who(e.by) }), ' drew ', h('q', { text: src?.v ?? '' })] : [h('b', { text: names.who(e.by) }), ' saw that and wrote'];
  return h('div', { class: 'dt-caption' }, names.face(e.by), h('span', null, ...text));
}

/** A sheet with a drawing or words on it. Call `drop` when it is thrown away. */
export function page(e: RevEntry, cls = ''): { el: HTMLElement; view: InkView | null; drop: () => void } {
  let view: InkView | null = null;
  if (e.k === 'd') {
    view = new InkView(LOOK);
    view.set(drawingOf(e), null, true);
  }
  const el = h('div', { class: `dt-page k-${e.k} ${cls}`.trim() }, view ? view.el : words(e.v));
  return { el, view, drop: () => view?.destroy() };
}

/** First words against last words, with the string between them. */
export function compare(entries: readonly RevEntry[]): { el: HTMLElement; made: boolean } {
  const first = entries[0]!.v;
  const end = entries.slice(1).reverse().find((e) => e.k === 'g' && e.v)?.v ?? null;
  const made = end !== null && sameWord(first, end);
  const side = (cls: string, label: string, text: string, color: string) => h('div', { class: `dt-end ${cls}` }, h('span', { class: 'dt-end-label' }, can(color), label), h('strong', { text }));
  const verdict = end === null ? 'Nobody ever put it into words again.' : made ? 'It made it through the line!' : 'Something happened on the line.';
  const el = h(
    'div',
    { class: `dt-compare${made ? ' made' : ''}` },
    side('from', 'Went in', first, '#3d7ea6'),
    line(),
    side('to', 'Came out', end ?? 'just a picture', '#e4572e'),
    h('p', { class: 'dt-verdict', text: verdict }),
  );
  return { el, made };
}

/** A finished book to leaf through: every page that was not lost, then the first words against the last. */
export class FlipBook {
  readonly el: HTMLElement;
  private at = 0;
  private book = 0;
  private stage = h('div', { class: 'dt-flip-stage' });
  private cap = h('div', { class: 'dt-flip-cap', attrs: { 'aria-live': 'polite' } });
  private count = h('span', { class: 'dt-flip-count' });
  private prev = h('button', { class: 'btn dt-flip-btn', text: '‹', attrs: { type: 'button', 'aria-label': 'Page before' }, on: { click: () => this.go(this.at - 1) } });
  private next = h('button', { class: 'btn dt-flip-btn', text: '›', attrs: { type: 'button', 'aria-label': 'Next page' }, on: { click: () => this.go(this.at + 1) } });
  private tabs: HTMLButtonElement[];
  private drop: (() => void) | null = null;

  constructor(
    private id: number,
    private books: readonly { owner: Seat; e: EndEntry[] }[],
    private names: Names,
  ) {
    this.tabs = books.map((b, i) => {
      const t = h('button', { class: 'dt-tab', attrs: { type: 'button', title: names.book(b.owner) }, on: { click: () => this.open(i) } }, names.face(b.owner), h('span', { text: names.who(b.owner) }));
      return t;
    });
    this.el = h('div', { class: 'dt-flip' }, books.length > 1 ? h('div', { class: 'dt-tabs', attrs: { role: 'group', 'aria-label': 'Books' } }, ...this.tabs) : null, this.cap, this.stage, h('div', { class: 'dt-flip-nav' }, this.prev, this.count, this.next));
    this.open(0);
  }

  /** Entries that are not lost. */
  private get pages(): number[] {
    return this.books[this.book]!.e.flatMap((e, j) => (e.v ? [j] : []));
  }

  open(book: number, entry = 0): void {
    this.book = book;
    this.tabs.forEach((t, i) => {
      t.classList.toggle('on', i === book);
      t.setAttribute('aria-pressed', String(i === book));
    });
    const t = this.tabs[book]!;
    const row = t.parentElement;
    if (row) row.scrollLeft = t.offsetLeft - (row.clientWidth - t.offsetWidth) / 2;
    this.go(Math.max(0, this.pages.indexOf(entry)));
  }

  private go(at: number): void {
    const { e, owner } = this.books[this.book]!;
    const pages = this.pages;
    this.at = Math.max(0, Math.min(pages.length, at));
    this.drop?.();
    this.drop = null;
    const j = pages[this.at];
    if (j === undefined) {
      this.cap.replaceChildren(h('div', { class: 'dt-caption' }, this.names.face(owner), h('span', { text: `${this.names.book(owner)}, first and last words` })));
      this.stage.replaceChildren(compare(e).el);
    } else {
      const p = page(bestCopy(this.id, owner, j, e[j]!));
      this.drop = p.drop;
      const stars = e[j]!.n;
      if (stars) p.el.append(starTag(stars));
      this.cap.replaceChildren(caption(this.names, e, j));
      this.stage.replaceChildren(p.el);
    }
    this.count.textContent = j === undefined ? 'The end' : `Page ${this.at + 1} of ${pages.length}`;
    this.prev.disabled = this.at === 0;
    this.next.disabled = j === undefined;
  }
}

/** "★ 2" */
export const starTag = (n: number): HTMLElement => h('span', { class: 'dt-startag', text: `★ ${n}`, attrs: { 'aria-label': `${n} star${n === 1 ? '' : 's'}` } });
