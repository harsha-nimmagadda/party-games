/** Start screen: the radio itself, with the guide underneath (open the first time, a button after that). */
import { h } from '../../ui/dom';
import { guideCard, guideSeen } from './guide';

const ticks = Array.from({ length: 41 }, (_, i) => `<path d="M${44 + i * 7.8} ${i % 5 ? 92 : 84}V102" stroke-width="${i % 5 ? 1.5 : 3}"/>`).join('');
const RADIO = `
<svg viewBox="0 0 400 210" role="img" aria-label="Mind Dial: an old radio tuner">
  <defs>
    <linearGradient id="mdh-wood" x2="0" y2="1"><stop stop-color="#7a4527"/><stop offset=".5" stop-color="#5b301b"/><stop offset="1" stop-color="#3d1f12"/></linearGradient>
    <linearGradient id="mdh-glass" x2="0" y2="1"><stop stop-color="#ffd377"/><stop offset="1" stop-color="#dc922d"/></linearGradient>
    <linearGradient id="mdh-brass" x2="0" y2="1"><stop stop-color="#ecd5a0"/><stop offset="1" stop-color="#93723c"/></linearGradient>
  </defs>
  <path d="M300 14L352 -10" stroke="#c9a76a" stroke-width="4" stroke-linecap="round"/>
  <rect x="42" y="196" width="46" height="12" rx="4" fill="#1b1410"/><rect x="312" y="196" width="46" height="12" rx="4" fill="#1b1410"/>
  <rect x="4" y="12" width="392" height="188" rx="26" fill="url(#mdh-wood)" stroke="#1b1410" stroke-width="4"/>
  <g fill="none" stroke="#2a160d" stroke-opacity=".45" stroke-width="2"><path d="M14 40q90 -10 190 0t182 -2M10 160q110 10 200 0t180 4M12 184q90 -8 190 0t184 -2"/></g>
  <rect x="24" y="26" width="352" height="116" rx="16" fill="url(#mdh-brass)"/>
  <rect x="30" y="32" width="340" height="104" rx="12" fill="#1b1410"/>
  <rect x="36" y="38" width="328" height="70" rx="8" fill="url(#mdh-glass)"/>
  <text x="144" y="76" text-anchor="middle" font-family="Righteous, sans-serif" font-size="38" fill="#2a160d">Mind Dial</text>
  <g stroke="#2a160d">${ticks}</g>
  <g font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="17" text-anchor="middle">
    <path d="M206 113h20v20h-20z" fill="#7a3f14"/><path d="M226 113h22v20h-22z" fill="#e8862e"/><path d="M248 113h36v20h-36z" fill="#fff3d6"/><path d="M284 113h22v20h-22z" fill="#e8862e"/><path d="M306 113h20v20h-20z" fill="#7a3f14"/>
    <text x="216" y="129" fill="#fff3d6">2</text><text x="237" y="129" fill="#1b1410">3</text><text x="266" y="129" fill="#1b1410">4</text><text x="295" y="129" fill="#1b1410">3</text><text x="316" y="129" fill="#fff3d6">2</text>
  </g>
  <g class="md-hero-needle"><path d="M266 40V111" stroke="#1b1410" stroke-width="7"/><path d="M266 40V111" stroke="#d2322a" stroke-width="4"/></g>
  <g stroke="#1b1410" stroke-width="3"><circle cx="58" cy="170" r="20" fill="url(#mdh-brass)"/><circle cx="342" cy="170" r="20" fill="url(#mdh-brass)"/><path d="M58 170l9 -13M342 170l-10 -12" stroke-width="4" stroke-linecap="round"/></g>
  <g stroke="#1b1410" stroke-width="5" stroke-linecap="round" stroke-opacity=".8"><path d="M106 158H294M106 170H294M106 182H294"/></g>
</svg>`;

export function renderHero(): HTMLElement {
  const art = h('div', { class: 'md-hero-art' });
  art.innerHTML = RADIO; // fixed markup from this file
  const host = h('div', { class: 'md-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = () => host.replaceChildren(open);
  const show = () => host.replaceChildren(guideCard(() => (shut(), open.focus())));
  open.addEventListener('click', show);
  if (guideSeen()) shut();
  else show();
  return h('div', { class: 'md-hero' }, art, host);
}
