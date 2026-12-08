import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type FBAction, type FBPriv, type FBPub, type FBSettings, type FBState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a white answer card fanned over a dark prompt card with a blank. */
const icon = `
  <rect x="14" y="14" width="46" height="62" rx="8" fill="#2b165c" stroke="#1b1035" stroke-width="4" transform="rotate(-10 37 45)"/>
  <path d="M24 38h24" stroke="#ffd23f" stroke-width="5" stroke-dasharray="6 4" stroke-linecap="round" transform="rotate(-10 37 45)"/>
  <path d="M24 26h26" stroke="#fbf7ff" stroke-width="4" stroke-linecap="round" transform="rotate(-10 37 45)"/>
  <rect x="38" y="26" width="46" height="62" rx="8" fill="#fffaf0" stroke="#1b1035" stroke-width="4" transform="rotate(8 61 57)"/>
  <path d="M48 46h26M48 58h20" stroke="#ff4fa3" stroke-width="5" stroke-linecap="round" transform="rotate(8 61 57)"/>
  <circle cx="76" cy="26" r="11" fill="#2de2e6" stroke="#1b1035" stroke-width="4"/>
  <path d="M71 26l4 4 7-8" stroke="#1b1035" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;

const game: GameDef<FBState, FBAction, FBPub, FBPriv, FBSettings> = {
  id: 'fill-the-blank',
  name: 'Fill the Blank',
  blurb: 'Play your funniest card to complete the prompt. The judge crowns the winner.',
  rules: [
    'Each round one player is the judge and reads the prompt card with one or two blanks.',
    'Everyone else secretly plays the funniest answer card from their hand of seven (two cards, in order, if the prompt has two blanks).',
    'Blank cards let you write your own answer (up to 60 characters). The host chooses how many each player gets.',
    'When everyone is in, or time is up, the answers appear anonymously and shuffled. The judge taps the funniest one.',
    'The author is revealed and scores a point. Then the next player becomes the judge and hands are refilled to seven.',
    'Stuck with bad cards? Trade in your whole hand once per game.',
    'First to the target score (5, 7 or 10) wins.',
  ],
  minPlayers: 3,
  maxPlayers: 16,
  bigRoomMax: 24,
  passAndPlay: false,
  hiddenInfo: true,
  order: 110,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `First to ${s.target} · ${s.timer}s · ${s.blanks === 0 ? 'no blank cards' : `${s.blanks} blank card${s.blanks === 1 ? '' : 's'}`}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Points to win', [5, 7, 10].map((v) => ({ value: v, text: String(v) })), () => get().target, (v) => set({ ...get(), target: v as FBSettings['target'] }), { disabled }),
        segmented<number>('Time to choose', [60, 90].map((v) => ({ value: v, text: `${v} s` })), () => get().timer, (v) => set({ ...get(), timer: v as FBSettings['timer'] }), { disabled }),
        segmented<number>(
          'Blank cards per hand',
          [0, 1, 2].map((v) => ({ value: v, text: String(v), sub: v === 0 ? 'deck only' : 'write your own' })),
          () => get().blanks,
          (v) => set({ ...get(), blanks: v as FBSettings['blanks'] }),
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
