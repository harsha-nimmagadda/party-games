/** Cut paper, drawn in code: houses, the sky in layers, role marks, lanterns. Colours come from theme.css (ww-* classes). */
import { h } from '../../ui/dom';

const svg = (box: string, body: string, attrs = ''): string => `<svg viewBox="${box}" aria-hidden="true" focusable="false" ${attrs}>${body}</svg>`;

export function art(cls: string, markup: string): HTMLElement {
  const el = h('span', { class: cls, attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = markup; // only markup from this file, never player text
  return el;
}

// ---- houses ---------------------------------------------------------------------------------------

const pane = (x: number, y: number, w = 13, t = 13): string =>
  `<g><rect class="ww-dark" x="${x}" y="${y}" width="${w}" height="${t}"/><rect class="ww-lit" x="${x}" y="${y}" width="${w}" height="${t}"/><path class="ww-bar" d="M${x + w / 2} ${y}v${t}M${x} ${y + t / 2}h${w}"/></g>`;
const door = (x: number, y: number): string => `<path class="ww-door" d="M${x} 66V${y + 6}q6-7 12 0V66z"/>`;

/** Four cuts of the same house, so that a street does not look stamped. */
const HOUSES = [
  `<path class="ww-roof" d="M66 8h9v16h-9z"/><path class="ww-wall" d="M17 32h62v34H17z"/><path class="ww-roof" d="M8 37L48 5l40 32-4 4H12z"/><path class="ww-cut" d="M25 33l6-5M37 33l6-5M49 33l6-5M61 33l6-5M37 24l5-4M50 24l5-4"/>${pane(23, 45)}${pane(60, 45)}${door(42, 44)}`,
  `<path class="ww-roof" d="M22 6h9v14h-9z"/><path class="ww-wall" d="M13 32h70v34H13z"/><path class="ww-roof" d="M5 37l15-23h56l15 23-3 4H8z"/><path class="ww-cut" d="M20 33l5-7M33 33l5-7M46 33l5-7M59 33l5-7M72 33l5-7M30 21h9M50 21h9"/>${pane(19, 46)}${pane(38, 46)}${door(61, 45)}`,
  `<path class="ww-wall" d="M22 30h52v36H22z"/><path class="ww-roof" d="M13 36L48 1l35 35-3 4H16z"/><path class="ww-cut" d="M28 32l6-7M41 32l6-7M54 32l6-7M41 20l4-5M52 20l4-5"/>${pane(28, 45, 12)}${pane(56, 45, 12)}${door(42, 46)}`,
  `<path class="ww-roof" d="M25 5h9v18h-9z"/><path class="ww-wall" d="M15 34h66v32H15z"/><path class="ww-roof" d="M6 39L36 9l20 12L90 36l-3 5H9z"/><path class="ww-cut" d="M20 35l6-6M33 35l6-6M46 35l6-6M59 35l6-5M34 22l5-5"/>${door(20, 46)}${pane(40, 47)}${pane(60, 47)}`,
];
export const house = (seat: number): string => svg('0 0 96 66', HOUSES[(seat * 7 + (seat >> 2)) % 4]!);

export const LANTERN = svg('0 0 14 20', '<path class="ww-lan-top" d="M7 0v3M3 5l2-2h4l2 2z"/><path class="ww-lan-glow" d="M2.5 5h9v10h-9z"/><path class="ww-lan-top" d="M2 15h10v3H2zM7 5v10"/>');

// ---- role marks: one line weight, one ink, for every role --------------------------------------------

const MARKS = [
  // villager: a lit cottage loaf of a hat and a rake
  'M10 21h20M14 21q0-10 6-10t6 10M37 8v33M31 8v7h12V8M14 27q6 5 12 0M12 41q0-9 8-9t8 9',
  // werewolf
  'M9 8l6 13M39 8l-6 13M9 8l9 6q6-2 12 0l9-6M15 21l-6 9 9 3 6 9 6-9 9-3-6-9M18 24l4 2M30 24l-4 2M22 35h4',
  // seer: an open eye with rays
  'M5 27q19-20 38 0-19 18-38 0zM24 20a7 7 0 1 0 .1 0M24 26v2M24 4v6M9 9l4 6M39 9l-4 6',
  // healer: a sprig in a bowl
  'M9 29h30q-2 13-15 13T9 29zM24 29V7M24 15q-10 1-11-8 10-1 11 8zM24 22q10 1 11-8-10-1-11 8z',
  // hunter: bow and arrow
  'M14 6q24 6 28 28M14 6l28 28M7 41L33 15M25 14h9v9M7 41v-7M7 41h7',
];
export const roleMark = (r: number): HTMLElement => art('ww-mark', svg('0 0 48 48', `<path d="${MARKS[r]!}"/>`));

export const KEYHOLE = svg('0 0 48 48', '<path d="M11 44V17q13-17 26 0v27z"/><path class="ww-key" d="M24 20a5 5 0 0 0-2.5 9.300L20 38h8l-1.5-8.700A5 5 0 0 0 24 20z"/>');

// ---- the sky ------------------------------------------------------------------------------------------

/** Stars at fixed places: small cuts, not dots. */
const STARS = [[30, 30], [92, 62], [150, 24], [214, 70], [268, 34], [322, 84], [384, 26], [436, 60], [492, 22], [548, 72], [604, 40], [668, 86], [716, 24], [768, 58]]
  .map(([x, y], i) => `<path d="M${x} ${y! - (i % 3) - 3}l1.4 2.6 2.6 1.4-2.6 1.4-1.4 2.6-1.4-2.6-2.6-1.4 2.6-1.400z"/>`)
  .join('');
const wide = (cls: string, body: string): HTMLElement => art(cls, svg('0 0 800 200', body, 'preserveAspectRatio="xMidYMax slice"'));

const FIR = (x: number, y: number, k: number): string => `M${x} ${y}l${-9 * k} ${16 * k}h${5 * k}l${-8 * k} ${14 * k}h${24 * k}l${-8 * k} ${-14 * k}h${5 * k}z`;
const ROOFS = 'M0 200V150l26-24 26 24h14v-10l30-26 30 26v12h20l10-14h40l12 14h16v-16l24-28 24 28v14h22l34-26 32 24h18v-12h40l12 12h20l24-32 26 32h14l12-16h46l12 16h18v-10l30-26 28 26v12h20l26-22 26 22H800V200z';
const LIGHTS = [[22, 156], [92, 148], [100, 168], [168, 162], [246, 150], [300, 166], [372, 162], [450, 152], [520, 164], [586, 150], [640, 168], [690, 160], [760, 168]].map(([x, y]) => `<path d="M${x} ${y}h8v10h-8z"/>`).join('');

/**
 * The strip of sky above the village. Night and day are sheets of paper that slide past each other; the moon (or sun) is moved
 * with progress(). Everybody sees the same one.
 */
export class Sky {
  readonly el: HTMLElement;
  private orb = h('span', { class: 'ww-orb' }, h('i', { class: 'ww-moon' }), h('i', { class: 'ww-sun' }));
  private title = h('h3', { class: 'ww-title' });
  private sub = h('p', { class: 'ww-sub' });

  constructor() {
    this.el = h(
      'header',
      { class: 'ww-sky' },
      h(
        'span',
        { class: 'ww-layers', attrs: { 'aria-hidden': 'true' } },
        wide('ww-stars', STARS),
        this.orb,
        wide('ww-far', '<path d="M0 130q90-70 190-20t210-20 210 24 190-34v120H0z"/>'),
        wide('ww-firs', `<path d="${[20, 60, 96, 330, 366, 520, 556, 590, 742, 780].map((x, i) => FIR(x, 92 + (i % 3) * 8, 1.1 + (i % 2) * 0.3)).join('')}M0 138q200-26 400 0t400-4v66H0z"/>`),
        wide('ww-near', `<path d="${ROOFS}"/><g class="ww-lights">${LIGHTS}</g>`),
      ),
      h('div', { class: 'ww-words' }, this.title, this.sub),
    );
  }

  say(title: string, sub: string): void {
    if (this.title.textContent !== title) this.title.textContent = title;
    if (this.sub.textContent !== sub) this.sub.textContent = sub;
    this.sub.hidden = !sub;
  }

  /** 0 = rising on the left of its way, 1 = going down. */
  progress(x: number): void {
    const p = Math.max(0, Math.min(1, x));
    this.orb.style.transform = `translate(${(p * 100).toFixed(1)}%, ${(-Math.sin(Math.PI * (0.18 + p * 0.7)) * 34 + 30).toFixed(1)}%)`;
  }
}

// ---- start page and guide ----------------------------------------------------------------------------------

/** The approved sketch, in full: night over the roofs, and somebody between the houses. */
export const heroScene = (): string =>
  svg(
    '0 0 400 250',
    `<path fill="#161a2e" d="M0 0h400v250H0z"/><g fill="#f1e6c8" transform="scale(.5)">${STARS}</g>
    <circle cx="300" cy="72" r="46" fill="#f1e6c8"/><g fill="none" stroke="#cdbd94" stroke-width="3" stroke-linecap="round"><path d="M276 54q8-8 16-5M318 88q8 2 13-6M284 92q5 5 12 4M316 52l6 4M270 74l6 2"/></g>
    <path fill="#26304d" d="M0 170q50-48 118-16t142-22 140 18v110H0z"/>
    <path fill="#1d2640" d="${[14, 44, 196, 222, 372].map((x, i) => FIR(x, 120 + (i % 2) * 10, 1.1)).join('')}"/>
    <path fill="#3d2331" d="M0 250v-62l26-25 26 25h10v-12l34-34 34 34v16h16l12-18h48l12 18h10v-14l34-36 34 36v14h18l10-14h40l12 14h24v64z"/>
    <path fill="none" stroke="#6b4252" stroke-width="2.5" stroke-linecap="round" d="M14 182l8-7M30 182l8-7M78 168l9-8M96 168l9-8M114 168l9-8M96 154l7-6M172 182l6-8M190 182l6-8M208 182l6-8M262 170l8-9M280 170l8-9M298 170l8-9M280 154l7-7M352 186l6-8M370 186l6-8"/>
    <g fill="#ffb84d"><path d="M20 196h12v14H20zM82 184h12v15H82zM104 184h12v15h-12zM170 200h12v14h-12zM266 188h12v15h-12zM290 188h12v15h-12zM356 200h12v14h-12z"/></g>
    <path stroke="#3d2331" stroke-width="2" d="M26 196v14M88 184v15M110 184v15M176 200v14M272 188v15M296 188v15M362 200v14M20 203h12M82 191h12M104 191h12M170 207h12M266 195h12M290 195h12M356 207h12"/>
    <path fill="#0c0e18" d="M0 234q60-14 130-4t130-2 140 4v18H0z"/>
    <path fill="#0c0e18" d="M196 236l-1-26-9-30 15 14q11-5 22 0l15-14-9 30 12 26z"/>
    <path fill="#d7263d" d="M202 206l8 4-7 2zM222 206l-8 4 7 2z"/>`,
    'role="presentation" preserveAspectRatio="xMidYMid slice"',
  );

export const GUIDE_ART = [
  () => art('ww-guide-art', svg('0 0 96 72', `<path fill="#f1e6c8" d="M22 8h52v56H22z"/><path fill="none" stroke="#3d2331" stroke-width="2.5" d="M27 13h42v46H27z"/><path fill="#3d2331" d="M48 22a7 7 0 0 0-3.5 13L42 48h12l-2.5-13A7 7 0 0 0 48 22z"/><path fill="#ffb84d" stroke="#0c0e18" stroke-width="2" stroke-linejoin="round" d="M62 72V54q0-5 4-5t4 5v-1q9-3 9 3v16z"/>`)),
  () => art('ww-guide-art', `<svg viewBox="0 0 96 72" aria-hidden="true"><circle cx="78" cy="14" r="10" fill="#f1e6c8"/><g transform="translate(0 6)">${HOUSES[0]}</g></svg>`),
  () => art('ww-guide-art', `<svg viewBox="0 0 96 72" aria-hidden="true"><g transform="translate(0 2)">${HOUSES[2]}</g>${[10, 24, 62, 76].map((x) => `<g transform="translate(${x} 46) scale(1.2)">${LANTERN.replace(/<\/?svg[^>]*>/g, '')}</g>`).join('')}</svg>`),
];
