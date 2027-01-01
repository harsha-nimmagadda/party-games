/** Three steps for first-timers: on the start screen and in "?", never over a running clock. Remembered once closed. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { face, print } from './art';

const KEY = 'pg.big-fat-fib.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const slip = (...c: (HTMLElement | string)[]) => h('span', { class: 'bf-slip' }, ...c);
const STEPS: { title: string; text: string; art: () => HTMLElement[] }[] = [
  { title: 'Write a fib', text: 'You see a strange but true fact with a blank. Fill it with something false that sounds true.', art: () => [slip(h('i'), h('i'), h('i'))] },
  { title: 'Find the truth', text: 'The true answer hangs among all the fibs. Pick the label you believe. The truth is worth 1000 points.', art: () => [slip('A'), slip('B'), slip('C')] },
  { title: 'Fool your friends', text: 'The curator stamps every label. You get 500 points for each player who believed your fib.', art: () => [slip(print(false)), face('Mia', 1), face('Ben', 4)] },
];

export function guide(onClose: () => void): HTMLElement {
  let i = 0;
  const art = h('span', { class: 'bf-guide-art', attrs: { 'aria-hidden': 'true' } });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'bf-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const box = h('section', { class: 'bf-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'bf-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'bf-guide-foot' }, count, skip, next));
  const done = () => {
    writeStore(KEY, '1');
    box.remove();
    onClose();
  };
  const show = () => {
    const s = STEPS[i]!;
    art.replaceChildren(...s.art());
    title.textContent = s.title;
    text.textContent = s.text;
    count.textContent = `${i + 1} of ${STEPS.length}`;
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'Got it';
    skip.hidden = i === STEPS.length - 1;
  };
  show();
  return box;
}
