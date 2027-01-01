import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, MAX_PLAYERS, MIN_PLAYERS, parseSettings, type DTAction, type DTPriv, type DTPub, type DTSettings, type DTState } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import '@fontsource/chewy/400.css';
import '@fontsource/short-stack/400.css';
import './theme.css';
import { createUI } from './ui';

/** Home-card icon: two tin cans on a string with a doodled page riding on it. viewBox 0 0 100 100. */
const icon = `
  <path d="M22 34Q50 66 78 34" fill="none" stroke="#1b1035" stroke-width="8" stroke-linecap="round"/><path d="M22 34Q50 66 78 34" fill="none" stroke="#c99256" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M5 20v28q0 6 15 6t15-6V20z" fill="#3d7ea6" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/><ellipse cx="20" cy="20" rx="15" ry="5.5" fill="#e3e7ea" stroke="#1b1035" stroke-width="4"/>
  <path d="M65 20v28q0 6 15 6t15-6V20z" fill="#e4572e" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/><ellipse cx="80" cy="20" rx="15" ry="5.5" fill="#e3e7ea" stroke="#1b1035" stroke-width="4"/>
  <path d="M8 36q12 6 24 0M68 36q12 6 24 0" fill="none" stroke="#fff" stroke-width="3" opacity=".75"/>
  <g transform="rotate(-5 50 72)"><rect x="24" y="50" width="52" height="42" rx="3" fill="#fff" stroke="#1b1035" stroke-width="4"/><path d="M34 76h32l-6 9H40zM50 76V57l11 15H50" fill="none" stroke="#e4572e" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/></g>`;

const game: GameDef<DTState, DTAction, DTPub, DTPriv, DTSettings> = {
  id: 'doodle-telephone',
  name: 'Doodle Telephone',
  blurb: 'Draw it, describe it, pass it on, and see what comes out at the other end of the line.',
  rules: [
    'Everyone starts a book with a secret phrase: pick one of two, or write your own if the host allows it.',
    'The books travel down the line, and everyone works at the same time. If you get words, draw them. If you get a drawing, write what you see.',
    'You only see the one page you have to answer, never whose it is. You never work on the same book twice. With only 4 players, everyone begins by drawing their own words.',
    'You can take your page back to change it while others are still busy. When the time is up, your page is sent as it is.',
    'If a page gets lost, the next player answers the page before it, so the book goes on.',
    'Then every book is read out page by page. The page turns when more than half of you want to go on, or by itself after a while. Anyone can hold a page for longer.',
    'At the end of each book, stick one gold star on a drawing and one on some words (not your own). Most stars wins, and a tie is shared.',
  ],
  minPlayers: MIN_PLAYERS,
  maxPlayers: MAX_PLAYERS,
  passAndPlay: false,
  hiddenInfo: true,
  order: 100,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.prompts === 'write' ? 'own phrases' : 'dealt words'} · draw ${s.drawSec}s · write ${s.guessSec}s · ${s.length === 'full' ? 'long books' : `up to ${s.length} pages`}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>(
          'First phrase',
          [
            { value: 'pick', text: 'Dealt words', sub: 'pick 1 of 2' },
            { value: 'write', text: 'Write your own', sub: 'or use a word' },
          ],
          () => get().prompts,
          (v) => set({ ...get(), prompts: v as DTSettings['prompts'] }),
          { disabled },
        ),
        segmented<number>('Drawing time', [60, 90, 120].map((v) => ({ value: v, text: `${v}s` })), () => get().drawSec, (v) => set({ ...get(), drawSec: v as DTSettings['drawSec'] }), { disabled }),
        segmented<number>('Writing time', [30, 45, 60].map((v) => ({ value: v, text: `${v}s` })), () => get().guessSec, (v) => set({ ...get(), guessSec: v as DTSettings['guessSec'] }), { disabled }),
        segmented<string>(
          'Book length',
          [
            { value: '4', text: '4 pages', sub: 'quick' },
            { value: '6', text: '6 pages', sub: 'from 7 players' },
            { value: 'full', text: 'Long', sub: 'nearly everyone' },
          ],
          () => String(get().length),
          (v) => set({ ...get(), length: v === 'full' ? 'full' : (Number(v) as 4 | 6) }),
          { disabled },
        ),
        segmented<string>(
          'Words',
          [
            { value: 'easy', text: 'Easy' },
            { value: 'mixed', text: 'Mixed' },
            { value: 'hard', text: 'Tricky' },
          ],
          () => get().words,
          (v) => set({ ...get(), words: v as DTSettings['words'] }),
          { disabled },
        ),
        adultToggle(() => get().adult, (v) => set({ ...get(), adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
  renderHero,
  renderHelp: () => guide(() => {}),
  renderResults,
};

export default game;
