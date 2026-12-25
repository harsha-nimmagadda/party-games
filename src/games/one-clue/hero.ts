/** Title art for the game page, with the first-time guide under it. */
import { h } from '../../ui/dom';
import { firefly, jar } from './art';
import { guide, guideSeen } from './guide';

export function renderHero(): HTMLElement {
  const flies = [0, 1, 2, 3].map((i) => {
    const f = firefly();
    f.classList.add('oc-hero-fly', `f${i}`);
    return f;
  });
  const art = h('div', { class: 'oc-hero-art' }, jar(6), ...flies, h('div', { class: 'oc-logo', attrs: { 'aria-hidden': 'true' } }, h('span', { text: 'One' }), h('span', { text: 'Clue' })));
  const slot = h('div', { class: 'oc-hero-guide' });
  const reopen = h('button', { class: 'btn small', text: 'Show me how in 3 steps', attrs: { type: 'button' }, on: { click: () => open() } });
  const open = () => slot.replaceChildren(guide(() => slot.replaceChildren(reopen)));
  if (guideSeen()) slot.append(reopen);
  else open();
  return h('div', { class: 'oc-hero' }, art, slot);
}
