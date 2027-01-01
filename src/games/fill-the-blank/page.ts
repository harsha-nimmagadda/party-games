/** The front page: masthead, a headline with cuttings pasted into its blanks, and as much small print as there is room. */
import { h } from '../../ui/dom';
import { ANSWERS } from './answers';
import { photo } from './art';
import type { Played } from './engine';
import { PROMPTS } from './prompts';

export const cardText = (c: Played): string => (typeof c === 'number' ? (ANSWERS[c] ?? '?') : c);

const curly = (t: string): string => t.replace(/(^|[\s(])"/g, '$1\u201c').replace(/"/g, '\u201d').replace(/'/g, '\u2019');

/** The words as they stand in the headline: a capital when they open it. */
export const inHeadline = (prompt: number, i: number, text: string): string =>
  i === 0 && (PROMPTS[prompt] ?? '').startsWith('___') ? text.charAt(0).toUpperCase() + text.slice(1) : text;

export interface HeadOpts {
  /** Blanks can be tapped (choose which one to fill next). */
  onBlank?: (i: number) => void;
  /** The blank that the next cutting goes into. */
  active?: number | null;
}

/** The headline. `fills[i]` null = still blank. Player words go in as text only. */
export function headline(prompt: number, fills: (string | null)[], o: HeadOpts = {}): HTMLElement {
  const parts = (PROMPTS[prompt] ?? '').split('___').map(curly);
  const two = parts.length > 2;
  const el = h('h3', { class: 'fb-head' });
  let rest = parts[0]!;
  for (let i = 0; i < parts.length - 1; i++) {
    el.append(rest);
    const fill = fills[i] ?? null;
    // Punctuation right after a blank stays on its line.
    const [, stop, more] = /^([,.:;!?\u201d]*)([\s\S]*)$/.exec(parts[i + 1]!)!;
    const slot = h(
      'span',
      { class: `fb-slot${fill ? ' full' : ''}${o.active === i ? ' active' : ''}` },
      fill ? inHeadline(prompt, i, fill) : two ? h('small', { text: String(i + 1) }) : null,
    );
    if (!fill) slot.setAttribute('aria-label', two ? `blank ${i + 1}` : 'blank');
    if (o.onBlank) {
      slot.tabIndex = 0;
      slot.setAttribute('role', 'button');
      slot.addEventListener('click', () => o.onBlank!(i));
      slot.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), o.onBlank!(i)));
    }
    el.append(h('span', { class: fill ? '' : 'fb-keep' }, slot, stop || null));
    rest = more!;
  }
  el.append(rest);
  return el;
}

/** Plain text of a finished headline (labels, results). */
export function plain(prompt: number, cards: Played[]): string {
  return curly(PROMPTS[prompt] ?? '').split('___').reduce((a, p, i) => a + inHeadline(prompt, i - 1, cardText(cards[i - 1]!)) + p);
}

/** Largest size at which the text fits its box without cutting a word. Re-runs whenever the box changes size. */
export function fitHead(box: HTMLElement, max: number, min = 14): void {
  const run = () => {
    const el = box.firstElementChild as HTMLElement | null;
    if (!el || !box.clientHeight || !box.clientWidth) return;
    el.style.overflowWrap = 'normal';
    const fits = (px: number) => {
      el.style.fontSize = `${px}px`;
      return el.scrollHeight <= box.clientHeight && el.scrollWidth <= box.clientWidth;
    };
    if (fits(max)) return;
    let lo = min;
    let hi = max;
    while (hi - lo > 0.5) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    if (fits(lo)) return;
    // One endless written word: only then may it break.
    el.style.overflowWrap = 'anywhere';
    lo = 11;
    hi = max;
    while (hi - lo > 0.5) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    fits(lo);
  };
  new ResizeObserver(run).observe(box);
  void document.fonts?.ready.then(run);
  (box as HTMLElement & { refit?: () => void }).refit = run;
}
export const refit = (box: HTMLElement): void => (box as HTMLElement & { refit?: () => void }).refit?.();

export interface PageOpts extends HeadOpts {
  /** Small line under the masthead: left and right. */
  left?: string;
  right?: string;
  /** Largest headline, px. */
  max?: number;
  /** Small print and a photo under the headline. */
  story?: boolean;
  cls?: string;
}

export function frontPage(prompt: number, fills: (string | null)[], o: PageOpts = {}): HTMLElement {
  const lead = h('div', { class: 'fb-lead' }, headline(prompt, fills, o));
  const el = h(
    'article',
    { class: `fb-page ${o.cls ?? ''}`.trim() },
    h('div', { class: 'fb-mast' }, h('b', { text: 'The Daily Blank' }), h('span', { class: 'fb-dateline' }, h('span', { text: o.left ?? 'Tomorrow\u2019s front page' }), h('span', { text: o.right ?? '' }))),
    lead,
    o.story ? h('div', { class: 'fb-story', attrs: { 'aria-hidden': 'true' } }, h('i'), photo(prompt), h('i')) : null,
  );
  fitHead(lead, o.max ?? 44);
  return el;
}
