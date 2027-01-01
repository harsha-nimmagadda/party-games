/** Everything drawn for On Your Head, as fixed SVG markup (never player text). */
import { h } from '../../ui/dom';
import type { Deck } from './decks';

function svg(markup: string, box: string, cls: string): HTMLElement {
  const el = h('span', { class: cls, attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="${box}" focusable="false">${markup}</svg>`; // fixed markup from this file
  return el;
}

/** Deck icons, 24 x 24, drawn in the current colour. */
const ICONS: Record<string, string> = {
  mix: '<path d="M4 7h3c5 0 5 10 10 10h3M4 17h3c2 0 3-1.6 4-3.500M14 9c1-1.3 1.7-2 3-2h3"/><path d="M17.5 4l3 3-3 3M17.5 14l3 3-3 3"/>',
  animals: '<g fill="currentColor" stroke="none"><ellipse cx="6" cy="11" rx="2" ry="2.6"/><ellipse cx="10" cy="6.5" rx="2" ry="2.8"/><ellipse cx="14.6" cy="6.5" rx="2" ry="2.8"/><ellipse cx="18.5" cy="11" rx="2" ry="2.6"/><path d="M12.3 11.500c3.2 0 5.7 3.8 5.2 6.3-.5 2.3-3 1.7-5.2 1.700s-4.7.6-5.2-1.700c-.5-2.5 2-6.3 5.2-6.300z"/></g>',
  food: '<path d="M3.5 7.500C9 3.5 15 3.5 20.5 7.500L12 21z"/><path d="M5.4 10.500c4.3-2.8 8.9-2.8 13.2 0"/><g fill="currentColor" stroke="none"><circle cx="10" cy="12.5" r="1.4"/><circle cx="14" cy="12" r="1.4"/><circle cx="12" cy="16" r="1.4"/></g>',
  jobs: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M8.5 8V5.500c0-1 .5-1.5 1.5-1.500h4c1 0 1.5.5 1.5 1.500V8M3 13h7M14 13h7M10 11.500h4v3.500h-4z"/>',
  sports: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.5 5.700c4 3.8 4 8.8 0 12.600M18.5 5.700c-4 3.8-4 8.8 0 12.6"/>',
  movies: '<rect x="3" y="10" width="18" height="10.5" rx="1.5"/><path d="M3 10l1-4.5 16.5-2 .5 3.500L3 10M8.5 5l2.5 3.800M14 4.300l2.5 3.7"/>',
  powers: '<path fill="currentColor" stroke-linejoin="round" d="M13.5 2.500L5 13.500h6L9.5 21.5 19 9.500h-6.500z"/>',
  party: '<path d="M4 21L9 8.500l7 7z"/><path d="M12 5.500c1.5-1 1.5-2.5.5-3.500M18.5 12c1-1.5 2.5-1.5 3.5-.5M14.5 9.500L19 5"/><g fill="currentColor" stroke="none"><circle cx="16.5" cy="3.5" r="1.2"/><circle cx="20.5" cy="7.5" r="1.2"/></g>',
  acts: '<path d="M3 5c3 1.4 6 1.4 9 0v6.500c0 3.5-2 5.5-4.5 5.500S3 15 3 11.500z"/><path d="M12 8.500c3 1.4 6 1.4 9 0V15c0 3.5-2 5.5-4.5 5.5-1.7 0-3-.8-3.8-2.2"/><path d="M5.5 12.500c1.2 1.3 2.8 1.3 4 0M14.5 17c1.2-1.3 2.8-1.3 4 0"/>',
  landmarks: '<path d="M12 2.500v3M10 5.500h4L15 12H9zM9 12h6l3 9h-4c0-3-4-3-4 0H6z"/>',
  home: '<path d="M3 11.500L12 4l9 7.500M5.5 10v10.500h13V10M10 20.500V14h4v6.5"/>',
  chars: '<path d="M4 17.500h16M5.5 17.500L4 7l5 4 3-6.500L15 11l5-4-1.5 10.500M5 20.500h14"/>',
  rides: '<path d="M3 16.500v-4l2.5-1L8 7h7.500l3 4.5 2.5 1v4h-2M8.5 16.500h7M3 16.500h2M8 11.500h10"/><circle cx="6.8" cy="17" r="2"/><circle cx="17.2" cy="17" r="2"/>',
  grownup: '<path d="M4 4.500h16l-8 8.500zM12 13v7M8 20.500h8M7 7.500h10"/>',
  nightout: '<path d="M19.5 14.500A8.5 8.5 0 1 1 10 4a7 7 0 0 0 9.5 10.500z"/><path d="M17 3v4M15 5h4"/>',
};

export const deckIcon = (id: string): HTMLElement => svg(`<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[id] ?? ICONS.mix}</g>`, '0 0 24 24', 'oyh-icon');

/** Paint an element in a deck's colours and stripes. Null = the mixed decks: court orange. */
export function dress(el: HTMLElement, deck: Deck | null): void {
  el.style.setProperty('--deck', deck?.color ?? '#ff7a45');
  el.style.setProperty('--ink', deck?.ink ?? '#14205a');
  el.dataset.pat = deck?.id ?? 'mix';
}

/** Deck badge: icon and name. */
export const deckTag = (deck: Deck | null): HTMLElement => h('span', { class: 'oyh-tag' }, deckIcon(deck?.id ?? 'mix'), h('span', { text: deck?.name ?? 'Mixed decks' }));

/** Got it = a tick in a circle. Pass = a cross in a square. Time up = a clock. Shape and sign differ, not only colour. */
const MARKS = {
  got: '<circle cx="16" cy="16" r="15" fill="var(--oyh-got)"/><path d="M9 16.500l5 5L23.5 11" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
  pass: '<rect x="2" y="2" width="28" height="28" rx="4" fill="var(--oyh-pass)"/><path d="M10 10l12 12M22 10L10 22" fill="none" stroke="var(--oyh-navy)" stroke-width="4" stroke-linecap="round"/>',
  time: '<circle cx="16" cy="16" r="13.5" fill="#fffaf0" stroke="#14205a" stroke-width="3"/><path d="M16 9v7.500l5 3" fill="none" stroke="#14205a" stroke-width="3" stroke-linecap="round"/>',
};
export const mark = (k: keyof typeof MARKS): HTMLElement => svg(MARKS[k], '0 0 32 32', `oyh-mark ${k}`);

const NAVY = '#14205a';
/** The coach: cap of curls, sweatband, moustache, whistle. */
const COACH = `
  <path d="M30 128c2-22 16-32 40-32s38 10 40 32z" fill="#1d56c4" stroke="${NAVY}" stroke-width="4"/>
  <path d="M56 96l14 18 14-18" fill="#fffaf0" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
  <circle cx="34" cy="62" r="7" fill="#d98a5b" stroke="${NAVY}" stroke-width="4"/><circle cx="106" cy="62" r="7" fill="#d98a5b" stroke="${NAVY}" stroke-width="4"/>
  <path d="M36 50c0-40 68-40 68 0v20c0 22-14 34-34 34S36 92 36 70z" fill="#e79c6b" stroke="${NAVY}" stroke-width="4"/>
  <path d="M36 38c-6-14 6-22 14-20 4-10 20-10 24-3 12-4 24 4 22 14 8 4 8 8 8 12" fill="#5a3218" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M35 36q35-10 70 0v14q-35-10-70 0z" fill="#fffaf0" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M36 41q34-9 68 0" fill="none" stroke="#ff7a45" stroke-width="4"/>
  <circle cx="56" cy="62" r="4" fill="${NAVY}"/><circle cx="84" cy="62" r="4" fill="${NAVY}"/>
  <path d="M48 54l13 2M92 54l-13 2" stroke="${NAVY}" stroke-width="4" stroke-linecap="round"/>
  <path d="M70 72c-4-6-20-5-22 6 8 3 16 2 22-2 6 4 14 5 22 2-2-11-18-12-22-6z" fill="#5a3218" stroke="${NAVY}" stroke-width="3" stroke-linejoin="round"/>
  <ellipse cx="70" cy="88" rx="9" ry="6" fill="#7c1f38" stroke="${NAVY}" stroke-width="3"/>`;
export const coach = (): HTMLElement => svg(COACH, '20 2 100 126', 'oyh-coach');

/** A player with a phone on the forehead. `word` is the fixed sample word on its screen. */
const PLAYER = (word: string) => `
  <path d="M26 176c2-28 22-40 54-40s52 12 54 40z" fill="#1d56c4" stroke="${NAVY}" stroke-width="5"/>
  <path d="M66 126h28v16q-14 10-28 0z" fill="#b76e45" stroke="${NAVY}" stroke-width="5"/>
  <path d="M40 74c0-46 80-46 80 0v24c0 24-16 38-40 38S40 122 40 98z" fill="#c97f54" stroke="${NAVY}" stroke-width="5"/>
  <path d="M60 104q4-5 8 0M92 104q4-5 8 0" stroke="${NAVY}" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M66 117q14 13 28 0z" fill="#fffaf0" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>
  <rect x="38" y="76" width="84" height="15" rx="6" fill="#fffaf0" stroke="${NAVY}" stroke-width="5"/><path d="M42 83.500h76" stroke="#ff7a45" stroke-width="4"/>
  <g transform="rotate(-5 80 48)"><rect x="18" y="16" width="124" height="62" rx="9" fill="${NAVY}"/><rect x="25" y="22" width="110" height="50" rx="4" fill="#ffc62e"/><path d="M25 27h110M25 67h110" stroke="#fffaf0" stroke-width="5"/>
  <text x="80" y="57" font-family="'Bowlby One',sans-serif" font-size="27" fill="${NAVY}" text-anchor="middle">${word}</text></g>
  <path d="M132 150c16-14 20-40 10-68" stroke="${NAVY}" stroke-width="21" fill="none" stroke-linecap="round"/><path d="M132 150c16-14 20-40 10-68" stroke="#c97f54" stroke-width="12" fill="none" stroke-linecap="round"/>`;
export const player = (): HTMLElement => svg(PLAYER('OTTER'), '10 4 156 172', 'oyh-player');

/** Small pictures for the guide. */
export const nodArt = (): HTMLElement =>
  svg(
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(24 30 48)"><rect x="24" y="26" width="12" height="44" rx="4" fill="#fffaf0" stroke="${NAVY}" stroke-width="4"/></g><path d="M12 32c-5 10-4 24 2 34M8 60l6 7 7-6" stroke="#17784a" stroke-width="5"/><g transform="rotate(-24 76 48)"><rect x="70" y="26" width="12" height="44" rx="4" fill="#fffaf0" stroke="${NAVY}" stroke-width="4"/></g><path d="M94 64c5-10 4-24-2-34M85 36l6-7 7 6" stroke="#c42a2a" stroke-width="5"/></g>`,
    '0 0 106 96',
    'oyh-nodart',
  );
export const talkArt = (): HTMLElement =>
  svg(
    `<path d="M10 14h62c5 0 8 3 8 8v26c0 5-3 8-8 8H40L24 70V56H10c-5 0-8-3-8-8V22c0-5 3-8 8-8z" transform="translate(4 -4)" fill="#fffaf0" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/><path d="M20 24h46M20 36h30" stroke="#1d56c4" stroke-width="5" stroke-linecap="round"/><path d="M60 62h30c5 0 8 3 8 8v8c0 5-3 8-8 8v8l-10-8H60c-5 0-8-3-8-8v-8c0-5 3-8 8-8z" fill="#ffc62e" stroke="${NAVY}" stroke-width="4" stroke-linejoin="round"/>`,
    '0 0 106 96',
    'oyh-talkart',
  );

const MEDAL: Record<number, [string, string]> = { 1: ['#ffc62e', 'Gold'], 2: ['#d5dbe6', 'Silver'], 3: ['#e59a5c', 'Bronze'] };
export const medalName = (place: number): string => MEDAL[place]?.[1] ?? '';
export const medal = (place: number): HTMLElement =>
  svg(
    `<path d="M12 2h10l6 18H18zM36 2H26l-6 18h10z" fill="#1d56c4" stroke="${NAVY}" stroke-width="3" stroke-linejoin="round"/><circle cx="24" cy="34" r="16" fill="${MEDAL[place]?.[0] ?? '#fff'}" stroke="${NAVY}" stroke-width="3.5"/><text x="24" y="42" font-family="'Bowlby One',sans-serif" font-size="21" fill="${NAVY}" text-anchor="middle">${place}</text>`,
    '6 0 36 52',
    'oyh-medal',
  );
