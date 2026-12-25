import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, WORD_SETS, type Level, type SRAction, type SRPriv, type SRPub, type SRSettings, type SRState, type WordSet } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import '@fontsource/cabin-sketch/400.css';
import '@fontsource/cabin-sketch/700.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import './theme.css';
import { createUI } from './ui';

/** Home-card icon: a sheet on an easel with a painted umbrella. viewBox 0 0 100 100. */
const icon = `
  <path d="M30 60 18 96M70 60l12 36M50 4v10" stroke="#1b1035" stroke-width="11" stroke-linecap="round"/>
  <path d="M30 60 18 96M70 60l12 36M50 4v10" stroke="#8a4f2a" stroke-width="5" stroke-linecap="round"/>
  <rect x="14" y="12" width="72" height="62" rx="4" fill="#efe8d8" stroke="#1b1035" stroke-width="4"/>
  <path d="M26 48q2-24 24-25 22 1 24 25-6-7-12 0-6-7-12 0-6-7-12 0-6-7-12 0z" fill="#d9442a" stroke="#1b1035" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M50 46v14q0 7-7 5" fill="none" stroke="#1b1035" stroke-width="3.5" stroke-linecap="round"/>
  <rect x="38" y="6" width="24" height="12" rx="3" fill="#2f343a" stroke="#1b1035" stroke-width="3"/>
  <rect x="9" y="70" width="82" height="12" rx="4" fill="#8a4f2a" stroke="#1b1035" stroke-width="4"/>
  <circle cx="28" cy="76" r="4.5" fill="#f2b21b"/><circle cx="43" cy="76" r="4.5" fill="#5fae62"/><circle cx="58" cy="76" r="4.5" fill="#4d9bd6"/>`;

const game: GameDef<SRState, SRAction, SRPub, SRPriv, SRSettings> = {
  id: 'sketch-rush',
  name: 'Sketch Rush',
  blurb: 'One person draws, everyone races to guess. No letters, no numbers, just drawings!',
  rules: [
    'Players take turns drawing. The artist secretly picks one of three words and draws it. No letters or numbers!',
    'Everyone else sees the lines appear and types guesses. Wrong guesses show up for all to see.',
    'Guess right and only your name shows, never the word. Capitals, accents, spaces and plurals do not matter.',
    'If you are very close, only you are told.',
    'The blanks show the letters of the word. A letter is filled in at half time, and long words get one more later.',
    'A right guess is worth 4 to 8 points, the sooner the better, plus 3, 2 or 1 for the first three. The artist gets 2 points for each person who guessed it, 16 at most.',
    'A turn also ends if the artist gives up or draws nothing at all. After 20 seconds, the people still guessing can vote to skip.',
    'Everyone draws once per round (in very big rooms 16 people draw per round). Most points wins.',
  ],
  minPlayers: 2,
  maxPlayers: 16,
  bigRoomMax: 50,
  passAndPlay: false,
  hiddenInfo: true,
  order: 30,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rounds} round${s.rounds === 1 ? '' : 's'} · ${s.seconds}s · ${s.level === 'hard' ? 'tricky' : s.level} words · ${WORD_SETS[s.words].name}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Rounds', [1, 2, 3].map((r) => ({ value: r, text: String(r), sub: r === 1 ? 'everyone draws once' : undefined })), () => get().rounds, (v) => set({ ...get(), rounds: v as SRSettings['rounds'] }), { disabled }),
        segmented<number>('Drawing time', [60, 80, 100].map((t) => ({ value: t, text: `${t}s` })), () => get().seconds, (v) => set({ ...get(), seconds: v as SRSettings['seconds'] }), { disabled }),
        segmented<Level>(
          'Words',
          [
            { value: 'easy', text: 'Easy' },
            { value: 'mixed', text: 'Mixed' },
            { value: 'hard', text: 'Tricky' },
          ],
          () => get().level,
          (v) => set({ ...get(), level: v }),
          { disabled },
        ),
        segmented<WordSet>('Theme', (Object.keys(WORD_SETS) as WordSet[]).map((k) => ({ value: k, text: WORD_SETS[k].name })), () => get().words, (v) => set({ ...get(), words: v }), { disabled }),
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
