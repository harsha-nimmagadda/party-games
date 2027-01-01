/** Start screen: the painted wall, with the guide underneath. */
import { h } from '../../ui/dom';
import { heroScene } from './art';
import { guide, guideSeen } from './guide';

export function renderHero(): HTMLElement {
  const scene = h('div', { class: 'bi-scene' });
  scene.innerHTML = heroScene();
  const host = h('div', { class: 'bi-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = (): void => host.replaceChildren(open);
  open.addEventListener('click', () => host.replaceChildren(guide(() => (shut(), open.focus()))));
  if (guideSeen()) shut();
  else host.replaceChildren(guide(shut));
  return h('div', { class: 'bi-hero' }, scene, host);
}
