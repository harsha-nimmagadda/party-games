import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, WORD_SETS, type Level, type SRAction, type SRPriv, type SRPub, type SRSettings, type SRState, type WordSet } from './engine';
import { createUI } from './ui';

/** Home-card icon: a sketch pad with a doodled star and a pencil. viewBox 0 0 100 100. */
const icon = `
  <rect x="12" y="14" width="62" height="62" rx="8" fill="#fffdf6" stroke="#1b1035" stroke-width="4"/>
  <path d="M43 26 l6 13 14 1 -11 9 4 14 -13 -8 -12 8 4 -14 -11 -9 14 -1z" fill="#ffd23f" stroke="#1b1035" stroke-width="3" stroke-linejoin="round"/>
  <path d="M22 68 q10 -8 20 0 t20 0" fill="none" stroke="#ff4fa3" stroke-width="4" stroke-linecap="round"/>
  <g transform="rotate(45 74 70)">
    <rect x="66" y="40" width="16" height="44" rx="3" fill="#2de2e6" stroke="#1b1035" stroke-width="3.5"/>
    <path d="M66 84 l8 12 8 -12z" fill="#ffc48a" stroke="#1b1035" stroke-width="3.5" stroke-linejoin="round"/>
    <rect x="66" y="36" width="16" height="9" rx="3" fill="#ff7ad9" stroke="#1b1035" stroke-width="3.5"/>
  </g>`;

const game: GameDef<SRState, SRAction, SRPub, SRPriv, SRSettings> = {
  id: 'sketch-rush',
  name: 'Sketch Rush',
  blurb: 'One person draws, everyone races to guess. No letters, no numbers, just doodles!',
  rules: [
    'Players take turns drawing. The drawer secretly picks one of three words and sketches it on their phone.',
    'Everyone else watches the drawing appear live and types guesses. No letters or numbers in the drawing!',
    'Wrong guesses show up for all to see. Get it right and only your name pops up, never the word.',
    'A near miss gives you a private "so close!" hint. The blanks show the word length; letters appear as time runs down.',
    'Faster guesses score more (bonus for the first three). The drawer scores for every player who gets it.',
    'Everyone draws once per round (in very big rooms up to 16 people draw per round). Most points wins!',
  ],
  minPlayers: 2,
  maxPlayers: 16,
  bigRoomMax: 50,
  passAndPlay: false,
  hiddenInfo: true,
  order: 400,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rounds} round${s.rounds === 1 ? '' : 's'} · ${s.seconds}s · ${s.level} · ${WORD_SETS[s.words].name}${s.adult ? ' · 18+' : ''}`,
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
};

export default game;
