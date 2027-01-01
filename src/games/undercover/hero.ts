/** Start screen: the station at midnight, with the guide underneath. */
import { h } from '../../ui/dom';
import { stationScene } from './art';
import { guide, guideSeen } from './guide';

export function renderHero(): HTMLElement {
  const scene = h('div', { class: 'uc-scene' });
  scene.innerHTML = stationScene();
  const host = h('div', { class: 'uc-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = () => host.replaceChildren(open);
  open.addEventListener('click', () => host.replaceChildren(guide(() => (shut(), open.focus()))));
  if (guideSeen()) shut();
  else host.replaceChildren(guide(shut));
  return h('div', { class: 'uc-hero' }, scene, host);
}
