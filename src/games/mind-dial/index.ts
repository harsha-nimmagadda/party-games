import { h } from '../../ui/dom';
import { adultToggle, segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type MDAction, type MDPriv, type MDPub, type MDSettings, type MDState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a dial with a needle and a bullseye band. */
const icon = `
  <path d="M10 72 A40 40 0 0 1 90 72 Z" fill="#fff" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M18 72 A32 32 0 0 1 82 72" fill="none" stroke="#2de2e6" stroke-width="8"/>
  <path d="M44 41 A32 32 0 0 1 66 46 L60 56 A20 20 0 0 0 48 52Z" fill="#ffd23f" stroke="#1b1035" stroke-width="2"/>
  <path d="M50 72 L66 38" stroke="#1b1035" stroke-width="5" stroke-linecap="round"/>
  <path d="M50 72 L66 38" stroke="#ff4fa3" stroke-width="2.5" stroke-linecap="round"/>
  <circle cx="50" cy="72" r="8" fill="#a98bff" stroke="#1b1035" stroke-width="4"/>
  <rect x="12" y="80" width="76" height="9" rx="4.5" fill="#ff4fa3" stroke="#1b1035" stroke-width="3"/>`;

const game: GameDef<MDState, MDAction, MDPub, MDPriv, MDSettings> = {
  id: 'mind-dial',
  name: 'Mind Dial',
  blurb: 'Give a clue, and see whether your friends can find the secret spot between two opposites.',
  rules: [
    'Every turn one player is the Reader. The card shows two opposite ends, like Cold and Hot. Only the Reader sees the secret target on the dial.',
    'The Reader types a short clue (40 characters) that places something on the spectrum: "soup" is a good hint for lukewarm. No numbers!',
    'Everyone else slides their own dial to where they think the target is, then taps Lock in.',
    'Reveal: closer is better. A bullseye is 4 points, close is 3, near is 2, a miss is nothing. The Reader earns the average of the guessers.',
    'Teams: only the Reader\'s team guesses, with the team dial as the average of its needles. The other team then bets "further left or right" for a bonus point.',
    'Pass and play: the Reader looks alone, then everyone slides one dial together.',
  ],
  minPlayers: 2,
  maxPlayers: 16,
  bigRoomMax: 100,
  passAndPlay: true,
  hiddenInfo: true,
  order: 110,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.mode === 'teams' ? 'Teams' : 'Free for all'} · ${s.turns} turn${s.turns > 1 ? 's' : ''} each · ${s.guessSec}s guess${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>('Mode', [{ value: 'ffa', text: 'Free for all' }, { value: 'teams', text: 'Teams', sub: '4+ players, online' }], () => get().mode, (v) => set({ ...get(), mode: v as MDSettings['mode'] }), { disabled }),
        segmented<number>('Turns as Reader', [1, 2].map((t) => ({ value: t, text: String(t) })), () => get().turns, (v) => set({ ...get(), turns: v as MDSettings['turns'] }), { disabled }),
        segmented<number>('Guess time', [45, 60].map((t) => ({ value: t, text: `${t}s` })), () => get().guessSec, (v) => set({ ...get(), guessSec: v as MDSettings['guessSec'] }), { disabled }),
        toggle('Team bets', () => get().bets, (v) => set({ ...get(), bets: v }), { disabled, hint: 'Teams: the other team bets left or right for a bonus point' }),
        adultToggle(() => get().adult, (v) => set({ ...get(), adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
};

export default game;
