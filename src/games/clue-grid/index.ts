import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type CGAction, type CGPriv, type CGPub, type CGSettings, type CGState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a 3x3 corner of the map with two crew tiles, a whirlpool and a treasure gem. */
const icon = `
  <rect x="8" y="8" width="84" height="84" rx="12" fill="#f6e7c4" stroke="#1b1035" stroke-width="4"/>
  <rect x="16" y="16" width="20" height="20" rx="4" fill="#ff4fa3" stroke="#1b1035" stroke-width="3"/>
  <rect x="40" y="16" width="20" height="20" rx="4" fill="#fff6dd" stroke="#1b1035" stroke-width="3"/>
  <rect x="64" y="16" width="20" height="20" rx="4" fill="#2de2e6" stroke="#1b1035" stroke-width="3"/>
  <rect x="16" y="40" width="20" height="20" rx="4" fill="#fff6dd" stroke="#1b1035" stroke-width="3"/>
  <rect x="40" y="40" width="20" height="20" rx="4" fill="#1b1035" stroke="#1b1035" stroke-width="3"/>
  <path d="M50 50 m-6 0 a6 6 0 1 1 6 6 a3.5 3.5 0 1 1 -3.5 -3.5" fill="none" stroke="#a98bff" stroke-width="2.5"/>
  <rect x="64" y="40" width="20" height="20" rx="4" fill="#ff4fa3" stroke="#1b1035" stroke-width="3"/>
  <rect x="16" y="64" width="20" height="20" rx="4" fill="#2de2e6" stroke="#1b1035" stroke-width="3"/>
  <rect x="40" y="64" width="20" height="20" rx="4" fill="#fff6dd" stroke="#1b1035" stroke-width="3"/>
  <path d="M66 70 h16 l-8 12z M66 70 l4 -5 h8 l4 5" fill="#ffd23f" stroke="#1b1035" stroke-width="3" stroke-linejoin="round"/>`;

const game: GameDef<CGState, CGAction, CGPub, CGPriv, CGSettings> = {
  id: 'clue-grid',
  name: 'Clue Grid',
  blurb: 'Two crews, one map of words. Give one-word clues to dig up your treasure first.',
  rules: [
    'Two crews (Pink and Cyan) share a 5×5 map of words. Each round, one player per crew is the Navigator.',
    'Only the Navigators see the secret key: which tiles hide their crew’s treasure, which are empty sand, and the one 🌀 whirlpool.',
    'On your turn, your Navigator gives ONE word and a number: how many tiles it links to (the word can’t be on the map or part of a map word).',
    'Your crew points at tiles and digs them up one by one: up to the number + 1 digs (0 or ∞ = no limit). You may stop after one dig.',
    'Your treasure: keep digging. Empty sand or the other crew’s treasure: your turn ends. The whirlpool: your crew loses the round!',
    'First crew to dig up all its treasure wins the round (the starting crew has 9 tiles, the other 8). Win the most rounds to win the match.',
  ],
  minPlayers: 4,
  maxPlayers: 16,
  bigRoomMax: 60,
  passAndPlay: false,
  hiddenInfo: true,
  order: 110,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) =>
      [s.rounds === 1 ? '1 round' : `best of ${s.rounds}`, s.timer ? `${s.timer}s turns` : 'no timer', s.giver === 'rotate' ? 'navigators rotate' : 'fixed navigators', s.teams === 'shuffle' ? 'shuffled crews' : 'crews by seat', s.adult ? '18+' : ''].filter(Boolean).join(' · '),
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Match', [1, 3, 5].map((r) => ({ value: r, text: r === 1 ? '1 round' : `Best of ${r}` })), () => get().rounds, (v) => set({ ...get(), rounds: v as CGSettings['rounds'] }), { disabled }),
        segmented<number>('Turn timer', [0, 60, 90, 120].map((t) => ({ value: t, text: t ? `${t}s` : 'Off' })), () => get().timer, (v) => set({ ...get(), timer: v as CGSettings['timer'] }), { disabled }),
        segmented<string>(
          'Navigator',
          [
            { value: 'rotate', text: 'Rotate', sub: 'new one each round' },
            { value: 'fixed', text: 'Fixed', sub: 'same player' },
          ],
          () => get().giver,
          (v) => set({ ...get(), giver: v as CGSettings['giver'] }),
          { disabled },
        ),
        segmented<string>(
          'Crews',
          [
            { value: 'shuffle', text: 'Shuffle', sub: 'random, balanced' },
            { value: 'alternate', text: 'By seat', sub: '1st Pink, 2nd Cyan…' },
          ],
          () => get().teams,
          (v) => set({ ...get(), teams: v as CGSettings['teams'] }),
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
