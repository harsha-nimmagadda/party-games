/** Start page: night over the village, with the guide underneath. */
import { h } from '../../ui/dom';
import { art, heroScene } from './art';
import { guide, guideSeen } from './guide';

export function renderHero(): HTMLElement {
  const host = h('div', { class: 'ww-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = (): void => host.replaceChildren(open);
  open.addEventListener('click', () => host.replaceChildren(guide(() => (shut(), open.focus()))));
  if (guideSeen()) shut();
  else host.replaceChildren(guide(shut));
  return h('div', { class: 'ww-hero' }, h('div', { class: 'ww-scene' }, art('ww-scene-art', heroScene()), h('p', { class: 'ww-scene-text', attrs: { 'aria-hidden': 'true' } }, h('b', { text: 'Night falls' }), 'the village sleeps')), host);
}
