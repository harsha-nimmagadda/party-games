/** Three steps for first-timers: inline, one at a time, remembered once closed. Opens again from "?" and the start page. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { nodArt, player, talkArt } from './art';

const KEY = 'pg.on-your-head.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const STEPS: { title: string; text: string; art: () => HTMLElement }[] = [
  { title: 'One guesses, all others look', text: 'One phone: hold it to your forehead, screen to your friends. Own phones: the word shows on every phone but yours.', art: player },
  { title: 'Friends give clues', text: 'Describe it, act it out, make noises. Just never say a word that is on the card.', art: talkArt },
  { title: 'Got it, or pass', text: 'Nod down when you have it, nod up to pass. Or tap: right side for "Got it", left side for "Pass".', art: nodArt },
];

export function guide(onClose: () => void): HTMLElement {
  let i = 0;
  const art = h('span', { class: 'oyh-guide-art' });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'oyh-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const card = h('section', { class: 'oyh-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'oyh-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'oyh-guide-foot' }, count, skip, next));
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
    count.textContent = `Step ${i + 1} of ${STEPS.length}`;
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'Let\'s go';
    skip.hidden = i === STEPS.length - 1;
  };
  show();
  return card;
}
