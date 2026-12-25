/**
 * All drawings of The Silent Picture, as SVG markup made in code: sixteen film faces (one per seat), the studio
 * emblems, the clapperboard, the reel, the little hand signs and the title-card frame. Fixed markup only, no user text.
 */
import { h } from '../../ui/dom';
import { studio } from './studios';

const INK = '#141312';
const IVORY = '#f4efe2';
const SILVER = '#b9b2a2';

function svg(cls: string, viewBox: string, markup: string, label = ''): HTMLElement {
  const el = h('span', { class: cls, attrs: label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="${viewBox}" focusable="false">${markup}</svg>`; // fixed markup from this file
  return el;
}

// ---- faces ------------------------------------------------------------------------------------

/** What each of the sixteen wears: behind the face, then in front of it. */
const HATS: [back: string, front: string][] = [
  ['', '<path d="M17 24C17 6 47 6 47 24z"/><path d="M10 24q22 5 44 0" stroke-width="5"/><path d="M18 19q14 3 28 0" stroke="#b9b2a2" stroke-width="2"/>'], // bowler
  ['<path d="M12 48C8 18 56 18 52 48z"/>', '<path d="M14 31C12 8 52 8 50 31c-11-7-25-7-36 0z"/><path d="M14 28c11-7 25-7 36 0" stroke="#b9b2a2" stroke-width="2.5"/><circle cx="45" cy="23" r="4.5" fill="#b9b2a2" stroke="none"/>'], // cloche
  ['', '<path d="M19 21L17 2h30l-2 19z"/><path d="M10 22q22 5 44 0" stroke-width="4.5"/><path d="M19 16h26" stroke="#b9b2a2" stroke-width="3.5"/>'], // top hat
  ['<path d="M11 45C7 8 57 8 53 45l-7 2V26H18v21z"/>', '<path d="M17 28C17 12 47 12 47 28c-9-3-21-3-30 0z"/>'], // bob
  ['', '<path d="M20 21v-9h24v9z" fill="#f4efe2"/><path d="M20 18h24" stroke-width="5"/><path d="M10 22h44" stroke="#141312" stroke-width="5.5"/><path d="M12 22h40" stroke="#f4efe2" stroke-width="2"/>'], // boater
  ['<circle cx="14" cy="30" r="7"/><circle cx="50" cy="30" r="7"/><circle cx="13" cy="40" r="6"/><circle cx="51" cy="40" r="6"/>', '<circle cx="20" cy="20" r="7"/><circle cx="32" cy="16" r="8"/><circle cx="44" cy="20" r="7"/><path d="M20 17l6-9 6 6 6-6 6 9z" fill="#f4efe2" stroke-width="2" stroke-linejoin="round"/>'], // curls and tiara
  ['', '<path d="M15 31C12 10 52 8 49 31c-3-7-8-10-24-10-3 4-7 6-10 10z"/>'], // slick hair
  ['', '<path d="M12 24C10 8 50 2 54 18c0 6-12 7-42 6z"/><path d="M33 7V2" stroke-width="3"/>'], // beret
  ['<path d="M13 44c-3-14 0-22 6-26h26c6 4 9 12 6 26z"/>', '<path d="M15 26c10-5 24-5 34 0v-7c-10-5-24-5-34 0z" fill="#b9b2a2" stroke-width="2"/><path d="M47 20C44 8 50 2 56 1c0 8-3 14-9 19z" fill="#f4efe2" stroke-width="2"/>'], // feather band
  ['', '<path d="M14 23C16 9 44 7 50 20z"/><path d="M13 23q12 5 26-1" stroke-width="5"/>'], // flat cap
  ['', '<path d="M20 21V9h24v12z" stroke-width="2"/><path d="M20 13h24M20 18h24" stroke="#b9b2a2" stroke-width="1.8"/><path d="M18 22h28" stroke-width="4"/><path d="M20 21q-4 14 0 26" stroke-width="1.8"/>'], // usher
  ['<path d="M10 52C6 8 58 8 54 52z"/>', '<path d="M14 32C14 10 50 10 50 32 40 21 24 21 14 32z"/><path d="M20 20l2 2M32 14v3M43 19l-2 2M26 16l1 2M38 16l-1 2" stroke="#f4efe2" stroke-width="2.4"/>'], // spotted scarf
  ['', '<path d="M14 30C12 8 52 8 50 30l-3 4c-2-8-6-11-15-11s-13 3-15 11z"/><path d="M15 19h34" stroke="#b9b2a2" stroke-width="2"/><circle cx="24" cy="18" r="6" fill="#f4efe2" stroke-width="2.5"/><circle cx="40" cy="18" r="6" fill="#f4efe2" stroke-width="2.5"/>'], // pilot
  ['', '<path d="M5 20q9 7 27 5 18 2 27-5-4 13-27 11Q9 33 5 20z"/><path d="M19 24C18 6 26 4 32 8c6-4 14-2 13 16z"/><path d="M19 21q13 4 26 0" stroke="#b9b2a2" stroke-width="2.5"/>'], // wide-brimmed hat
  ['<circle cx="32" cy="8" r="7"/>', '<path d="M15 29C13 11 51 11 49 29c-6-7-11-8-17-8s-11 1-17 8z"/>'], // bun
  ['<path d="M14 26l-7-5 6-1-4-8 8 4 1-9 7 6 5-8 5 8 7-7 2 9 8-3-4 8 6 1-6 5z"/>', '<path d="M17 28q5-9 9-7 6 4 12 0 5-1 9 7-15-12-30 0z"/>'], // wild hair
];

const EYES = [
  '<circle cx="25" cy="34" r="2.8"/><circle cx="39" cy="34" r="2.8"/><path d="M20 28q4-3 9-1M35 27q5-2 9 1" stroke-width="2"/>',
  '<circle cx="25" cy="35" r="2.8"/><circle cx="39" cy="35" r="2.8"/><path d="M19 34q5-5 10 0M35 34q5-5 10 0M19 34l-2-2M45 34l2-2" stroke-width="2"/>',
  '<path d="M20 35h9M35 35h9" stroke-width="2.6"/><path d="M20 29l9 2M44 29l-9 2" stroke-width="2.2"/>',
  '<circle cx="25" cy="35" r="4.8" fill="#fff" stroke-width="1.6"/><circle cx="39" cy="35" r="4.8" fill="#fff" stroke-width="1.6"/><circle cx="26" cy="35.5" r="2.3"/><circle cx="38" cy="35.5" r="2.3"/><path d="M20 27q5-2 9 0M35 27q5-2 9 0" stroke-width="1.8"/>',
];
const EXTRAS = {
  none: '',
  brush: '<path d="M27 44.500h10l-1-3.500h-8z"/>',
  curl: '<path d="M32 43c-4-3-8 2-13-1M32 43c4-3 8 2 13-1" stroke-width="2.8"/>',
  glasses: '<circle cx="25" cy="35" r="6.5" stroke-width="2"/><circle cx="39" cy="35" r="6.5" stroke-width="2"/><path d="M31.5 34h1" stroke-width="2"/>',
  monocle: '<circle cx="39" cy="35" r="7" stroke-width="2"/><path d="M45 39q3 8 0 16" stroke-width="1.3"/>',
  mark: '<circle cx="44" cy="43" r="1.5"/>',
  beard: '<path d="M18 40c1 22 27 22 28 0-4 5-8 3-14 3s-10 2-14-3z"/>',
  mask: '<path d="M16 32c9-4 23-4 32 0 0 8-11 9-16 4-5 5-16 4-16-4z"/><circle cx="25" cy="34.5" r="2.4" fill="#f4efe2" stroke="none"/><circle cx="39" cy="34.5" r="2.4" fill="#f4efe2" stroke="none"/>',
};
const MOUTHS = [
  '<path d="M27 49q5 4 10 0" stroke-width="2.2"/>',
  '<path d="M27 48.500q2.5-3 5-1 2.5-2 5 1-5 5-10 0z" stroke="none"/>',
  '<ellipse cx="32" cy="49.5" rx="3" ry="3.6" stroke="none"/>',
  '<path d="M28 50h8" stroke-width="2.2"/>',
];
const WHO: [eyes: number, extra: keyof typeof EXTRAS, mouth: number][] = [
  [0, 'brush', 3], [1, 'none', 1], [2, 'monocle', 3], [1, 'mark', 1], [3, 'curl', 0], [1, 'mark', 0], [0, 'curl', 3], [0, 'glasses', 0],
  [1, 'none', 2], [3, 'none', 0], [0, 'none', 1], [1, 'mark', 1], [2, 'brush', 0], [0, 'mask', 0], [3, 'glasses', 1], [3, 'beard', 2],
];

/** A film star for each seat: the same face all match long, always shown with the name. */
export function face(seat: number, cls = ''): HTMLElement {
  const k = ((seat % 16) + 16) % 16;
  const [back, front] = HATS[k]!;
  const [e, x, m] = WHO[k]!;
  const fillExtra = x === 'brush' || x === 'mark' || x === 'beard' || x === 'mask';
  return svg(
    `aio-face ${cls}`.trim(),
    '0 0 64 64',
    `<g fill="${INK}" stroke="${INK}" stroke-linecap="round"><g stroke="none">${back}</g><path d="M22 62q0-9 10-9t10 9z"/><path d="M17 31c0-8 6-12 15-12s15 4 15 12c0 14-5 24-15 24S17 45 17 31z" fill="${IVORY}" stroke-width="2"/>` +
      `<circle cx="22" cy="42" r="3.2" fill="${SILVER}" stroke="none" opacity=".55"/><circle cx="42" cy="42" r="3.2" fill="${SILVER}" stroke="none" opacity=".55"/>` +
      `<g fill="${INK}">${EYES[e]!.replace(/<path/g, '<path fill="none"')}</g>${x === 'beard' ? EXTRAS[x] + MOUTHS[m]!.replace('stroke="none"', `stroke="none" fill="${IVORY}"`) : MOUTHS[m]!.replace('stroke-width', 'fill="none" stroke-width') + (fillExtra ? EXTRAS[x] : EXTRAS[x].replace(/<(circle|path)/g, '<$1 fill="none"'))}` +
      `<g class="hat" fill="${INK}">${front.replace(/<path d="([^"]*[^z"])" stroke/g, '<path fill="none" d="$1" stroke')}</g></g>`,
  );
}

// ---- studios ----------------------------------------------------------------------------------

export const EMBLEMS = [
  '<path d="M15.5 3.500a9 9 0 1 0 5 13.500A8 8 0 0 1 15.5 3.500z"/>',
  '<path d="M12 2l2.9 6.4 7 .8-5.2 4.7 1.4 6.900L12 17.3 5.9 20.800l1.4-6.900L2.1 9.200l7-.8z"/>',
  '<path d="M12 2.500c2 1.8 3 1.8 5.5 1.5 0 2.5.5 3.5 2.5 5-1.5 2-1.5 3 0 5-2 1.5-3.5 1.5-5 1.500l-1 7h-4l-1-7c-1.5 0-3 0-5-1.5 1.5-2 1.5-3 0-5C6 7.5 6.5 6.5 6.5 4c2.5.3 3.5.3 5.5-1.500z"/><path d="M12 6.500a3 3 0 1 0 3 3" fill="none" stroke="#141312" stroke-width="1.7" stroke-linecap="round"/>',
  '<circle cx="12" cy="7" r="4.6"/><circle cx="7" cy="13" r="4.6"/><circle cx="17" cy="13" r="4.6"/><path d="M11 12h2l1.5 10h-5z"/>',
];
export function emblem(team: number): HTMLElement {
  const el = svg('aio-emblem', '0 0 24 24', `<g fill="currentColor">${EMBLEMS[team] ?? EMBLEMS[0]!}</g>`);
  return el;
}
/** Symbol + name, in the studio's film tint. */
export function studioTag(team: number, cls = ''): HTMLElement {
  const el = h('span', { class: `aio-studio ${cls}`.trim() }, emblem(team), h('span', { text: studio(team).name }));
  el.style.setProperty('--team', studio(team).color);
  return el;
}

// ---- props ------------------------------------------------------------------------------------

const STRIPES = '<path d="M0 0h100v14H0z" fill="#f4efe2"/><path d="M8 0h14L12 14H-2zM36 0h14L40 14H26zM64 0h14L68 14H54zM92 0h14L96 14H82z" fill="#141312"/>';
/** The clapperboard. Its arm hangs open and shuts with the class `shut`. */
export function clapper(cls = ''): HTMLElement {
  return svg(
    `aio-clapper ${cls}`.trim(),
    '0 0 108 96',
    `<g transform="translate(4 28)"><rect y="12" width="100" height="54" rx="3" fill="#1d1b19" stroke="#f4efe2" stroke-width="3"/><g>${STRIPES}</g><path d="M0 0h100v14H0z" fill="none" stroke="#f4efe2" stroke-width="2"/><path d="M2 32h96M34 32v32M66 32v32" stroke="#b9b2a2" stroke-width="2"/><g fill="#b9b2a2"><rect x="8" y="42" width="18" height="4"/><rect x="8" y="52" width="12" height="4"/><rect x="41" y="42" width="18" height="4"/><rect x="41" y="52" width="10" height="4"/><rect x="73" y="42" width="16" height="4"/></g></g>` +
      `<g class="arm"><g transform="translate(4 13)">${STRIPES}<path d="M0 0h100v14H0z" fill="none" stroke="#f4efe2" stroke-width="2"/></g></g><circle cx="9" cy="28" r="4" fill="#c0392b" stroke="#141312" stroke-width="1.5"/>`,
  );
}

/** The reel: a pack of film that shrinks, a turning spool, and the seconds on the hub. */
export const REEL =
  '<circle cx="50" cy="50" r="47" fill="#1d1b19" stroke="#8f887a" stroke-width="2.5"/><circle class="film" cx="50" cy="50" r="43" fill="#6a6252"/>' +
  '<g class="spool"><g stroke="#d8d2c2" stroke-width="6">' +
  [0, 72, 144, 216, 288].map((a) => `<path d="M50 28V4" transform="rotate(${a} 50 50)"/>`).join('') +
  '</g><circle cx="50" cy="50" r="46" fill="none" stroke="#d8d2c2" stroke-width="4"/></g><circle class="hub" cx="50" cy="50" r="25" fill="#f4efe2" stroke="#141312" stroke-width="2.5"/>';

const hand = (extra: string) => `<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${extra}</g>`;
/** One little drawing per sign, in the order of GESTURES (cards.ts). */
const SIGNS = [
  hand('<path d="M8 15V8M12 14V4M16 15V6M8 15c-3-1-4 0-3 2 1 3 3 5 7 5s6-2 6-6v-4"/>'),
  hand('<path d="M2 18h20M2 13h13M13 8v5M17 6v7"/>'),
  hand('<path d="M4 21l5-9c1-2 5-5 8-5M9 12c2 1 5 0 8-3M17 7v2"/><circle cx="20" cy="5" r="1.2" fill="currentColor"/>'),
  hand('<path d="M2 18h20M12 3v10M9 6l3-3 3 3M9 13h6"/><path d="M7 18v3M17 18v3"/>'),
  hand('<path d="M8 18c-3-3-4-6-3-10 1-4 9-6 12-1 2 4-2 6-3 8s0 5-3 6-3-1-3-3zM9 10c1-3 5-3 5 0 0 2-2 2-2 4"/>'),
  hand('<path d="M4 5h16v12H4zM8 21h8" stroke-dasharray="3 3"/>'),
  hand('<path d="M12 7c-3-3-7-3-10-2v14c3-1 7-1 10 2 3-3 7-3 10-2V5c-3-1-7-1-10 2zM12 7v14"/>'),
  hand('<circle cx="12" cy="6" r="3"/><path d="M12 9v7M12 11L3 7M12 11l9-4M12 16l-4 6M12 16l4 6"/>'),
  hand('<path d="M4 8q4 2 7 0M4 8l3-3M4 8l3 3M20 16q-4-2-7 0M20 16l-3-3M20 16l-3 3"/>'),
  hand('<circle cx="14" cy="10" r="7"/><path d="M14 8v4h-2M2 21l8-7"/>'),
];
export const signIcon = (i: number): HTMLElement => svg('aio-sign-icon', '0 0 24 24', SIGNS[i] ?? '');
