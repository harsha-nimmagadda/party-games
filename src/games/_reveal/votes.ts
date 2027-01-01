/** Votes and credit: numbers, bars, faces and names. Structure only; the look belongs to the game. */
import { h } from '../../ui/dom';

/** Whole percentages that always sum to 100 (largest remainder). All zero if there is nothing to share. */
export function percents(weights: readonly number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (100 * w) / total);
  const out = raw.map(Math.floor);
  const order = raw.map((r, i) => ({ i, rest: r - out[i]! })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0, left = 100 - out.reduce((a, b) => a + b, 0); k < left; k++) out[order[k]!.i]!++;
  return out;
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export const nameList = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** `.rv-bar > i`: scale the i with `transform: scaleX(var(--share))`. Decorative: always show the number next to it. */
export class VoteBar {
  readonly el = h('span', { class: 'rv-bar', attrs: { 'aria-hidden': 'true' } }, h('i'));

  constructor() {
    this.set(0);
  }

  set(percent: number): void {
    this.el.style.setProperty('--share', (Math.max(0, Math.min(100, percent)) / 100).toFixed(3));
  }
}

/** Who wrote it. Hidden, it holds its place with `.rv-credit.secret` and has no name in the page. */
export class Credit {
  readonly el = h('span', { class: 'rv-credit secret' });

  constructor(private secret = '???') {
    this.hide();
  }

  hide(): void {
    this.el.className = 'rv-credit secret';
    this.el.replaceChildren(h('span', { class: 'rv-names', text: this.secret }));
  }

  /** `tag`: a face or badge for the author, made by the game. */
  show(authors: { name: string; tag?: HTMLElement | null }[], prefix = ''): void {
    this.el.className = 'rv-credit';
    this.el.replaceChildren(...authors.flatMap((a) => (a.tag ? [a.tag] : [])), h('span', { class: 'rv-names', text: prefix + nameList(authors.map((a) => a.name)) }));
  }
}

/** Faces of the people who voted for something, then "+12" for the rest. */
export function voterRow(tags: HTMLElement[], max: number, total = tags.length): HTMLElement {
  const shown = tags.slice(0, total > max ? max - 1 : max);
  const more = total - shown.length;
  return h('span', { class: 'rv-voters' }, ...shown, more > 0 ? h('span', { class: 'rv-more', text: `+${more}` }) : null);
}
