/** Everything drawn for the club: the two corner marks, the microphone, the spotlights. Fixed markup only. */
import { avatar } from '../../party/avatar';
import { h } from '../../ui/dom';

/** The corners of a duel: left is the star, right is the bolt. */
export const CORNERS = [
  { name: 'star', svg: '<path d="M12 1.8l3.1 6.6 7.1.9-5.2 5 1.3 7.1L12 17.9 5.7 21.4 7 14.3l-5.2-5 7.1-.9z"/>' },
  { name: 'bolt', svg: '<path d="M14.5 1.5L4 13.5h6.3L8.5 22.5 20 9.8h-6.8z"/>' },
] as const;

export function mark(side: 0 | 1): HTMLElement {
  const el = h('span', { class: `pd-mark m${side}`, attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="0 0 24 24" focusable="false">${CORNERS[side].svg}</svg>`;
  return el;
}

const MIC = `
  <rect x="27" y="62" width="6" height="140" fill="#aeb2ba"/><rect x="27" y="62" width="2" height="140" fill="#e8eaee"/>
  <rect x="23" y="56" width="14" height="18" rx="4" fill="#1a1b20"/>
  <rect x="14" y="4" width="32" height="54" rx="16" fill="#2b2d33"/>
  <path d="M15 20h30M15 27h30M15 34h30M22 7v46M30 5v52M38 7v46" stroke="#8b9099" stroke-width="1.8" fill="none"/>
  <path d="M14 40h32" stroke="#ffe9b0" stroke-width="4"/>
  <path d="M21 12q3-4 7-4" stroke="#fff" stroke-width="2.5" stroke-linecap="round" fill="none"/>`;

export function mic(): HTMLElement {
  const el = h('span', { class: 'pd-mic', attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="0 0 60 200" preserveAspectRatio="xMidYMin slice" focusable="false">${MIC}</svg>`;
  return el;
}

export const face = (name: string, seat: number, size: 'sm' | 'md' = 'sm'): HTMLElement => avatar(name, seat, size);

/** Ranks with ties sharing a place: 1, 2, 2, 4. */
export const ranksOf = (scores: readonly number[]): number[] => scores.map((v) => 1 + scores.filter((o) => o > v).length);

export const points = (n: number): string => n.toLocaleString('en-US');
