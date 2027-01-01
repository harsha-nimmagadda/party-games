/** Drawings, made in code. All decorative: words next to them say the same. */
import { h } from '../../ui/dom';

const svg = (cls: string, box: string, inner: string): HTMLElement => {
  const el = h('span', { class: cls, attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="${box}" fill="none">${inner}</svg>`;
  return el;
};

const TICKS = Array.from({ length: 12 }, (_, i) => `<path d="M50 9v${i % 3 ? 6 : 11}" stroke="#20283a" stroke-width="${i % 3 ? 3 : 5}" transform="rotate(${i * 30} 50 50)"/>`).join('');
const FACE = `<circle cx="50" cy="50" r="46" fill="#f4e8cf" stroke="#0d1017" stroke-width="7"/>${TICKS}`;
const HUB = '<circle cx="50" cy="50" r="5" fill="#b23a48"/>';

/** The station clock: its hand moves once a second and stands still when the clock is stopped. */
export class StationClock {
  readonly el = svg('uc-clock', '0 0 100 100', `${FACE}<g class="uc-hand"><path d="M50 56V15" stroke="#b23a48" stroke-width="6" stroke-linecap="round"/></g>${HUB}`);
  private hand = this.el.querySelector<SVGGElement>('.uc-hand')!;

  set(leftMs: number): void {
    this.hand.style.transform = `rotate(${-Math.ceil(leftMs / 1000) * 6}deg)`;
  }
}

export const ticketArt = (kind: 'hold' | 'real' | 'blank'): HTMLElement =>
  svg(
    'uc-art',
    '0 0 120 90',
    kind === 'hold'
      ? '<g transform="rotate(-6 60 40)"><path d="M14 16h92v14a7 7 0 0 0 0 14v14H14V44a7 7 0 0 0 0-14z" fill="#f4e8cf"/><path d="M14 16h92v9H14z" fill="#b23a48"/><path d="M28 38h38M28 48h26" stroke="#20283a" stroke-width="4"/></g><path d="M70 86c-9-5-15-13-18-21-2-5 4-8 7-4l6 8V43c0-6 8-6 8 0v15l17 4c6 1 8 5 7 10l-3 14z" fill="#ffd166" stroke="#0d1017" stroke-width="3" stroke-linejoin="round"/>'
      : `<g transform="rotate(-6 60 45)"><path d="M10 18h100v18a8 8 0 0 0 0 16v20H10V52a8 8 0 0 0 0-16z" fill="#f4e8cf"/><path d="M10 18h100v10H10z" fill="#b23a48"/>${kind === 'real' ? '<path d="M26 42h52M26 54h36" stroke="#20283a" stroke-width="6"/>' : '<path d="M26 42h52M26 54h36" stroke="#8a7c63" stroke-width="3" stroke-dasharray="5 6"/>'}</g>`,
  );

export const askArt = (): HTMLElement =>
  svg('uc-art', '0 0 120 90', '<path d="M12 14h58v34H38L26 60V48H12z" fill="#f4e8cf"/><path d="M50 40h58v32H96v12L84 72H50z" fill="#ffd166"/><path d="M34 27c0-8 14-8 14 0 0 5-7 5-7 10M41 42v1" stroke="#20283a" stroke-width="5" stroke-linecap="round"/><path d="M62 56h34" stroke="#20283a" stroke-width="5" stroke-linecap="round"/>');

export const whistleArt = (): HTMLElement =>
  svg('uc-art', '0 0 120 90', '<path d="M34 38h66v16H74a22 22 0 1 1-40-6z" fill="#b23a48" stroke="#0d1017" stroke-width="3" stroke-linejoin="round"/><circle cx="52" cy="60" r="8" fill="#0d1017"/><path d="M62 28l4-14M78 28l10-12M46 28l-6-12" stroke="#ffd166" stroke-width="5" stroke-linecap="round"/>');

const LETTERS = [...'UNDERCOVER'];

/** Start screen: the hall at midnight, the board, the night train and one blank ticket. */
export const stationScene = (): string => {
  const cells = LETTERS.map((c, i) => `<g transform="translate(${62 + i * 52} 84)"><rect width="48" height="62" rx="4" fill="#1e2431"/><text x="24" y="50" font-size="52" text-anchor="middle" fill="#ffd166" font-family="Staatliches, sans-serif">${c}</text><path d="M0 31h48" stroke="#0d1017" stroke-width="2.500"/></g>`).join('');
  const arch = (x: number): string => `<path d="M${x} 250V120a70 70 0 0 1 140 0v130" fill="#2a3550"/><path d="M${x + 70} 52v198M${x} 130h140M${x} 190h140" stroke="#20283a" stroke-width="5"/>`;
  const windows = Array.from({ length: 7 }, (_, i) => `<rect x="${176 + i * 62}" y="232" width="44" height="26" rx="4" fill="#ffd166"/>`).join('');
  return `<svg viewBox="0 0 640 320" role="img" aria-label="Undercover" preserveAspectRatio="xMidYMid slice"><rect width="640" height="320" fill="#20283a"/>${[20, 250, 480].map(arch).join('')}
    <rect x="44" y="62" width="552" height="106" rx="8" fill="#0d1017"/><path d="M120 0v62M520 0v62" stroke="#0d1017" stroke-width="6"/>${cells}
    <g transform="translate(320 32) scale(.5) translate(-50 -50)">${FACE}<path d="M50 54V24M50 54V14" stroke="#20283a" stroke-width="6" stroke-linecap="round"/>${HUB}</g>
    <path d="M106 286v-36q0-34 44-38h490v74z" fill="#0d1017"/><path d="M122 256q2-26 32-28v28z" fill="#ffd166"/>${windows}<path d="M106 270h534" stroke="#b23a48" stroke-width="6"/><circle cx="118" cy="276" r="5" fill="#fff6dc"/>
    <path d="M0 286h640v34H0z" fill="#171d2b"/><path d="M0 291h640" stroke="#ffd166" stroke-width="5" stroke-dasharray="26 16"/>
    <g transform="translate(26 196) rotate(-12)"><path d="M0 0h122v24a10 10 0 0 0 0 20v26H0V44a10 10 0 0 0 0-20z" fill="#f4e8cf"/><path d="M0 0h122v13H0z" fill="#b23a48"/><text x="61" y="55" font-size="40" text-anchor="middle" fill="#b23a48" font-family="Staatliches, sans-serif">? ? ?</text></g></svg>`;
};
