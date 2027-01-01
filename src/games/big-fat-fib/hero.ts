/** Start screen: one shelf of the cabinet. A brass name plate, three domes, and the curator has been here already. */
import { h } from '../../ui/dom';
import { print } from './art';
import { guide, guideSeen } from './guide';

const dome = (text: string, mark: HTMLElement) => h('span', { class: 'bf-hero-dome' }, h('i', { class: 'bf-glass' }), h('span', { class: 'bf-hero-label', text }), mark, h('i', { class: 'bf-hero-wood' }));

export function renderHero(): HTMLElement {
  const art = h(
    'div',
    { class: 'bf-hero-art', attrs: { role: 'img', 'aria-label': 'Big Fat Fib, the Museum of Doubtful Facts' } },
    h('span', { class: 'bf-hero-sign' }, h('b', { text: 'Big Fat Fib' }), h('small', { text: 'The Museum of Doubtful Facts' })),
    h('span', { class: 'bf-hero-shelf' }, dome('crash', print(true)), dome('thunder', print(false)), dome('grumble', h('span', { class: 'bf-print q', text: '?' }))),
    h('span', { class: 'bf-hero-card', text: 'A group of rhinos is called a…' }),
  );
  const host = h('div', { class: 'bf-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = () => host.replaceChildren(open);
  open.addEventListener('click', () => host.replaceChildren(guide(() => (shut(), open.focus()))));
  if (guideSeen()) shut();
  else host.replaceChildren(guide(shut));
  return h('div', { class: 'bf-hero' }, art, host);
}
