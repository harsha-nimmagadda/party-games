/** Three steps for first-timers: one at a time, remembered once closed. Opens again from "?" and the start page. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { stepArt } from './art';

const KEY = 'pg.blend-in.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const STEPS = [
  { title: 'Hold the lid to peek', text: 'One of the 16 words is the secret. Everyone sees which one, except the Blender.' },
  { title: 'Give one word', text: 'Hint at the secret, but stay vague. The Blender reads every clue and fakes one.' },
  { title: 'Vote for the Blender', text: 'Who was only guessing? If you catch the Blender, they get one try at the word.' },
];

export function guide(onClose: () => void): HTMLElement {
  let i = 0;
  const art = h('div', { class: 'bi-guide-art' });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'bi-guide-count' });
  const done = (): void => {
    writeStore(KEY, '1');
    card.remove();
    onClose();
  };
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small', text: 'Skip', attrs: { type: 'button' }, on: { click: done } });
  const card = h('section', { class: 'bi-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'bi-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'bi-guide-foot' }, count, skip, next));
  const show = (): void => {
    const s = STEPS[i]!;
    art.replaceChildren(stepArt[i]!());
    title.textContent = s.title;
    text.textContent = s.text;
    count.textContent = `${i + 1} of ${STEPS.length}`;
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'Got it';
    skip.hidden = i === STEPS.length - 1;
  };
  show();
  return card;
}
