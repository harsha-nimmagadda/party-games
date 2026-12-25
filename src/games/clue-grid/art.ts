/** Low Tide artwork: small hand-inked symbols, all drawn here as SVG. They use currentColor, so the CSS tints them. */
import { SAND, TRAP } from './engine';

export type Sym = 'gem' | 'shell' | 'sand' | 'whirl' | 'shovel' | 'flag' | 'compass' | 'key';

const S = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
const PATHS: Record<Sym, string> = {
  gem: `<path d="M7 3.5h10l4.5 6.2L12 21 2.5 9.7z" fill="currentColor" fill-opacity=".28"/><path d="M7 3.5h10l4.5 6.2L12 21 2.5 9.7zM2.5 9.7h19M7 3.5l2 6.2L12 21l3-11.3 2-6.2M9 9.7l3-6.2 3 6.2" ${S}/>`,
  shell: `<path d="M12 21c-1.6 0-2.6-.7-3-1.7C5 17.5 2.3 14.5 2.3 11 2.3 6.3 6.7 3 12 3s9.7 3.3 9.7 8c0 3.5-2.7 6.5-6.7 8.3-.4 1-1.4 1.7-3 1.7z" fill="currentColor" fill-opacity=".28"/><path d="M12 21c-1.6 0-2.6-.7-3-1.7C5 17.5 2.3 14.5 2.3 11 2.3 6.3 6.7 3 12 3s9.7 3.3 9.7 8c0 3.5-2.7 6.5-6.7 8.3-.4 1-1.4 1.7-3 1.7zM12 3v15.5M7 4.5l3 14M17 4.5l-3 14M3.2 8l5.8 10M20.8 8 15 18" ${S}/>`,
  sand: `<path d="M3 15c2.5-3 5-3 7.5-1s5.5 2 10.5-1M5 19.5c3-1.5 6-1.5 9 0" ${S}/><g fill="currentColor"><circle cx="7" cy="8" r="1.3"/><circle cx="12.5" cy="6" r="1.3"/><circle cx="17" cy="9" r="1.3"/></g>`,
  whirl: `<path d="M12 12.2c.9-.9 2.3 0 2 1.3-.4 1.9-3.1 2.2-4.3.6-1.7-2.2-.2-5.5 2.7-5.8 3.9-.4 6.5 3.3 5.3 6.8-1.5 4.2-7.2 5.2-10.5 2.3C3 14.1 4 7.3 8.6 4.7 12 2.8 16.2 3 19.3 5.4" ${S} stroke-width="2.2"/>`,
  shovel: `<path d="M4 20c-.7-3 .4-5.7 2.6-7.4l4.8 4.8C9.7 19.6 7 20.7 4 20z" fill="currentColor"/><path d="m9 15 8.5-8.5M15 4l5 5" ${S} stroke-width="2.2"/>`,
  flag: `<path d="M5 22V3" ${S}/><path d="M5 3.5 20 8 5 13z" fill="currentColor"/>`,
  compass: `<circle cx="12" cy="12" r="9.5" ${S}/><path d="m12 4.5 2.3 7.5L12 19.5 9.7 12z" fill="currentColor"/>`,
  key: `<circle cx="7.5" cy="12" r="4" ${S}/><path d="M11.5 12H21v4M17 12v3" ${S}/>`,
};

