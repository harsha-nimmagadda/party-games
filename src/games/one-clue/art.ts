/** Firefly Jar artwork: small SVG pieces drawn in code. Constant markup only, never player text. */
import { h } from '../../ui/dom';
import type { HistRow, Res } from './engine';

/** Glow made of stacked discs (no gradients or filters: cheap, and no ids to clash). */
const glow = (x: number, y: number, r: number): string =>
  `<circle cx="${x}" cy="${y}" r="${r * 2.6}" fill="#ffd447" opacity=".12"/><circle cx="${x}" cy="${y}" r="${r * 1.7}" fill="#ffd447" opacity=".25"/><circle cx="${x}" cy="${y}" r="${r}" fill="#ffe98a"/><circle cx="${x}" cy="${y}" r="${r * 0.5}" fill="#fffbe6"/>`;

function svg(viewBox: string, body: string, cls: string): HTMLElement {
  const el = h('span', { class: cls, attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="${viewBox}" focusable="false">${body}</svg>`;
  return el;
}

const WINGS = '<path d="M18 15C9 4 2 8 5 14c2 4 8 4 13 3z" fill="#cfeaf2" opacity=".75"/><path d="M22 15C31 4 38 8 35 14c-2 4-8 4-13 3z" fill="#cfeaf2" opacity=".75"/>';
const BUG = '<ellipse cx="20" cy="17" rx="4.4" ry="6" fill="#2a2140"/><circle cx="20" cy="10.5" r="3.2" fill="#3a2f55"/><path d="M18.6 8l-3-4M21.4 8l3-4" stroke="#8fa3b5" stroke-width="1.2" fill="none" stroke-linecap="round"/>';

/** One firefly: lit, or put out (grey, with a wisp of smoke). Both states are drawn so CSS can fade between them. */
export function firefly(): HTMLElement {
  return svg(
    '0 0 40 40',
    `<g class="oc-lit">${glow(20, 26, 6)}</g><g class="oc-dead"><circle cx="20" cy="26" r="5" fill="#526072" stroke="#8fa0b3" stroke-width="1.2"/><path d="M27 24c4-1 1-5 5-6" stroke="#a9b8c7" stroke-width="1.8" fill="none" stroke-linecap="round"/></g>${WINGS}${BUG}`,
    'oc-fly',
  );
}

/** Places for up to 30 lights inside the jar. */
const SPOTS: [number, number][] = [
  [60, 96], [42, 76], [78, 74], [50, 114], [75, 110], [60, 60], [38, 100], [84, 94], [44, 54], [76, 54],
  [60, 80], [36, 86], [86, 80], [62, 122], [40, 116], [82, 120], [52, 68], [70, 88], [52, 100], [70, 64],
  [34, 68], [88, 66], [68, 102], [48, 88], [56, 48], [66, 48], [34, 112], [88, 108], [60, 108], [44, 64],
];

const JAR_BACK = '<path d="M36 34h48v6c0 5 14 8 14 22v56c0 12-8 18-20 18H42c-12 0-20-6-20-18V62c0-14 14-17 14-22z" fill="#cfeaf2" fill-opacity=".13"/>';
const JAR_FRONT =
  '<path d="M36 34h48v6c0 5 14 8 14 22v56c0 12-8 18-20 18H42c-12 0-20-6-20-18V62c0-14 14-17 14-22z" fill="none" stroke="#cfeaf2" stroke-width="3" stroke-linejoin="round"/><path d="M32 64c0-8 6-12 9-15M32 72v26" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none" opacity=".55"/><path d="M34 34h52" stroke="#cfeaf2" stroke-width="5" stroke-linecap="round"/>';
const LID =
  '<g class="oc-lid"><rect x="33" y="16" width="54" height="14" rx="4" fill="#b98a4e" stroke="#6d4b22" stroke-width="2.5"/><path d="M42 18v10M51 18v10M60 18v10M69 18v10M78 18v10" stroke="#6d4b22" stroke-width="2" opacity=".6"/></g>';

export const jarMarkup = (lights: number): string =>
  JAR_BACK + SPOTS.map(([x, y], i) => `<g class="oc-spot${i < lights ? ' on' : ''}" style="--i:${i}">${glow(x, y, 4)}</g>`).join('') + JAR_FRONT + LID;

/** The jar with `lights` fireflies in it; `setJar` changes the number without redrawing. */
export function jar(lights: number): HTMLElement {
  return svg('10 8 100 132', jarMarkup(lights), 'oc-jar');
}
export function setJar(el: HTMLElement, lights: number): void {
  el.querySelectorAll('.oc-spot').forEach((s, i) => s.classList.toggle('on', i < lights));
}

// ---- lanterns ---------------------------------------------------------------------------------

export type LanternState = Res | 'now' | 'todo';

/** Drawn in a 20 x 28 box. Each state has its own shape, not only its own colour. */
export function lanternMarkup(st: LanternState): string {
  const lit = st === 'w';
  const line = lit ? '#7a4d0c' : st === 'todo' ? '#8096a6' : st === 'now' ? '#ffd447' : '#b9c8d4';
  const glass = lit ? '#ffd447' : st === 'now' ? '#23504c' : '#152b41';
  const frame = `<path d="M7 5a3 3 0 0 1 6 0" fill="none" stroke="${lit ? '#d9a13a' : line}" stroke-width="1.6"/><path d="M4.5 9L7 5.6h6L15.5 9z" fill="${lit ? '#c07a1e' : line}"/><rect x="4.5" y="9" width="11" height="13" rx="2.5" fill="${glass}" stroke="${line}" stroke-width="1.6"${st === 'b' ? ' stroke-dasharray="2.4 2"' : ''}/><path d="M5.5 24h9" stroke="${lit ? '#c07a1e' : line}" stroke-width="2.4" stroke-linecap="round"/>`;
  const mark =
    st === 'w'
      ? '<path d="M10 11.500c3 3 3 5 1.9 7a2.2 2.2 0 0 1-3.8 0c-1.1-2 .9-3.5 1.9-7z" fill="#fff6cf" stroke="#b36a12" stroke-width=".7"/>'
      : st === 'l' || st === 'b'
        ? '<path d="M7.6 13l4.8 5M12.4 13l-4.8 5" stroke="#ff9d8a" stroke-width="1.8" stroke-linecap="round"/>'
        : st === 'p'
          ? '<path d="M7.5 15.500h5" stroke="#cfeaf2" stroke-width="2" stroke-linecap="round"/>'
          : st === 'now'
            ? '<circle cx="10" cy="15.5" r="2" fill="#ffd447"/>'
            : '';
  return (lit ? '<circle cx="10" cy="15.5" r="10" fill="#ffd447" opacity=".22"/>' : '') + frame + mark;
}
export const lantern = (st: LanternState): HTMLElement => svg('0 0 20 28', lanternMarkup(st), `oc-lantern ${st}`);

// ---- the garden -------------------------------------------------------------------------------

const pathX = (t: number): number => 200 + Math.sin(0.5 + t * 8.2) * 168 * (1 - t * 0.5);
const pathY = (t: number): number => 176 - 92 * Math.pow(t, 0.85);
const pathW = (t: number): number => 22 - 14 * t;

/** The garden path at night: one glowing lantern per card won, small dark posts for the cards lost. */
export function garden(history: HistRow[], cards: number): HTMLElement {
  const won = history.filter((x) => x.r === 'w').length;
  let edge = '';
  let way = '';
  for (let k = 0; k < 60; k++) {
    const t = k / 60;
    const d = `M${pathX(t).toFixed(1)} ${pathY(t).toFixed(1)}L${pathX(t + 1 / 60).toFixed(1)} ${pathY(t + 1 / 60).toFixed(1)}`;
    edge = `<path d="${d}" stroke="#8f8871" stroke-width="${(pathW(t) + 2.5).toFixed(1)}"/>${edge}`;
    way = `<path d="${d}" stroke="#6f6a5c" stroke-width="${pathW(t).toFixed(1)}"/>${way}`;
  }
  const posts: string[] = [];
  for (let i = cards - 1; i >= 0; i--) {
    const t = cards > 1 ? (i / (cards - 1)) * 0.93 + 0.04 : 0.3;
    const k = 1.45 - t * 0.75;
    const x = pathX(t);
    const y = pathY(t) - pathW(t) / 2 - 1;
    const r = history[i]?.r;
    posts.push(
      r === 'w'
        ? `<g class="oc-post lit" style="--i:${history.slice(0, i).filter((q) => q.r === 'w').length}"><ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(17 * k).toFixed(1)}" ry="${(5 * k).toFixed(1)}" fill="#ffd447" opacity=".2"/><g transform="translate(${(x - 10 * k).toFixed(1)} ${(y - 26 * k).toFixed(1)}) scale(${k.toFixed(2)})">${lanternMarkup('w')}</g></g>`
        : `<path class="oc-post" d="M${x.toFixed(1)} ${y.toFixed(1)}v${(-9 * k).toFixed(1)}" stroke="#7f95a3" stroke-width="${(2.2 * k).toFixed(1)}" stroke-linecap="round"/>`,
    );
  }
  const stars = [[24, 20], [70, 38], [118, 14], [160, 34], [214, 16], [262, 40], [300, 12], [384, 60], [40, 62], [250, 62]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1 : 1.6}" fill="#e8f4f8"/>`).join('');
  const el = svg(
    '0 0 400 190',
    `<rect width="400" height="190" fill="#0b1b33"/>${stars}<circle cx="345" cy="34" r="17" fill="#f4eecb"/><circle cx="337" cy="29" r="15" fill="#0b1b33"/>
    <path d="M0 98q60-34 130-14t150-8 120 10v110H0z" fill="#123338"/><path d="M0 112q90-26 200-12t200-8v98H0z" fill="#17443f"/>
    <path d="M14 104c-14-4-12-22 2-24 2-16 26-16 28 0 14 2 14 20 2 24zM352 98c-12-4-10-20 2-22 2-14 22-14 26 0 12 2 12 18 2 22z" fill="#0e2b2f"/>
    <g fill="none" stroke-linecap="round">${edge}${way}</g>
    ${posts.join('')}`,
    'oc-garden',
  );
  el.removeAttribute('aria-hidden');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `Garden path with ${won} of ${cards} lanterns lit`);
  return el;
}
