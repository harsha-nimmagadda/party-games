import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type UCAction, type UCPriv, type UCPub, type UCSettings, type UCState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a detective hat and a magnifying glass. viewBox 0 0 100 100, bright fills, dark outlines. */
const icon = `
  <ellipse cx="44" cy="44" rx="34" ry="9" fill="#a98bff" stroke="#1b1035" stroke-width="3"/>
  <path d="M24 42 q4 -26 20 -26 q16 0 20 26z" fill="#a98bff" stroke="#1b1035" stroke-width="3"/>
  <path d="M25 37 q19 7 38 0" stroke="#ff4fa3" stroke-width="5"/>
  <circle cx="62" cy="66" r="14" fill="#2de2e6" fill-opacity=".35" stroke="#1b1035" stroke-width="4"/>
  <path d="M72 76 l14 14" stroke="#1b1035" stroke-width="7"/>
  <path d="M72 76 l14 14" stroke="#ffd23f" stroke-width="3"/>`;

const game: GameDef<UCState, UCAction, UCPub, UCPriv, UCSettings> = {
  id: 'undercover',
  name: 'Undercover',
  blurb: 'Everyone knows the secret place, except the spy hiding among you.',
  rules: [
    'Everyone secretly learns the same location and a role there, except the spy, who only learns they are the spy.',
    'Take turns asking each other questions about the place. Prove you know it without making it obvious to the spy.',
    'Anyone can call a vote on a suspect once per round. If everyone else votes yes, the suspect is revealed.',
    'The spy can stop the round at any time and guess the location from the list.',
    'When the clock runs out, everyone votes for the spy at once.',
    'Town wins: +1 each (+1 for a correct accuser). Spies win: +2 each (+2 more for guessing the place).',
  ],
  minPlayers: 3,
  maxPlayers: 12,
  bigRoomMax: 30,
  passAndPlay: true,
  hiddenInfo: true,
  order: 120,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.rounds} rounds · ${s.minutes} min · ${s.spies === 'auto' ? 'auto spies' : s.spies === 1 ? '1 spy' : `${s.spies} spies`}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Round length', [5, 8, 10].map((m) => ({ value: m, text: `${m} min` })), () => get().minutes, (v) => set({ ...get(), minutes: v as UCSettings['minutes'] }), { disabled }),
        segmented<number>('Rounds', [3, 5, 7].map((r) => ({ value: r, text: String(r) })), () => get().rounds, (v) => set({ ...get(), rounds: v as UCSettings['rounds'] }), { disabled }),
        segmented<string>(
          'Spies',
          [
            { value: 'auto', text: 'Auto', sub: '1 / 2 / 3 by size' },
            { value: '1', text: '1' },
            { value: '2', text: '2', sub: '6+ players' },
            { value: '3', text: '3', sub: '9+ players' },
          ],
          () => String(get().spies),
          (v) => set({ ...get(), spies: v === 'auto' ? 'auto' : (Number(v) as 1 | 2 | 3) }),
          { disabled },
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
