/**
 * First-time guide: three short steps. It sits inside a page or a waiting screen, never over the drawing, so it cannot
 * hold up a turn. Remembered per device; the start screen and "?" bring it back.
 */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { splat, svg } from './art';

const KEY = 'pg.sketch-rush.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const SHEET = '<rect x="6" y="6" width="88" height="68" rx="2" fill="#efe8d8" stroke="#23252b" stroke-width="2"/><rect x="38" y="1" width="24" height="10" rx="2" fill="#2f343a"/>';
const FISH = '<path d="M24 42q20-22 40 0q-20 22-40 0zM64 42l14-11v22z" fill="#2b6593" stroke="#23252b" stroke-width="3" stroke-linejoin="round"/><circle cx="35" cy="39" r="2.4" fill="#23252b"/>';
const STEPS: { title: string; text: string; art: () => Node[] }[] = [
  { title: 'Draw your word', text: 'When it is your turn, pick a secret word and draw it. No letters or numbers!', art: () => [svg('0 0 100 80', `${SHEET}${FISH}`)] },
  { title: 'Shout it out', text: 'Everyone else types guesses while the lines appear. The blanks show the letters of the word.', art: () => [svg('0 0 100 80', `${SHEET}<path d="M24 42q20-22 40 0" fill="none" stroke="#23252b" stroke-width="3" stroke-linecap="round"/>`), h('b', { class: 'sr-guide-blanks', text: '_ I _ _' })] },
  {
    title: 'Be quick',
    text: 'Fast guesses win more points, and the artist scores for everyone who gets it. Best total wins.',
    art: () => {
      const b = h('span', { class: 'sr-guide-splat' }, splat(3, '#c43a1e'), h('b', { text: 'You!' }));
      return [b, h('b', { class: 'sr-guide-blanks', text: '+11 points' })];
    },
  },
];

/** `onDone` runs when it is dismissed. */
export function guide(onDone: () => void): HTMLElement {
  let i = 0;
  const art = h('div', { class: 'sr-guide-art' });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'sr-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? (i++, show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const el = h('section', { class: 'sr-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'sr-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'sr-guide-foot' }, count, skip, next));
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
