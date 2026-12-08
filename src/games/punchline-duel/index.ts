import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type PDAction, type PDPriv, type PDPub, type PDSettings, type PDState } from './engine';
import { createUI } from './ui';

/** Home-card icon: two speech bubbles facing off. */
const icon = `
  <path d="M8 14 h46 a8 8 0 0 1 8 8 v22 a8 8 0 0 1 -8 8 h-24 l-14 12 v-12 h-8 a8 8 0 0 1 -8 -8 v-22 a8 8 0 0 1 8 -8z" fill="#ff4fa3" stroke="#1b1035" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M92 40 h-34 a8 8 0 0 0 -8 8 v18 a8 8 0 0 0 8 8 h18 l12 11 v-11 h4 a8 8 0 0 0 8 -8 v-18 a8 8 0 0 0 -8 -8z" transform="translate(-6 4)" fill="#2de2e6" stroke="#1b1035" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M20 30 h30 M20 40 h20" stroke="#1b1035" stroke-width="4" stroke-linecap="round"/>
  <circle cx="64" cy="64" r="4" fill="#1b1035"/><circle cx="78" cy="64" r="4" fill="#1b1035"/>
  <path d="M62 74 q9 8 18 0" stroke="#1b1035" stroke-width="3.5" fill="none" stroke-linecap="round"/>
  <path d="M44 4 l4 10 l-9 -3z" fill="#ffd23f" stroke="#1b1035" stroke-width="2.5" stroke-linejoin="round"/>`;

const game: GameDef<PDState, PDAction, PDPub, PDPriv, PDSettings> = {
  id: 'punchline-duel',
  name: 'Punchline Duel',
  blurb: 'Write funny answers, then watch them go head to head. The room picks the winner.',
  rules: [
    'Rounds 1 and 2: every prompt goes to two players, and everyone gets two prompts. Write your funniest answer (60 characters max) before the timer ends.',
    'Each duel is shown to the whole room. Everyone except the two authors taps the funnier answer. Nobody knows who wrote what until the votes are in.',
    'Points = the round multiplier x 1000, split by votes. Win every vote for a SWEEP! bonus. Round 2 is worth double.',
    'Final round: one prompt, everybody answers, and you each pick up to 3 favourites (never your own). Votes are worth triple.',
    'Only the first 10 players write. If the room is bigger, the rest are the audience: they vote, and their votes count as a bonus block (10%).',
    'Skip an answer and it shows as "(no answer)". Stuck? Tap Inspire me for a starter.',
  ],
  minPlayers: 3,
  maxPlayers: 16,
  bigRoomMax: 100,
  passAndPlay: false,
  hiddenInfo: true,
  order: 70,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.writeSec}s writing · ${s.voteSec}s voting${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Writing time', [60, 90].map((v) => ({ value: v, text: `${v} s` })), () => get().writeSec, (v) => set({ ...get(), writeSec: v as PDSettings['writeSec'] }), { disabled }),
        segmented<number>('Voting time per duel', [15, 20].map((v) => ({ value: v, text: `${v} s` })), () => get().voteSec, (v) => set({ ...get(), voteSec: v as PDSettings['voteSec'] }), { disabled }),
        adultToggle(() => get().adult, (v) => set({ ...get(), adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
};

export default game;
