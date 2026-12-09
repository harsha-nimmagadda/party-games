import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type BFAction, type BFPriv, type BFPub, type BFSettings, type BFState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a grinning speech bubble with a crossed-fingers sparkle. */
const icon = `
  <path d="M14 22 q0 -10 10 -10 h52 q10 0 10 10 v34 q0 10 -10 10 h-30 l-16 16 v-16 h-6 q-10 0 -10 -10z" fill="#ffd23f" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <circle cx="36" cy="34" r="5" fill="#1b1035"/>
  <path d="M58 30 l10 4 l-10 4" fill="none" stroke="#1b1035" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M30 48 q20 14 40 0" fill="#ff4fa3" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M80 70 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4z" fill="#2de2e6" stroke="#1b1035" stroke-width="3" stroke-linejoin="round"/>`;

const game: GameDef<BFState, BFAction, BFPub, BFPriv, BFSettings> = {
  id: 'big-fat-fib',
  name: 'Big Fat Fib',
  blurb: 'Weird true facts with a blank. Fill it with a lie good enough to fool your friends.',
  rules: [
    'Each round shows a strange but TRUE fact with a missing word.',
    'Secretly write a believable fake answer. Stuck? Tap "Lie for me".',
    'Everyone sees all the answers (the truth hidden among the lies) and picks the one they think is real.',
    'Find the truth: +1000 (doubled in the final round). Every player fooled by your lie: +500.',
    'Watch the reveal lie by lie, and tap 👍 on the funniest fibs.',
  ],
  minPlayers: 3,
  maxPlayers: 12,
  passAndPlay: false,
  hiddenInfo: true,
  order: 900,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rounds} rounds · ${s.write}s to lie · ${s.pick}s to pick${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Rounds', [5, 7, 10].map((r) => ({ value: r, text: String(r) })), () => get().rounds, (v) => set({ ...get(), rounds: v as BFSettings['rounds'] }), { disabled }),
        segmented<number>('Time to write', [45, 60, 90].map((r) => ({ value: r, text: `${r}s` })), () => get().write, (v) => set({ ...get(), write: v as BFSettings['write'] }), { disabled }),
        segmented<number>('Time to pick', [20, 30].map((r) => ({ value: r, text: `${r}s` })), () => get().pick, (v) => set({ ...get(), pick: v as BFSettings['pick'] }), { disabled }),
        adultToggle(() => get().adult, (v) => set({ ...get(), adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
};

export default game;
