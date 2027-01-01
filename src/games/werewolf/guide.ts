/** Three steps for first-timers, one at a time, remembered once closed. Opens again from "?" and the start page. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { GUIDE_ART } from './art';

const KEY = 'pg.werewolf.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const STEPS = [
  { title: 'Hold your card', text: 'It tells you who you are. Let go and it closes, so nobody beside you can read it.' },
  { title: 'At night, choose a house', text: 'Everybody does, villagers too. Then read your card and go to sleep. The wolves hunt the house they choose.' },
  { title: 'By day, talk and vote', text: 'Accuse, defend, lie. The village wins when every werewolf is gone.' },
];

export function guide(onClose: () => void): HTMLElement {
  let i = 0;
  const pic = h('span', { class: 'ww-guide-pic' });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'ww-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const card = h('section', { class: 'ww-guide', attrs: { 'aria-label': 'How it works' } }, pic, h('div', { attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'ww-guide-foot' }, count, skip, next));
  const done = (): void => {
    writeStore(KEY, '1');
    card.remove();
    onClose();
  };
  const show = (): void => {
    const s = STEPS[i]!;
    pic.replaceChildren(GUIDE_ART[i]!());
    title.textContent = s.title;
    text.textContent = s.text;
    count.textContent = `${i + 1} of ${STEPS.length}`;
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'Got it';
    skip.hidden = i === STEPS.length - 1;
  };
  show();
  return card;
}
