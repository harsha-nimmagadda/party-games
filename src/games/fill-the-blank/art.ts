/** Drawn in code: scissors, marks, and the grainy news photos (one dot pattern, a few silhouettes). */
import { h } from '../../ui/dom';

/** Inline SVG from our own constant markup (never from player text). */
export function svg(viewBox: string, inner: string, cls = ''): HTMLElement {
  const el = h('span', { class: `fb-svg ${cls}`.trim(), attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="${viewBox}" focusable="false">${inner}</svg>`;
  return el;
}

export const scissors = (cls = ''): HTMLElement =>
  svg(
    '0 0 120 64',
    `<g fill="none" stroke="#d5452f" stroke-width="7"><circle cx="19" cy="17" r="12"/><circle cx="19" cy="47" r="12"/></g>
     <path d="M29 23L113 50c-7 5-15 5-23 2L27 30z" fill="#c9ccd0" stroke="#191713" stroke-width="2" stroke-linejoin="round"/>
     <path d="M29 41L113 14c-7-5-15-5-23-2L27 34z" fill="#eceef0" stroke="#191713" stroke-width="2" stroke-linejoin="round"/>
     <circle cx="48" cy="32" r="3.4" fill="#191713"/>`,
    `fb-scissors ${cls}`.trim(),
  );

const MARKS = {
  pencil: '<path d="M3 21l1.6-5.6L16.4 3.6a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L8.6 19.4z"/>',
  gavel: '<path d="M12.6 2.4l6.9 6.9-2 2-1-.3-3.9 3.9.3 1-2 2L4 11l2-2 1 .3 3.9-3.9-.3-1zM14 15l7.5 6.2-1.8 1.8L13 15.9zM2 20h10v2.4H2z"/>',
  check: '<path d="M4 12.5l2.6-2.6 3.6 3.6 7.6-7.9 2.6 2.6L10.2 18.8z"/>',
  left: '<path d="M15.5 4L7 12l8.5 8 2-2.2L11.3 12l6.2-5.8z"/>',
  right: '<path d="M8.5 4L17 12l-8.5 8-2-2.2L12.7 12 6.500 6.2z"/>',
  swap: '<path d="M7 3l5 5-1.600 1.600L8.200 7.400V17H5.800V7.400L3.600 9.600 2 8zM17 21l-5-5 1.600-1.600 2.200 2.200V7h2.400v9.600l2.200-2.200L22 16z"/>',
} as const;
export const mark = (k: keyof typeof MARKS): HTMLElement => svg('0 0 24 24', MARKS[k], 'fb-mark');

/** Silhouettes on a 120 x 80 plate: goose, cake, town hall, teapot, cow on a roof, traffic cone. */
const SCENES = [
  '<path d="M20 62c6-16 24-22 40-18 8 2 12 0 13-8l2-16c1-7 6-11 12-10 5 1 7 5 11 6l8 3-9 3c-5 1-7 4-7 9l-1 15c-1 13-12 20-28 20H40c-9 0-15-2-20-4z"/><path d="M52 66l-3 10h9M64 66l-2 10h9" fill="none" stroke="#191713" stroke-width="3"/>',
  '<path d="M26 74V56h68v18zM36 54V40h48v14zM46 38V27h28v11z"/><path d="M52 25V13M60 25V11M68 25V13" stroke="#191713" stroke-width="3"/><path d="M26 58q8 9 17 0 8 9 17 0 8 9 17 0 8 9 17 0" fill="none" stroke="#f3eede" stroke-width="3"/>',
  '<path d="M16 74V42h32l12-9V18h3V8h10v6h-8v4h-1v15l12 9h32v32z"/><path d="M26 74V52h7v22zM42 74V52h7v22zM72 74V52h7v22zM90 74V52h7v22zM57 74V54h7v20z" fill="#f3eede"/><circle cx="60.500" cy="43" r="4" fill="#f3eede"/>',
  '<path d="M36 34h46c8 8 8 30-4 38H44c-8-5-12-14-12-22-8 2-16-6-18-16l7-2c3 8 8 10 12 8zM50 30c2-8 18-8 20 0z"/><circle cx="60" cy="20" r="4"/><path d="M84 40c14-6 18 16-2 22" fill="none" stroke="#191713" stroke-width="5"/>',
  '<path d="M6 76l54-34 54 34z"/><path d="M36 26c10-5 26-5 38-3 3-5 8-7 13-7l5-4 1 6c3 4 3 9 0 12l-9 2c-3 4-5 6-8 7l-1 12h-5l-1-11H49l-1 11h-5l-2-13c-3-3-5-7-5-12z"/><circle cx="54" cy="29" r="5" fill="#f3eede"/><circle cx="68" cy="32" r="4" fill="#f3eede"/>',
  '<path d="M22 74v-7h15L53 12h14l16 55h15v7z"/><path d="M49 27h22l4 13H45zM41 52h38l3 10H38z" fill="#f3eede"/>',
];
const CAPTIONS = ['Our photographer was late.', 'Photo: a man who was nearby.', 'Not the actual scene.', 'Picture from a different story.', 'The scene, from memory.', 'Archive photo, possibly upside down.'];

let plates = 0;
/** A news photo: a silhouette under newspaper dots. Chosen by the headline's id, so everybody sees the same one. */
export function photo(id: number): HTMLElement {
  const dots = `fb-dots-${plates++}`;
  const pic = svg(
    '0 0 120 80',
    `<defs><pattern id="${dots}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="2" cy="2" r="1.050" fill="#f3eede"/></pattern></defs>
     <rect width="120" height="80" fill="#cfc8b5"/><path d="M0 52h120v28H0z" fill="#a8a08b"/><g fill="#191713">${SCENES[id % SCENES.length]}</g><rect width="120" height="80" fill="url(#${dots})" opacity=".5"/>`,
  );
  return h('span', { class: 'fb-photo', attrs: { 'aria-hidden': 'true' } }, pic, h('small', { text: CAPTIONS[(id * 7) % CAPTIONS.length]! }));
}
