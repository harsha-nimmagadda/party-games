/** Start screen: the club before the doors open. Brick wall, neon sign, two spotlights, one microphone. */
import { h } from '../../ui/dom';
import { mark, mic } from './art';
import { guide, guideSeen } from './guide';

const card = (side: 0 | 1, text: string) => h('span', { class: `pd-hero-card c${side}` }, mark(side), h('b', { text }));

export function renderHero(): HTMLElement {
  const art = h(
    'div',
    { class: 'pd-hero-art', attrs: { role: 'img', 'aria-label': 'Punchline Duel, open mic night' } },
    h('i', { class: 'pd-cone l' }),
    h('i', { class: 'pd-cone r' }),
    h('span', { class: 'pd-hero-sign' }, h('b', { class: 'a', text: 'Punchline' }), h('b', { class: 'b', text: 'Duel' }), h('small', { text: 'open mic tonight' })),
    h('span', { class: 'pd-hero-floor' }, card(0, 'One foot in the door'), mic(), card(1, 'We smell so you don’t')),
  );
  const host = h('div', { class: 'pd-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = () => host.replaceChildren(open);
  open.addEventListener('click', () => host.replaceChildren(guide(() => (shut(), open.focus()))));
  if (guideSeen()) shut();
  else host.replaceChildren(guide(shut));
  return h('div', { class: 'pd-hero' }, art, host);
}
