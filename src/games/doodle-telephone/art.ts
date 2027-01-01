/** Artwork drawn in code: tin cans, the string, gold stars and the pictures of the start screen and the guide. */
import type { Stroke } from '../../party/draw';

export function svg(viewBox: string, body: string, cls = ''): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  s.innerHTML = body;
  return s;
}

let uid = 0;
/** A tin can (60 x 72) with its label in `color`; the part `.dt-can-fill` scales up from the bottom (--level, 0..1). */
export function can(color: string): SVGSVGElement {
  const id = `dt-can-${uid++}`;
  return svg(
    '0 0 60 72',
    `<clipPath id="${id}"><path d="M6 12v48q0 8 24 8t24-8V12z"/></clipPath>
    <path d="M6 12v48q0 8 24 8t24-8V12z" fill="#e9e4da"/>
    <g clip-path="url(#${id})"><g class="dt-can-fill"><rect x="6" y="6" width="48" height="64" fill="${color}"/><path d="M6 8q6-5 12 0t12 0 12 0 12 0v6H6z" fill="#fff" opacity=".35"/></g>
    <path d="M6 28q24 8 48 0M6 44q24 8 48 0" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="2.5"/><path d="M14 15v50" stroke="#fff" stroke-opacity=".45" stroke-width="5"/></g>
    <path d="M6 12v48q0 8 24 8t24-8V12" fill="none" stroke="#3b2a1a" stroke-width="2.5" stroke-linejoin="round"/>
    <ellipse cx="30" cy="11" rx="24" ry="7" fill="#d8dde2" stroke="#3b2a1a" stroke-width="2.5"/><ellipse cx="30" cy="12" rx="17" ry="4" fill="#8d949c"/>`,
    'dt-can',
  );
}

const STAR = 'M50 6q4 0 6 5l10 22 24 3q9 2 3 9L75 62l5 24q1 9-7 5L50 79 27 91q-8 4-7-5l5-24L7 45q-6-7 3-9l24-3 10-22q2-5 6-5z';
/** A gold sticker; `hole` = only the outline where one can go. */
export const star = (hole = false): SVGSVGElement =>
  hole
    ? svg('0 0 100 100', `<path d="${STAR}" fill="none" stroke="currentColor" stroke-width="5" stroke-dasharray="9 7" stroke-linecap="round"/>`, 'dt-star-art')
    : svg('0 0 100 100', `<path d="${STAR}" fill="#fff"/><path d="${STAR}" fill="#f3b61f" stroke="#8a5a00" stroke-width="4" stroke-linejoin="round" transform="translate(6 6) scale(.88)"/><path d="M36 42l12-22M30 50l-10-4" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".75"/>`, 'dt-star-art');

/** Two cans and a sagging string (320 x 96); the page rides on it via CSS (.dt-line .dt-rider). */
export const line = (): SVGSVGElement =>
  svg('0 0 320 60', '<path d="M4 10Q160 74 316 10" fill="none" stroke="#5f3d1e" stroke-width="5" stroke-linecap="round"/><path d="M4 10Q160 74 316 10" fill="none" stroke="#a9784a" stroke-width="3" stroke-dasharray="6 4"/>', 'dt-string');

const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, n = 24): number[] =>
  Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n).flatMap((t) => [Math.round(cx + Math.cos(t) * rx), Math.round(cy + Math.sin(t) * ry)]);
const TAU = Math.PI * 2;

/** "cat on a boat", as somebody in a hurry would draw it. */
export function catBoat(): Stroke[] {
  const wave = (y: number) => Array.from({ length: 33 }, (_, i) => [40 + i * 29, Math.round(y + Math.sin(i * 0.9) * 16)]).flat();
  const hull: number[] = [];
  for (let i = 0; i <= 12; i++) hull.push(...(i % 2 ? [300 + i * 38, 606] : [262 + i * 40, 512]));
  return [
    { c: 5, s: 2, p: hull },
    { c: 0, s: 1, p: [196, 480, 262, 628, 742, 628, 824, 480, 196, 480] },
    { c: 0, s: 1, p: [640, 478, 640, 150] },
    { c: 1, s: 1, p: [650, 158, 812, 420, 650, 424, 690, 260, 760, 400, 670, 400, 680, 320] },
    { c: 2, s: 2, p: arc(412, 348, 70, 56, 0, TAU) },
    { c: 2, s: 2, p: [380, 430, 430, 440, 400, 466, 462, 462] },
    { c: 0, s: 1, p: arc(412, 346, 104, 88, -Math.PI * 0.28, Math.PI * 1.28) },
    { c: 0, s: 1, p: [350, 276, 334, 196, 396, 258, 430, 258, 490, 196, 474, 276] },
    { c: 0, s: 1, p: [378, 336, 380, 344] },
    { c: 0, s: 1, p: [446, 336, 448, 344] },
    { c: 1, s: 1, p: [404, 372, 420, 372, 412, 382] },
    { c: 0, s: 0, p: [318, 352, 262, 340] },
    { c: 0, s: 0, p: [318, 378, 264, 390] },
    { c: 0, s: 0, p: [506, 352, 562, 340] },
    { c: 0, s: 0, p: [506, 378, 560, 390] },
    { c: 4, s: 1, p: wave(662) },
    { c: 4, s: 1, p: wave(716) },
    { c: 2, s: 1, p: arc(140, 130, 52, 52, 0, TAU) },
  ];
}
