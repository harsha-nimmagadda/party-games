/** Three steps for first-timers: on the start screen and in "?", never over a running clock. Remembered once closed. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { mark, mic } from './art';

const KEY = 'pg.punchline-duel.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const STEPS: { title: string; text: string; art: () => HTMLElement }[] = [
  { title: 'Write something funny', text: 'You get two prompts, one after the other. Another player gets the same prompt, but you do not know who.', art: () => h('span', { class: 'pd-guide-card' }, h('i'), h('i'), h('i')) },
  { title: 'Vote for the funnier one', text: 'Two answers, two spotlights. Tap the one that made you laugh. Nobody knows who wrote them.', art: () => h('span', { class: 'pd-guide-duo' }, mark(0), h('b', { text: 'or' }), mark(1)) },
  { title: 'Take a bow', text: 'The votes share the points, and only then you see who wrote what. Round 2 is worth double, then comes the final.', art: () => mic() },
];

export function guide(onClose: () => void): HTMLElement {
  let i = 0;
  const art = h('span', { class: 'pd-guide-art', attrs: { 'aria-hidden': 'true' } });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'pd-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const box = h('section', { class: 'pd-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'pd-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'pd-guide-foot' }, count, skip, next));
  const done = () => {
    writeStore(KEY, '1');
    box.remove();
    onClose();
  };
  const show = () => {
    const s = STEPS[i]!;
    art.replaceChildren(s.art());
    title.textContent = s.title;
    text.textContent = s.text;
    count.textContent = `${i + 1} of ${STEPS.length}`;
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'Got it';
    skip.hidden = i === STEPS.length - 1;
  };
  show();
  return box;
}
