/** Start screen: a gym poster, with the guide underneath. */
import { h } from '../../ui/dom';
import { player } from './art';
import { guide, guideSeen } from './guide';

export function renderHero(): HTMLElement {
  const poster = h(
    'div',
    { class: 'oyh-poster', attrs: { role: 'img', 'aria-label': 'On Your Head' } },
    h('div', { class: 'oyh-poster-title', attrs: { 'aria-hidden': 'true' } }, h('b', { text: 'On' }), h('b', { text: 'Your' }), h('b', { text: 'Head' })),
    player(),
  );
  const host = h('div', { class: 'oyh-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = () => host.replaceChildren(open);
  open.addEventListener('click', () => host.replaceChildren(guide(() => (shut(), open.focus()))));
  if (guideSeen()) shut();
  else host.replaceChildren(guide(shut));
  return h('div', { class: 'oyh-hero' }, poster, host);
}
