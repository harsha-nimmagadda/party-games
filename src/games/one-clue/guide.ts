/**
 * First-time guide: three short steps. It sits inside the page (game page) or a waiting screen, never over the game, so
 * it cannot hold up a timed turn. Remembered per device; the game page keeps a button to open it again.
 */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { firefly, jar } from './art';

const KEY = 'pg.one-clue.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const fly = (cls = ''): HTMLElement => {
  const f = firefly();
  if (cls) f.classList.add(cls);
  return f;
};

const STEPS: { title: string; text: string; art: () => HTMLElement[] }[] = [
  { title: 'Write a clue', text: 'Everyone but the guesser sees the secret word and writes one word that hints at it.', art: () => [fly(), h('span', { class: 'oc-guide-word', text: 'sting' }), h('span', { class: 'oc-guide-for', text: 'for BEE' })] },
  { title: 'Twins go dark', text: 'Every clue is a firefly. Two the same put each other out, so think of something others will not.', art: () => [fly('out'), h('s', { class: 'oc-guide-word', text: 'honey' }), fly('out'), h('s', { class: 'oc-guide-word', text: 'honey' })] },
  { title: 'Open the jar', text: 'The guesser sees only the clues still glowing. A right guess lights a lantern. A wrong one loses two cards, a pass loses one.', art: () => [jar(5)] },
];

/** `onDone` runs when it is dismissed. */
export function guide(onDone: () => void): HTMLElement {
  let i = 0;
  const art = h('div', { class: 'oc-guide-art' });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'oc-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? (i++, show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const el = h('section', { class: 'oc-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'oc-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'oc-guide-foot' }, count, skip, next));
  const done = () => {
    writeStore(KEY, '1');
    el.remove();
    onDone();
  };
  const show = () => {
    const st = STEPS[i]!;
    art.replaceChildren(...st.art());
    title.textContent = st.title;
    text.textContent = st.text;
    count.textContent = `${i + 1} of ${STEPS.length}`;
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'Got it';
    skip.hidden = i === STEPS.length - 1;
  };
  show();
  return el;
}
