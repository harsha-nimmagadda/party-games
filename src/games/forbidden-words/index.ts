import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, goalRounds, goalTarget, parseSettings, type FWAction, type FWPriv, type FWPub, type FWSettings, type FWState, type Goal } from './engine';
import { createUI } from './ui';

/** Home-card icon: a speech bubble with a big red "no" sign. */
const icon = `
  <path d="M14 18 h72 a8 8 0 0 1 8 8 v34 a8 8 0 0 1 -8 8 h-40 l-18 16 v-16 h-14 a8 8 0 0 1 -8 -8 v-34 a8 8 0 0 1 8 -8z" fill="#fff6d6" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <circle cx="50" cy="43" r="19" fill="#ffffff" stroke="#ff3d5a" stroke-width="7"/>
  <path d="M37 56 L63 30" stroke="#ff3d5a" stroke-width="7" stroke-linecap="round"/>
  <path d="M30 80 q4 -6 8 0" stroke="#1b1035" stroke-width="0"/>`;

const GOAL_TEXT: Record<Goal, string> = { p15: '15 points', p25: '25 points', p35: '35 points', r3: '3 rounds', r5: '5 rounds', r8: '8 rounds' };

const game: GameDef<FWState, FWAction, FWPub, FWPriv, FWSettings> = {
  id: 'forbidden-words',
  name: 'Forbidden Words',
  blurb: 'Get your team to say the word without saying the banned ones. The other team is watching!',
  rules: [
    'Two teams take turns. Each turn one player is the describer; the clock is running.',
    'The describer sees a word and five forbidden words. Get your teammates to say the word out loud, using any words except the word itself, the forbidden ones, or gestures.',
    'Your own teammates must NOT see the screen. The other team does see the card: if you slip and say a forbidden word, they hit BUZZ.',
    'Got it: +1 and the next card. Buzzed: -1 and the next card. Skips depend on the settings (free, -1, or 3 per turn).',
    'When time is up, the cards of the turn are shown with how each one went. Then the other team goes.',
    'First team to the target score after a full round wins, or the leader after the chosen number of rounds.',
    'Online: use voice chat so teammates can shout their guesses. On one phone: the describer holds it, the other team peeks and buzzes on the same screen.',
  ],
  minPlayers: 4,
  maxPlayers: 16,
  bigRoomMax: 40,
  passAndPlay: true,
  hiddenInfo: true,
  order: 130,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => {
      const t = goalTarget(s.goal);
      const r = goalRounds(s.goal);
      return `${t !== null ? `first to ${t}` : `${r} rounds`} · ${s.secs} s turns · ${s.skips === 'free' ? 'free skips' : s.skips === 'penalty' ? 'skip -1' : '3 skips'}${s.adult ? ' · 18+' : ''}`;
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Turn length', [45, 60, 90].map((v) => ({ value: v, text: `${v} s` })), () => get().secs, (v) => set({ ...get(), secs: v as FWSettings['secs'] }), { disabled }),
        segmented<string>('Play until', (Object.keys(GOAL_TEXT) as Goal[]).map((g) => ({ value: g, text: GOAL_TEXT[g].replace(' points', ' pts').replace(' rounds', ' rounds') })), () => get().goal, (v) => set({ ...get(), goal: v as Goal }), { disabled }),
        segmented<string>(
          'Skips',
          [
            { value: 'free', text: 'Free', sub: 'no cost' },
            { value: 'penalty', text: '-1', sub: 'costs a point' },
            { value: 'limited', text: '3 per turn', sub: 'then none' },
          ],
          () => get().skips,
          (v) => set({ ...get(), skips: v as FWSettings['skips'] }),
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
