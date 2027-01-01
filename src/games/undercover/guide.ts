/** Three steps for first-timers: inline, one at a time, remembered once closed. Opens again from "?" and the start page. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { askArt, ticketArt, whistleArt } from './art';

const KEY = 'pg.undercover.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const STEPS: { title: string; text: string; art: () => HTMLElement }[] = [
  { title: 'Hold to see your ticket', text: 'Everyone is going to the same place. Only the spy has a blank ticket. Let go and it closes.', art: () => ticketArt('hold') },
  { title: 'Ask and answer', text: 'Show that you know the place, but stay vague: the spy is listening.', art: askArt },
  { title: 'Blow the whistle', text: 'Accuse someone and the clock stops for a vote. The spy tries to name the place first.', art: whistleArt },
];

export function guide(onClose: () => void): HTMLElement {
  let i = 0;
  const art = h('span', { class: 'uc-guide-art' });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'uc-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const card = h('section', { class: 'uc-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'uc-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'uc-guide-foot' }, count, skip, next));
  const done = () => {
    writeStore(KEY, '1');
    card.remove();
    onClose();
  };
  const show = () => {
    const s = STEPS[i]!;
    art.replaceChildren(s.art());
    title.textContent = s.title;
    text.textContent = s.text;
    count.textContent = `${i + 1} of ${STEPS.length}`;
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'All aboard';
    skip.hidden = i === STEPS.length - 1;
  };
  show();
  return card;
}
