import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, MAX_PLAYERS, MIN_PLAYERS, parseSettings, type DTAction, type DTPriv, type DTPub, type DTSettings, type DTState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a sketchbook with a doodle and a speech bubble. viewBox 0 0 100 100, bright fills, dark outlines. */
const icon = `
  <rect x="12" y="22" width="54" height="64" rx="6" fill="#fffdf6" stroke="#1b1035" stroke-width="4"/>
  <path d="M12 30 h-4 M12 42 h-4 M12 54 h-4 M12 66 h-4 M12 78 h-4" stroke="#1b1035" stroke-width="4" stroke-linecap="round"/>
  <path d="M22 70 q8 -22 16 -6 t16 -10" fill="none" stroke="#ff4fa3" stroke-width="5" stroke-linecap="round"/>
  <circle cx="30" cy="40" r="7" fill="#ffd23f" stroke="#1b1035" stroke-width="3"/>
  <path d="M56 10 h32 a6 6 0 0 1 6 6 v18 a6 6 0 0 1 -6 6 h-18 l-9 9 v-9 h-5 a6 6 0 0 1 -6 -6 v-18 a6 6 0 0 1 6 -6z" fill="#2de2e6" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <text x="72" y="33" font-size="20" font-weight="900" text-anchor="middle" fill="#1b1035" font-family="sans-serif">?</text>`;

const game: GameDef<DTState, DTAction, DTPub, DTPriv, DTSettings> = {
  id: 'doodle-telephone',
  name: 'Doodle Telephone',
  blurb: 'Draw it, guess it, pass it on: watch your secret word go hilariously wrong.',
  rules: [
    'Everyone starts a book with a secret prompt: pick one of two dealt words (or write your own, if the host allows it).',
    'The books pass round the table. If you are handed words, draw them. If you are handed a drawing, guess what it is in a few words.',
    'You only ever see the one page right before yours. Everyone plays at the same time; when the timer ends your page is sent as it is.',
    'When every book is full, flip through them together, page by page. Anyone can tap Next.',
    'At the end of each book, star your favourite drawing and your favourite guess (not your own). Most stars wins bragging rights.',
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
    summary: (s) => `${s.prompts === 'write' ? 'own prompts' : 'dealt words'} · draw ${s.drawSec}s · guess ${s.guessSec}s · ${s.length === 'full' ? 'full circle' : `${s.length} pages`}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>(
          'Prompts',
          [
            { value: 'pick', text: 'Dealt words', sub: 'pick 1 of 2' },
            { value: 'write', text: 'Write your own', sub: 'or pick a word' },
          ],
          () => get().prompts,
          (v) => set({ ...get(), prompts: v as DTSettings['prompts'] }),
          { disabled },
        ),
        segmented<number>('Drawing time', [60, 90, 120].map((v) => ({ value: v, text: `${v}s` })), () => get().drawSec, (v) => set({ ...get(), drawSec: v as DTSettings['drawSec'] }), { disabled }),
        segmented<number>('Guessing time', [30, 45, 60].map((v) => ({ value: v, text: `${v}s` })), () => get().guessSec, (v) => set({ ...get(), guessSec: v as DTSettings['guessSec'] }), { disabled }),
        segmented<string>(
          'Book length',
          [
            { value: 'full', text: 'Full circle', sub: 'everyone' },
            { value: '6', text: '6 pages' },
            { value: '4', text: '4 pages', sub: 'quick' },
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
};

export default game;
