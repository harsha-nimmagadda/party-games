/**
 * First-time guide: three short steps. It sits inside the start page or a waiting screen, never over a page somebody is
 * working on, so it cannot cost anybody time. Remembered per device; the start page and "?" bring it back.
 */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { star, svg } from './art';

const KEY = 'pg.doodle-telephone.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const SHEET = '<rect x="8" y="10" width="84" height="62" rx="2" fill="#fff" stroke="#3b2a1a" stroke-width="2.5"/>';
const CRAYON = '<path d="M62 62 84 34l8 6-22 28-10 3z" fill="#e4572e" stroke="#3b2a1a" stroke-width="2.5" stroke-linejoin="round"/>';
const BOAT = '<path d="M26 50h40l-7 13H33zM46 50V22l14 20H46" fill="none" stroke="#2f76a3" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>';
const STEPS: { title: string; text: string; art: () => Node[] }[] = [
  { title: 'Words become a picture', text: 'You get a page with words. Draw them with your crayons. No letters or numbers!', art: () => [svg('0 0 100 80', SHEET + BOAT + CRAYON)] },
  {
    title: 'A picture becomes words',
    text: 'Then you get a drawing. Write what you see. You never know whose page it is, or what came before.',
    art: () => [svg('0 0 100 80', `${SHEET}<path d="M20 30q8-9 16 0t16 0 16 0 12 0M20 46q8-9 16 0t16 0 14 0" fill="none" stroke="#3b2a1a" stroke-width="3.5" stroke-linecap="round"/><text x="50" y="68" text-anchor="middle" font-size="15" fill="#c23d17">?</text>`)],
  },
  { title: 'Open the books', text: 'At the end every book is opened page by page. Put a gold star on the drawing and the words you like best.', art: () => [star()] },
];

/** `onDone` runs when it is dismissed. */
export function guide(onDone: () => void): HTMLElement {
  let i = 0;
  const art = h('div', { class: 'dt-guide-art' });
  const title = h('h3');
  const text = h('p');
  const count = h('span', { class: 'dt-guide-count' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? (i++, show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const el = h('section', { class: 'dt-guide', attrs: { 'aria-label': 'How it works' } }, art, h('div', { class: 'dt-guide-text', attrs: { 'aria-live': 'polite' } }, title, text), h('div', { class: 'dt-guide-foot' }, count, skip, next));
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
