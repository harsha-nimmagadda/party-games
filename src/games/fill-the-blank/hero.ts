/** Start screen: the cutting mat with tomorrow's front page on it, one word still missing. */
import { h } from '../../ui/dom';
import { scissors } from './art';
import { guide, guideSeen } from './guide';

export function renderHero(): HTMLElement {
  const art = h(
    'div',
    { class: 'fb-hero-art', attrs: { role: 'img', 'aria-label': 'Fill the Blank. The Daily Blank, a very bad local newspaper.' } },
    h(
      'span',
      { class: 'fb-hero-page' },
      h('b', { class: 'fb-hero-mast', text: 'The Daily Blank' }),
      h('small', { class: 'fb-hero-line' }, h('span', { text: 'Fill the Blank' }), h('span', { text: 'Price: one joke' })),
      h('span', { class: 'fb-hero-head', text: 'Mayor found hiding behind' }),
      h('span', { class: 'fb-hero-hole' }, h('span', { class: 'fb-hero-cut', text: 'a giant trifle' })),
      h('span', { class: 'fb-hero-cols' }, h('i'), h('i'), h('i')),
    ),
    h('span', { class: 'fb-hero-scrap a', text: 'lukewarm gravy' }),
    h('span', { class: 'fb-hero-scrap b', text: 'two geese in a raincoat' }),
    scissors(),
  );
  const host = h('div', { class: 'fb-hero-guide' });
  const open = h('button', { class: 'btn small', text: 'How it works in 3 steps', attrs: { type: 'button' } });
  const shut = () => host.replaceChildren(open);
  open.addEventListener('click', () => host.replaceChildren(guide(() => (shut(), open.focus()))));
  if (guideSeen()) shut();
  else host.replaceChildren(guide(shut));
  return h('div', { class: 'fb-hero' }, art, host);
}
