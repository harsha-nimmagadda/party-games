/** The three-step guide: shown once in the first match (inside the play area), and any time from the start page. */
import { openModal } from '../../ui/dialog';
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';
import { sym, type Sym } from './art';

const KEY = 'pg.clue-grid.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';
const markSeen = () => writeStore(KEY, '1');

const tile = (kind: string, s: Sym | null, word: string) => h('span', { class: `cg-g-tile ${kind}` }, s ? sym(s) : null, h('b', { text: word }));

const STEPS: { title: string; text: string; art: () => HTMLElement }[] = [
  {
    title: 'The Navigator sees the key',
    text: 'One player in each crew knows what lies under every tile: Coral gems, Tide shells, empty sand or the whirlpool.',
    art: () => h('div', { class: 'cg-g-art' }, tile('k0', 'gem', 'Moon'), tile('k1', 'shell', 'Pizza'), tile('k2', 'sand', 'Robot'), tile('k3', 'whirl', 'Tiger')),
  },
  {
    title: 'One word and a number',
    text: '“Night 2” means: two of our tiles fit the word “night”. The clue may not be a word on the chart.',
    art: () => h('div', { class: 'cg-g-art' }, h('span', { class: 'cg-g-clue' }, 'Night', h('b', { text: '2' })), tile('up', null, 'Moon'), tile('up', null, 'Owl')),
  },
  {
    title: 'The crew digs',
    text: 'Your own treasure: dig on. Empty sand or theirs: your turn is over. The whirlpool: your crew loses the round. First crew to find all its treasure wins.',
    art: () => h('div', { class: 'cg-g-art' }, tile('r0', 'gem', 'Moon'), tile('r2', 'sand', 'Robot'), tile('r3', 'whirl', 'Tiger')),
  },
];

/** The guide as a card. `done` runs when it is finished or skipped. */
export function guideCard(done: () => void): HTMLElement {
  let i = 0;
  const box = h('div', { class: 'cg-guide-step', attrs: { 'aria-live': 'polite' } });
  const dots = h('span', { class: 'cg-guide-dots', attrs: { 'aria-hidden': 'true' } }, ...STEPS.map(() => h('i')));
  const finish = () => {
    markSeen();
    done();
  };
  const skip = h('button', { class: 'btn ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: finish } });
  const next = h('button', { class: 'btn primary', attrs: { type: 'button' }, on: { click: () => (i === STEPS.length - 1 ? finish() : (i++, show())) } });
  const show = () => {
    const s = STEPS[i]!;
    box.replaceChildren(s.art(), h('h3', { text: `${i + 1}. ${s.title}` }), h('p', { text: s.text }));
    next.textContent = i === STEPS.length - 1 ? 'Got it' : 'Next';
    skip.style.visibility = i === STEPS.length - 1 ? 'hidden' : '';
    Array.from(dots.children).forEach((d, k) => d.classList.toggle('on', k === i));
  };
  show();
  return h('section', { class: 'cg-guide', attrs: { 'aria-label': 'How it works' } }, box, h('div', { class: 'cg-guide-foot' }, skip, dots, next));
}

export function openGuide(): void {
  const m = openModal({ title: 'How it works', variant: 'small cg-guide-modal', transient: true, body: [guideCard(() => m.close())] });
}
