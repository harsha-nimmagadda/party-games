/** Three steps for first-timers: inline, one at a time, remembered once closed. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { clapper, face } from './art';

const KEY = 'pg.act-it-out.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const drape = () => h('span', { class: 'aio-guide-peek' }, h('i'), h('i'), h('b', { text: 'hold' }));
const STEPS: { title: string; text: string; art: () => HTMLElement }[] = [
  { title: 'Hold to see your card', text: 'One player acts. Only they can open the curtain on the secret card. Let go and it shuts again.', art: drape },
  { title: 'Act it out, no talking', text: 'No words, no sounds, no pointing at things. Everyone else shouts guesses until the reel runs out.', art: () => face(0) },
  { title: 'Somebody got it? Snap!', text: 'The actor taps "Got it" and picks the ticket of whoever guessed. Both score 1 point.', art: () => clapper('loop') },
];

export function guide(onClose: () => void): HTMLElement {
  let i = 0;
  const art = h('span', { class: 'aio-guide-art', attrs: { 'aria-hidden': 'true' } });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'aio-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const card = h('section', { class: 'aio-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'aio-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'aio-guide-foot' }, count, skip, next));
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
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'Got it';
    skip.hidden = i === STEPS.length - 1;
  };
  show();
  return card;
}
