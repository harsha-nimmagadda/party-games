/** Everything drawn for the paint shop: lid, brush, drops, tins and the wall on the start screen. SVG in code. */
import { h } from '../../ui/dom';

/** The colour families of the chart, light to strong. The odd one is never used before a Blender is public. */
export const SHADES = [
  ['#e07a5f', '#d96f55', '#cf654c', '#e58a70'],
  ['#7fa99b', '#6f9c8d', '#5f8f80', '#90b7aa'],
  ['#f2cc8f', '#edc07a', '#e8b566', '#f5d8a6'],
  ['#c9bdac', '#beb09d', '#b3a48f', '#d5cbbd'],
] as const;
/** Stroke colour of the n-th clue: says nothing but the turn order. */
export const strokeColor = (i: number): string => SHADES[i % 4]![Math.floor(i / 4) % 2 === 0 ? 0 : 3]!;

export function svg(view: string, body: string, cls: string): HTMLElement {
  const el = h('span', { class: cls, attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="${view}" fill="none">${body}</svg>`;
  return el;
}

const INK = '#2e2b28';
export const lidArt = (): HTMLElement =>
  svg('0 0 48 48', `<circle cx="24" cy="24" r="21" fill="#d9d4c8" stroke="${INK}" stroke-width="2.500"/><circle cx="24" cy="24" r="15.500" fill="#f8f6f1" stroke="${INK}" stroke-width="2"/><path d="M15 24s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6z" stroke="${INK}" stroke-width="2.200" stroke-linejoin="round"/><circle cx="24" cy="24" r="2.600" fill="${INK}"/>`, 'bi-lid');

export const brushArt = (): HTMLElement =>
  svg('0 0 32 32', `<path d="M21 3l8 8-9 9-8-8z" fill="#f2cc8f" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><path d="M12 12l8 8-3.500 3.500c-3 3-8 5-13.500 5 0-5 2-10 5-13z" fill="#e07a5f" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`, 'bi-brush');

const DROP = 'M8 1c3.500 5 6 8 6 11.500a6 6 0 0 1-12 0C2 9 4.500 6 8 1z';
/** One drop per vote. From ten on, the number beside them has to do. */
export function drops(n: number): HTMLElement {
  const el = h('span', { class: 'bi-drops', attrs: { 'aria-hidden': 'true' } });
  for (let i = 0; i < Math.min(n, 9); i++) {
    const d = svg('0 0 16 20', `<path d="${DROP}" fill="#2e2b28"/>`, 'bi-drop');
    d.style.setProperty('--d', `${250 + i * 130}ms`);
    el.append(d);
  }
  return el;
}

/** Paint running down from the top edge of whatever it is put in. */
export function runs(): HTMLElement {
  const el = h('span', { class: 'bi-runs', attrs: { 'aria-hidden': 'true' } });
  for (const [x, w, len, d] of [[2, 7, 62, 0], [12, 4, 38, 260], [20, 9, 84, 90], [33, 5, 50, 340], [43, 4, 30, 200], [70, 5, 44, 120], [79, 9, 90, 40], [91, 6, 58, 300]] as const) {
    const i = h('i');
    i.style.cssText = `left:${x}%;width:${w}%;height:${len}%;--d:${d}ms`;
    el.append(i);
  }
  return el;
}

const tin = (x: number, y: number, c: string): string =>
  `<g transform="translate(${x} ${y})"><path d="M0 12v40c0 7 54 7 54 0V12" fill="#fff" stroke="${INK}" stroke-width="2.500"/><path d="M0 22v18c0 7 54 7 54 0V22c0 7-54 7-54 0z" fill="${c}"/><path d="M0 22v18c0 7 54 7 54 0V22" stroke="${INK}" stroke-width="2"/><ellipse cx="27" cy="12" rx="27" ry="7.500" fill="#d9d4c8" stroke="${INK}" stroke-width="2.500"/><ellipse cx="27" cy="12" rx="21" ry="5" fill="${c}" stroke="${INK}" stroke-width="2"/></g>`;

const stroke = (y: number, c: string, from: number, to: number): string =>
  `<path d="M${from} ${y}C${from + 70} ${y - 5} ${to - 120} ${y + 4} ${to} ${y - 1}" stroke="${c}" stroke-width="27"/><path d="M${from} ${y - 9}C${from + 90} ${y - 13} ${to - 90} ${y - 5} ${to} ${y - 9}M${from} ${y + 7}C${from + 60} ${y + 2} ${to - 130} ${y + 11} ${to} ${y + 6}" stroke="#fff" stroke-opacity=".2" stroke-width="2"/>`;

/** Start screen: four coats of the same wall, and one of them in the wrong colour. */
export const heroScene = (): string =>
  `<svg viewBox="0 0 360 196" fill="none" role="img" aria-label="A painted wall. One stroke is in the wrong colour and is running.">
  <rect x="-300" width="960" height="196" fill="#fbfaf6"/>
  ${stroke(76, '#e07a5f', -310, 670)}${stroke(105, '#7fa99b', -310, 670)}${stroke(134, '#f2cc8f', -310, 670)}${stroke(163, '#c9bdac', -310, 670)}
  <g><path d="M196 104c30-4 78 4 126 0 9 0 9 2 4 5l7 4-6 4 5 4c-40 4-92-3-132 1l-8-4 5-4-7-4z" fill="#8d5a97"/><path d="M222 112h11v46a5.500 5.500 0 0 1-11 0zM262 112h8v26a4 4 0 0 1-8 0zM292 112h13v58a6.500 6.500 0 0 1-13 0z" fill="#8d5a97"/><path d="M225 126v26M296 124v38" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/></g>
  <text x="20" y="46" font-family="Syne, sans-serif" font-weight="800" font-size="35" fill="${INK}">Blend In</text>
  ${tin(26, 134, '#e07a5f')}${tin(90, 140, '#8d5a97')}
  </svg>`;

/** Step pictures of the guide. */
const card = (x: number, y: number, c: string, mark = ''): string => `<g transform="translate(${x} ${y})"><rect width="30" height="27" rx="2" fill="#fff" stroke="${INK}" stroke-width="1.800"/><rect x="1" y="1" width="28" height="15" fill="${c}"/><path d="M5 21.500h14" stroke="${INK}" stroke-width="2"/>${mark}</g>`;
export const stepArt = [
  (): HTMLElement => svg('0 0 150 72', [0, 1, 2, 3].map((i) => card(4 + i * 36, 6, SHADES[0][i]!) + card(4 + i * 36, 39, SHADES[1][i]!)).join('') + `<circle cx="93" cy="44" r="17" fill="#f8f6f1" stroke="${INK}" stroke-width="2.200"/><path d="M83 44s4-6.500 10-6.500S103 44 103 44s-4 6.500-10 6.500S83 44 83 44z" stroke="${INK}" stroke-width="2"/><circle cx="93" cy="44" r="2.800" fill="${INK}"/>`, 'bi-step'),
  (): HTMLElement => svg('0 0 150 72', `<path d="M10 17h78" stroke="#e07a5f" stroke-width="15"/><path d="M10 37h104" stroke="#7fa99b" stroke-width="15"/><path d="M10 57h60" stroke="#f2cc8f" stroke-width="15"/><path d="M118 36l20-20 7 7-20 20z" fill="#f2cc8f" stroke="${INK}" stroke-width="2"/><path d="M118 36l7 7c-4 6-10 8-17 8 0-7 4-12 10-15z" fill="#7fa99b" stroke="${INK}" stroke-width="2"/>`, 'bi-step'),
  (): HTMLElement => svg('0 0 150 72', `<path d="M8 20h134" stroke="#e07a5f" stroke-width="16"/><path d="M8 42h134" stroke="#7fa99b" stroke-width="16"/><path d="M52 12h48v16H92v24a4 4 0 0 1-8 0V28h-9v34a4.500 4.500 0 0 1-9 0V28H52z" fill="#8d5a97"/><path d="M71 20h10" stroke="#fff" stroke-width="2.500"/>`, 'bi-step'),
];
