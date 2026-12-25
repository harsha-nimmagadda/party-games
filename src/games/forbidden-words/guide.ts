/** First-time guide: three short steps on the start page and in "?". Never over a running game. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { stamp } from './art';

const KEY = 'pg.forbidden-words.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const bar = (t: string): HTMLElement => h('span', { class: 'fw-g-bar', text: t });
const STEPS: { title: string; text: string; art: () => HTMLElement[] }[] = [
  { title: 'Describe the word', text: 'One player sees a file and describes the big word. Their team shouts guesses against the clock.', art: () => [h('b', { class: 'fw-g-word', text: 'Volcano' }), bar('lava'), bar('erupt')] },
  { title: 'Not with those words', text: 'The words on the black bars are forbidden, and so is the big word itself. No gestures either.', art: () => [h('b', { class: 'fw-g-word', text: 'Volcano' }), bar('lava'), stamp(2)] },
  { title: 'The other team listens', text: 'They see the file too. If a forbidden word slips out, they hit the red button and take back a point.', art: () => [h('span', { class: 'fw-g-buzz', text: 'Buzz' })] },
];

export function guide(onDone: () => void = () => undefined): HTMLElement {
  let i = 0;
  const art = h('div', { class: 'fw-g-art', attrs: { 'aria-hidden': 'true' } });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'fw-g-count' });
  const done = (): void => {
    writeStore(KEY, '1');
    el.remove();
    onDone();
  };
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? (i++, show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Close', attrs: { type: 'button' }, on: { click: done } });
  const el = h('section', { class: 'fw-guide', attrs: { 'aria-label': 'How it works' } }, h('div', { class: 'fw-g-main' }, art, h('div', { class: 'fw-g-text', attrs: { 'aria-live': 'polite' } }, title, text)), h('div', { class: 'fw-g-foot' }, count, skip, next));
  const show = (): void => {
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
