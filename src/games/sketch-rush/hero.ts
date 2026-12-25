/** Start screen: the easel draws an umbrella, with the title beside it and the first-time guide below. */
import { h } from '../../ui/dom';
import { InkView } from '../_ink/ink';
import { umbrella } from './art';
import { guide, guideSeen } from './guide';
import { LOOK } from './look';

export function renderHero(): HTMLElement {
  const view = new InkView(LOOK);
  let started = false;
  view.set([]);
  view.onSize = () => {
    if (started) return;
    started = true;
    view.set(umbrella(), null, true);
    view.replay(3200);
  };
  const easel = h('div', { class: 'sr-easel sr-hero-easel', attrs: { 'aria-hidden': 'true' } }, h('div', { class: 'sr-paper' }, view.el), h('i', { class: 'sr-clip' }), h('i', { class: 'sr-ledge' }));
  const logo = h('div', { class: 'sr-logo', attrs: { 'aria-hidden': 'true' } }, h('span', { text: 'Sketch' }), h('span', { text: 'Rush' }), h('small', { text: 'U _ _ R E _ _ A' }));
  const slot = h('div', { class: 'sr-hero-guide' });
  const reopen = h('button', { class: 'btn small', text: 'Show me how in 3 steps', attrs: { type: 'button' }, on: { click: () => open() } });
  const open = () => slot.replaceChildren(guide(() => slot.replaceChildren(reopen)));
  if (guideSeen()) slot.append(reopen);
  else open();
  return h('div', { class: 'sr-hero' }, h('div', { class: 'sr-hero-art' }, easel, logo), slot);
}
