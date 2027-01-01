/** Start screen: two cans on a string, and three pages of a book that goes wrong. */
import { h } from '../../ui/dom';
import { InkView } from '../_ink/ink';
import { can, catBoat, line } from './art';
import { words } from './book';
import { guide, guideSeen } from './guide';
import { LOOK } from './look';

export function renderHero(): HTMLElement {
  const view = new InkView(LOOK);
  let started = false;
  view.onSize = () => {
    if (started) return;
    started = true;
    view.set(catBoat(), null, true);
    view.replay(2600);
  };
  const art = h(
    'div',
    { class: 'dt-hero-art', attrs: { 'aria-hidden': 'true' } },
    h('div', { class: 'dt-logo' }, h('span', { text: 'Doodle' }), h('span', { text: 'Telephone' })),
    h('div', { class: 'dt-hero-line' }, can('#3d7ea6'), line(), can('#e4572e')),
    h('div', { class: 'dt-hero-pages' }, h('div', { class: 'dt-page' }, words('cat on a boat')), h('div', { class: 'dt-page' }, view.el), h('div', { class: 'dt-page' }, words('king of the iron'))),
  );
  const slot = h('div', { class: 'dt-hero-guide' });
  const reopen = h('button', { class: 'btn small', text: 'Show me how in 3 steps', attrs: { type: 'button' }, on: { click: () => open() } });
  const open = () => slot.replaceChildren(guide(() => slot.replaceChildren(reopen)));
  if (guideSeen()) slot.append(reopen);
  else open();
  return h('div', { class: 'dt-hero' }, art, slot);
}
