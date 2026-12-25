/** Start screen: the opening title card between two red curtains, with the guide underneath. */
import { h } from '../../ui/dom';
import { face } from './art';
import { guide, guideSeen } from './guide';

export function renderHero(): HTMLElement {
  const art = h(
    'div',
    { class: 'aio-hero-art', attrs: { role: 'img', 'aria-label': 'Act It Out, the silent picture' } },
    h('div', { class: 'aio-hero-card aio-title' }, h('small', { text: 'The Silent Picture' }), h('b', { text: 'Act It Out' }), h('small', { text: 'a comedy without words' })),
    h('span', { class: 'aio-hero-drape l' }),
    h('span', { class: 'aio-hero-drape r' }),
    h('span', { class: 'aio-hero-row' }, ...[4, 1, 2, 8, 0, 5, 12].map((s) => face(s))),
  );
  const host = h('div', { class: 'aio-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = () => host.replaceChildren(open);
  open.addEventListener('click', () => host.replaceChildren(guide(() => (shut(), open.focus()))));
  if (guideSeen()) shut();
  else host.replaceChildren(guide(shut));
  return h('div', { class: 'aio-hero' }, art, host);
}