export const symMarkup = (s: Sym): string => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${PATHS[s]}</svg>`;

/** An inline symbol. Static markup from this file only. */
export function sym(s: Sym, cls = ''): HTMLElement {
  const el = document.createElement('i');
  el.className = `cg-sym ${cls}`.trim();
  el.innerHTML = symMarkup(s);
  return el;
}

/** Symbol for a key value (0 / 1 = crews, sand, whirlpool). */
export const symOf = (kind: number): Sym => (kind === TRAP ? 'whirl' : kind === SAND ? 'sand' : kind === 1 ? 'shell' : 'gem');

/** Map words are stored in capitals; "Butterfly" is narrower than "BUTTERFLY" and so can be set larger. */
export const nice = (w: string): string => (w.toLowerCase() === 'icecream' ? 'Ice cream' : w.charAt(0) + w.slice(1).toLowerCase());

// ---- fitting words into tiles -------------------------------------------------------------------

const FACE = '"Cabin Condensed", "Arial Narrow", sans-serif';
let pen: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();

/** Forget measured widths (call when the web font arrives). */
export const clearWidths = (): void => widths.clear();

/** Largest font size (px, up to `max`) at which `word` fits in `room` px. */
export function fitSize(word: string, room: number, max: number): number {
  let w = widths.get(word);
  if (w === undefined) {
    pen ??= document.createElement('canvas').getContext('2d');
    if (pen) pen.font = `600 100px ${FACE}`;
    w = pen ? pen.measureText(word).width / 100 : word.length * 0.46;
    widths.set(word, w);
  }
  return Math.max(8, Math.min(max, Math.floor((room / w) * 4) / 4));
}

// ---- title art ------------------------------------------------------------------------------------

const place = (s: Sym, x: number, y: number, size: number, color: string, turn = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size / 24}) translate(-12 -12)" style="color:${color}">${PATHS[s]}</g>`;
const tile = (x: number, y: number, fill: string, s: Sym | null, ink = '#fff3dc', turn = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${turn})"><rect x="-17" y="-15" width="34" height="30" rx="5" fill="${fill}" stroke="#3a2a1a" stroke-width="1.6"/>${s ? place(s, 0, 0, 21, ink) : ''}</g>`;
const pebble = (x: number, y: number, r: number, c: string) =>
  `<ellipse cx="${x + 1.5}" cy="${y + 3}" rx="${r * 1.25}" ry="${r}" fill="#2b2a33" opacity=".25"/><ellipse cx="${x}" cy="${y}" rx="${r * 1.25}" ry="${r}" fill="${c}" stroke="#3a2a1a" stroke-width="1.4"/><path d="M${x - r * 0.7} ${y - r * 0.3}q${r * 0.6} ${-r * 0.5} ${r * 1.3} 0" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/>`;

/** The chart on the start page. */
export const heroMarkup = `<svg viewBox="0 0 360 196" role="img" aria-label="Clue Grid">
  <path d="M26 24Q96 10 180 17T336 22Q350 60 341 100T334 176Q250 189 178 182T28 178Q14 140 21 100T26 24Z" fill="#2b2a33" opacity=".2" transform="translate(3 5)"/>
  <path d="M26 24Q96 10 180 17T336 22Q350 60 341 100T334 176Q250 189 178 182T28 178Q14 140 21 100T26 24Z" fill="#f3e3bd" stroke="#6b4a22" stroke-width="2"/>
  <path d="M34 32Q100 19 180 25T328 30Q340 64 332 100T326 168Q250 180 178 174T36 170Q23 138 30 100T34 32Z" fill="none" stroke="#6b4a22" stroke-opacity=".5" stroke-width="1"/>
  <g fill="none" stroke="#1f6f78" stroke-opacity=".5" stroke-width="1.5" stroke-linecap="round"><path d="M46 62q6-5 12 0t12 0M50 71q6-5 12 0M286 50q6-5 12 0t12 0M296 59q6-5 12 0M150 160q6-5 12 0t12 0"/></g>
  <path d="M60 142C90 118 116 158 148 134S208 110 226 132 276 150 298 118" fill="none" stroke="#a5341f" stroke-width="2.6" stroke-dasharray="2 8" stroke-linecap="round"/>
  <path d="m292 108 14 14m0-14-14 14" stroke="#a5341f" stroke-width="4.5" stroke-linecap="round"/>
  ${place('compass', 60, 142, 30, '#3a2a1a', 24)}
  <text x="180" y="83" text-anchor="middle" font-family="'IM Fell English SC', Georgia, serif" font-size="56" fill="#2b2a33">Clue Grid</text>
  <path d="M92 96q44-7 88-3t88-2" fill="none" stroke="#6b4a22" stroke-width="1.6" stroke-linecap="round"/>
  ${tile(116, 121, '#c5402e', 'gem', '#fff3dc', -5)}${tile(158, 124, '#f7e9c6', null, '', 3)}${tile(200, 119, '#124e58', 'shell', '#fff3dc', -2)}${tile(242, 124, '#4b2e83', 'whirl', '#fff3dc', 5)}
  ${place('shovel', 158, 118, 30, '#6b4a22', -8)}
  ${pebble(24, 22, 9, '#9a9184')}${pebble(338, 24, 8, '#7f8a88')}${pebble(332, 176, 10, '#a89a84')}${pebble(30, 176, 8, '#8b8f96')}
</svg>`;
