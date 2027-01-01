/** Three steps for first-timers: on the start screen and in "?", never over a running clock. Remembered once closed. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { mark, scissors } from './art';

const KEY = 'pg.fill-the-blank.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const STEPS: { title: string; text: string; art: () => HTMLElement }[] = [
  { title: 'Paste in the missing words', text: 'Tomorrow\u2019s headline has a hole in it. Swipe through your seven cuttings and tap the funniest one. You see the whole headline before you send it.', art: () => scissors() },
  { title: 'The judge reads them out', text: 'One player is the judge. They turn the front pages one by one, and everybody sees the same page. Nobody knows who made it.', art: () => h('span', { class: 'fb-guide-stack' }, h('i'), h('i'), h('i')) },
  { title: 'The best one gets printed', text: 'The judge prints the funniest page, and its author gets a point. Then the next player is the judge.', art: () => h('span', { class: 'fb-guide-print' }, mark('check')) },
];

export function guide(onClose: () => void): HTMLElement {
  let i = 0;
  const art = h('span', { class: 'fb-guide-art', attrs: { 'aria-hidden': 'true' } });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'fb-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const box = h('section', { class: 'fb-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'fb-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'fb-guide-foot' }, count, skip, next));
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
