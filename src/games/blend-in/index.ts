import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/syne/700.css';
import '@fontsource/syne/800.css';
import './theme.css';
import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type BIAction, type BIPriv, type BIPub, type BISettings, type BIState } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: four coats of paint, one patch in the wrong colour and running. viewBox 0 0 100 100. */
const icon = `
  <rect x="7" y="8" width="86" height="84" rx="9" fill="#f2f0ea" stroke="#1b1035" stroke-width="5"/>
  <path d="M10 25h80" stroke="#e07a5f" stroke-width="17"/><path d="M10 45h80" stroke="#7fa99b" stroke-width="17"/><path d="M10 65h80" stroke="#f2cc8f" stroke-width="17"/>
  <path d="M40 34h40v22h-5v16a5 5 0 0 1-10 0V56h-5v25a5 5 0 0 1-10 0V56H40z" fill="#8d5a97" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M48 43h12" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;

const game: GameDef<BIState, BIAction, BIPub, BIPriv, BISettings> = {
  id: 'blend-in',
  name: 'Blend In',
  blurb: 'Everyone knows the secret word except the Blender. Give a clue, but do not give it away!',
  rules: [
    'The chart shows 16 words. One is the secret word. Hold your card to see it. The Blender only sees "the Blender".',
    'In turn, everybody gives ONE word as a clue. It cannot be one of the 16 words, or contain one, and nobody may repeat a clue.',
    'Be clear enough for your friends, but vague enough that the Blender cannot work it out. The Blender bluffs.',
    'Then talk. The vote starts when more than half are ready, or when the time is up.',
    'The player with the most votes is accused. After a tie there is one more vote; if it is still a tie, whoever gave a clue first is accused. Without any votes nobody is accused.',
    'A caught Blender has one guess at the secret word.',
    'Blender not accused: 2 points. Caught but names the word: 1 point. Caught and wrong: 2 points for everybody else.',
    'With 2 Blenders (10 or more players) the two players with the most votes are accused, and both Blenders must be caught and guess wrong.',
  ],
  minPlayers: 3,
  maxPlayers: 12,
  bigRoomMax: 24,
  passAndPlay: true,
  hiddenInfo: true,
  curtainNote: 'Everyone else: look away!',
  renderHero,
  renderHelp: () => h('div', { class: 'bi-help' }, guide(() => undefined)),
  renderResults,
  order: 130,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rounds} rounds · clues ${s.clues === 'typed' ? 'typed' : 'said aloud'} · ${s.discuss}s talk${s.blenders === 2 ? ' · 2 Blenders from 10 players' : ''}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Rounds', [3, 5, 7].map((r) => ({ value: r, text: String(r) })), () => get().rounds, (v) => set({ ...get(), rounds: v as BISettings['rounds'] }), { disabled }),
        segmented<string>(
          'Clues',
          [
            { value: 'typed', text: 'Typed', sub: 'all can read them' },
            { value: 'spoken', text: 'Said aloud', sub: 'same room or call' },
          ],
          () => get().clues,
          (v) => set({ ...get(), clues: v as BISettings['clues'] }),
          { disabled },
        ),
        segmented<number>('Discussion', [60, 90].map((d) => ({ value: d, text: `${d} s` })), () => get().discuss, (v) => set({ ...get(), discuss: v as BISettings['discuss'] }), { disabled }),
        segmented<string>(
          'After a tie',
          [
            { value: 'revote', text: 'Vote again', sub: 'once' },
            { value: 'turn', text: 'First in turn', sub: 'is accused' },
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
