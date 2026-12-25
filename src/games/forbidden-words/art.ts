/** Small drawings, all made in code: team marks, result stamps. */
import { h } from '../../ui/dom';
import type { Res } from './engine';
import { TEAMS } from './teams';

/** Static markup only (never player text). */
export function svg(markup: string, cls = ''): HTMLElement {
  const el = h('span', { class: cls, attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = markup;
  return el;
}

const MARKS = [
  // inkwell: a squat bottle with a drop above it
  '<path d="M12 1c2 3 3.2 4.5 3.2 6.2a3.2 3.2 0 0 1-6.4 0C8.8 5.5 10 4 12 1z"/><path d="M8 11.5h8v3l4 3.2V23H4v-5.3l4-3.2z"/>',
  // paperclip
  '<path d="M7 7.5v9a5 5 0 0 0 10 0V6.2a3.4 3.4 0 0 0-6.8 0v9.6a1.8 1.8 0 0 0 3.6 0V8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
];
export const markSvg = (t: number): string => `<svg viewBox="0 0 24 24" fill="currentColor">${MARKS[t]}</svg>`;
export const teamMark = (t: number): HTMLElement => svg(markSvg(t), 'fw-mark');

/** Mark + name, e.g. for "Inkwells". */
export function teamLabel(t: number, cls = ''): HTMLElement {
  const el = h('span', { class: `fw-tl ${cls}`.trim() }, teamMark(t), h('span', { text: TEAMS[t]!.name }));
  el.style.setProperty('--tc', TEAMS[t]!.color);
  return el;
}

export const RES_WORD: Record<Res, string> = { 0: 'Cleared', 1: 'Skipped', 2: 'Buzzed', 3: 'Time up', 4: 'Put away' };
export const RES_MARK: Record<Res, string> = { 0: '✓', 1: '»', 2: '✕', 3: '–', 4: '–' };

export function stamp(r: Res, cls = ''): HTMLElement {
  return h('span', { class: `fw-stamp r${r} ${cls}`.trim() }, h('i', { text: RES_MARK[r], attrs: { 'aria-hidden': 'true' } }), RES_WORD[r]);
}
