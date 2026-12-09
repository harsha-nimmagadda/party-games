import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type BIAction, type BIPriv, type BIPub, type BISettings, type BIState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a leaf-green chameleon-ish blob camouflaged in a 2x2 grid. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="12" width="36" height="36" rx="7" fill="#ffd23f" stroke="#1b1035" stroke-width="3.5"/>
  <rect x="54" y="12" width="36" height="36" rx="7" fill="#2de2e6" stroke="#1b1035" stroke-width="3.5"/>
  <rect x="10" y="54" width="36" height="34" rx="7" fill="#ff4fa3" stroke="#1b1035" stroke-width="3.5"/>
  <rect x="54" y="54" width="36" height="34" rx="7" fill="#a98bff" stroke="#1b1035" stroke-width="3.5"/>
  <ellipse cx="50" cy="52" rx="27" ry="20" fill="#7ee26b" stroke="#1b1035" stroke-width="4"/>
  <path d="M74 44 q14 -2 12 12 q-2 10 -12 6" fill="none" stroke="#1b1035" stroke-width="4" stroke-linecap="round"/>
  <circle cx="36" cy="44" r="9" fill="#fff" stroke="#1b1035" stroke-width="3.5"/>
  <circle cx="38" cy="45" r="3.5" fill="#1b1035"/>
  <path d="M30 62 q10 8 22 2" fill="none" stroke="#1b1035" stroke-width="3.5" stroke-linecap="round"/>`;

const game: GameDef<BIState, BIAction, BIPub, BIPriv, BISettings> = {
  id: 'blend-in',
  name: 'Blend In',
  blurb: 'Everyone knows the secret word except the Blender. Give clues, but do not give it away!',
  rules: [
    'A topic shows 16 words. One is the secret word. Everyone sees it on their own phone except the Blender, who just sees "Blender".',
    'In turn, everybody gives ONE clue word (typed for all to see, or said out loud) that hints at the secret word.',
    'Be clear enough for your friends, vague enough that the Blender cannot work it out. The Blender fakes it!',
    'Then talk it over and everybody secretly votes for who they think the Blender is. Ties go to a revote or turn order.',
    'A caught Blender gets one guess at the secret word. Guess right and they still escape.',
    'Blender unaccused: +2. Caught but guessed the word: +1. Caught and wrong: everybody else +2.',
  ],
  minPlayers: 3,
  maxPlayers: 12,
  bigRoomMax: 24,
  passAndPlay: true,
  hiddenInfo: true,
  order: 130,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rounds} rounds · ${s.clues === 'typed' ? 'typed' : 'spoken'} clues · ${s.discuss}s talk${s.blenders === 2 ? ' · 2 Blenders (10+)' : ''}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Rounds', [3, 5, 7].map((r) => ({ value: r, text: String(r) })), () => get().rounds, (v) => set({ ...get(), rounds: v as BISettings['rounds'] }), { disabled }),
        segmented<string>(
          'Clues',
          [
            { value: 'typed', text: 'Typed clues', sub: 'shown to everyone' },
            { value: 'spoken', text: 'Say it out loud', sub: 'just tap Done' },
          ],
          () => get().clues,
          (v) => set({ ...get(), clues: v as BISettings['clues'] }),
          { disabled },
        ),
        segmented<number>('Discussion', [60, 90].map((d) => ({ value: d, text: `${d} s` })), () => get().discuss, (v) => set({ ...get(), discuss: v as BISettings['discuss'] }), { disabled }),
        segmented<string>(
          'Vote ties',
          [
            { value: 'revote', text: 'Revote', sub: 'then turn order' },
            { value: 'turn', text: 'Turn order', sub: 'earliest accused' },
          ],
          () => get().tie,
          (v) => set({ ...get(), tie: v as BISettings['tie'] }),
          { disabled },
        ),
        segmented<number>(
          'Blenders',
          [
            { value: 1, text: '1' },
            { value: 2, text: '2', sub: '10+ players' },
          ],
          () => get().blenders,
          (v) => set({ ...get(), blenders: v as BISettings['blenders'] }),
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
