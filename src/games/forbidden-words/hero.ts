/** Start page art: the ministry's desk. */
import { h } from '../../ui/dom';
import { svg } from './art';
import { guide, guideSeen } from './guide';

const DESK = `
<svg viewBox="0 0 400 236" role="img" aria-label="Forbidden Words: a secret file and a big red button">
  <defs><path id="fwh-arc" d="M43 0a43 43 0 1 1-86 0a43 43 0 1 1 86 0"/></defs>
  <g transform="rotate(5 200 120)"><rect x="42" y="24" width="250" height="190" fill="#c9b98c" stroke="#8d7c50"/></g>
  <g transform="rotate(-3 160 120)">
    <path d="M26 22h84l9 13h177v182H26z" fill="#efe3c4" stroke="#a8965f" stroke-width="1.500"/>
    <text x="40" y="33" font-family="Courier Prime, monospace" font-weight="700" font-size="10" fill="#4b4229">FORM 27-B</text>
    <text x="161" y="104" text-anchor="middle" font-family="Anton, sans-serif" font-size="58" letter-spacing="1" fill="#1d1b16">FORBIDDEN</text>
    <rect x="42" y="117" width="238" height="60" fill="#1d1b16"/><path d="M42 117l-5 9 5 8-4 11 4 9-5 9 5 14zM280 117l6 8-6 9 5 12-5 9 6 10-6 12z" fill="#1d1b16"/>
    <text x="161" y="168" text-anchor="middle" font-family="Anton, sans-serif" font-size="52" letter-spacing="9" fill="#f6ecd2">WORDS</text>
    <text x="161" y="200" text-anchor="middle" font-family="Courier Prime, monospace" font-weight="700" font-size="11.500" fill="#4b4229">MINISTRY OF UNSAYABLE THINGS</text>
  </g>
  <path d="M2 34L398 3l-5 5 6 4-5 7L6 51l4-6-7-4z" fill="#c4232b"/><path d="M6 37L396 6M8 47L394 16" stroke="#fff" stroke-opacity=".25" stroke-width="1"/>
  <g transform="translate(324 156)">
    <ellipse cx="0" cy="30" rx="66" ry="42" fill="#14120e"/><ellipse cx="0" cy="24" rx="62" ry="38" fill="#e9c46a"/><ellipse cx="0" cy="22" rx="53" ry="32" fill="#14120e"/>
    <g class="fw-h-dome"><path d="M-46 4v16a46 27 0 0 0 92 0V4z" fill="#9c1219"/><ellipse cx="0" cy="3" rx="46" ry="27" fill="#e02d33"/><ellipse cx="-12" cy="-8" rx="21" ry="7" fill="#fff" opacity=".28"/>
    <text x="0" y="13" text-anchor="middle" font-family="Anton, sans-serif" font-size="26" letter-spacing="1" fill="#fff">BUZZ</text></g>
  </g>
</svg>`.replace(/\.500/g, '.5');

export function renderHero(): HTMLElement {
  const slot = h('div', { class: 'fw-hero-guide' });
  const reopen = h('button', { class: 'btn small', text: 'Show me how in 3 steps', attrs: { type: 'button' }, on: { click: () => open() } });
  const open = (): void => slot.replaceChildren(guide(() => slot.replaceChildren(reopen)));
  if (guideSeen()) slot.append(reopen);
  else open();
  return h('div', { class: 'fw-hero' }, svg(DESK, 'fw-hero-art'), slot);
}
