/** Three steps for first-timers. Inline (never a pop-up over a running clock), one step at a time, remembered once closed. */
import { h } from '../../ui/dom';
import { readStore, writeStore } from '../../ui/storage';

const KEY = 'pg.mind-dial.guide';
export const guideSeen = (): boolean => readStore(KEY) === '1';

const STEPS = [
  { title: 'One Reader sees the station', text: 'The Reader knows where the hidden station sits between two opposites, and gives one clue. No numbers!' },
  { title: 'Everyone else tunes in', text: 'Drag the needle to where you think the clue belongs. The knobs move it a tiny bit. Then lock it in.' },
  { title: 'The shutter slides open', text: 'Land on the station for 4 points. Close by is 3 or 2. The Reader earns the average of the guesses.' },
];

const ART = [
  '<rect x="6" y="10" width="68" height="36" rx="5" fill="#e9a93d"/><rect x="6" y="32" width="68" height="14" fill="#1b1410"/><rect x="44" y="32" width="14" height="14" fill="#fff3d6"/><path d="M22 10v10M30 10v7M38 10v7M46 10v10M54 10v7M62 10v7" stroke="#1b1410" stroke-width="2"/><text x="51" y="44" font-size="12" font-weight="700" text-anchor="middle" fill="#1b1410">4</text>',
  '<rect x="6" y="10" width="68" height="36" rx="5" fill="#e9a93d"/><rect x="6" y="32" width="68" height="14" fill="#a88a55"/><path d="M16 10v10M24 10v7M32 10v7M40 10v10M56 10v7M64 10v10" stroke="#1b1410" stroke-width="2"/><path d="M48 8v36" stroke="#b3261e" stroke-width="4"/><path d="M34 52h28M38 48l-5 4 5 4M58 48l5 4-5 4" stroke="#f6e7c8" stroke-width="2.5" fill="none"/>',
  '<rect x="6" y="10" width="68" height="36" rx="5" fill="#e9a93d"/><rect x="6" y="32" width="68" height="14" fill="#1b1410"/><rect x="24" y="32" width="8" height="14" fill="#7a3f14"/><rect x="32" y="32" width="8" height="14" fill="#e8862e"/><rect x="40" y="32" width="14" height="14" fill="#fff3d6"/><rect x="54" y="32" width="8" height="14" fill="#e8862e"/><rect x="62" y="32" width="8" height="14" fill="#7a3f14"/><path d="M45 8v36" stroke="#b3261e" stroke-width="4"/><circle cx="45" cy="12" r="6" fill="#6cc9ba" stroke="#1b1410" stroke-width="2"/>',
];

export function guideCard(onClose: () => void): HTMLElement {
  let i = 0;
  const art = h('span', { class: 'md-guide-art', attrs: { 'aria-hidden': 'true' } });
  const title = h('b');
  const text = h('p');
  const dots = h('span', { class: 'md-guide-dots' });
  const next = h('button', { class: 'btn small primary', attrs: { type: 'button' }, on: { click: () => (i < STEPS.length - 1 ? ((i += 1), show()) : done()) } });
  const skip = h('button', { class: 'btn small ghost', text: 'Skip', attrs: { type: 'button' }, on: { click: () => done() } });
  const done = () => {
    writeStore(KEY, '1');
    card.remove();
    onClose();
  };
  const show = () => {
    const s = STEPS[i]!;
    art.innerHTML = `<svg viewBox="0 0 80 58">${ART[i]!}</svg>`; // fixed markup from this file
    title.textContent = `${i + 1}. ${s.title}`;
    text.textContent = s.text;
    dots.textContent = `Step ${i + 1} of ${STEPS.length}`;
    next.textContent = i < STEPS.length - 1 ? 'Next' : 'Got it';
    skip.hidden = i === STEPS.length - 1;
  };
  const card = h('section', { class: 'md-guide', attrs: { 'aria-label': 'How it works' } }, h('div', { class: 'md-guide-main' }, art, h('div', { attrs: { 'aria-live': 'polite' } }, title, text)), h('div', { class: 'md-guide-foot' }, dots, skip, next));
  show();
  return card;
}
