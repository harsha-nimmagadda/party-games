import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type PDAction, type PDPriv, type PDPub, type PDSettings, type PDState } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import '@fontsource/tilt-neon/400.css';
import '@fontsource/work-sans/500.css';
import '@fontsource/work-sans/700.css';
import './theme.css';
import { createUI } from './ui';

/** Home-card icon: a microphone between two spotlights, a star and a bolt. */
const icon = `
  <rect x="8" y="8" width="84" height="84" rx="14" fill="#7a342a" stroke="#1b1035" stroke-width="4"/>
  <path d="M10 30h80M10 52h80M10 74h80M36 10v20M66 10v20M22 30v22M50 30v22M78 30v22M36 52v22M66 52v22M22 74v16M78 74v16" stroke="#4a1f1a" stroke-width="2.5"/>
  <path d="M28 10L12 90h36zM72 10L52 90h36z" fill="#ffe9b0" opacity=".55"/>
  <rect x="47" y="52" width="6" height="38" fill="#e8eaee" stroke="#1b1035" stroke-width="2.5"/>
  <rect x="37" y="18" width="26" height="42" rx="13" fill="#2b2d33" stroke="#1b1035" stroke-width="3.5"/>
  <path d="M39 30h22M39 38h22M46 20v38M54 20v38" stroke="#aeb2ba" stroke-width="2"/><path d="M38 47h24" stroke="#ffe9b0" stroke-width="4"/>
  <path d="M22 50l3.2 7 7.6.9-5.6 5.2 1.5 7.5L22 66.9l-6.7 3.7 1.5-7.5-5.6-5.2 7.6-.9z" fill="#5ff2d0" stroke="#1b1035" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M81 48L69 62h7l-2 11 13-15h-8z" fill="#ff8fc8" stroke="#1b1035" stroke-width="2.5" stroke-linejoin="round"/>`;

const game: GameDef<PDState, PDAction, PDPub, PDPriv, PDSettings> = {
  id: 'punchline-duel',
  name: 'Punchline Duel',
  blurb: 'Write funny answers, then watch them go head to head. The room decides.',
  rules: [
    'Rounds 1 and 2: you get two prompts, and each prompt goes to one other player too. Write your funniest answer (up to 60 characters) before the time is up. What you have typed by then is sent for you.',
    'Then the duels: two answers to the same prompt, without names. Everybody except the two writers taps the funnier one. Names and votes come after the vote.',
    'The votes share the points: 1000 in each duel, 2000 in round 2. Win every vote (2 or more) and it is a sweep: 250 on top, 500 in round 2.',
    'Fewer than 3 votes? The house adds one vote to each side, so a single vote never decides everything. No votes at all: the points are split.',
    'If one answer is missing, there is no vote and the other one gets three quarters of the points. If both are missing, the duel is left out.',
    'The final: one prompt for everybody. Pick your favorites, never your own: up to 3 when there are 7 answers or more, 2 with 5 or 6, otherwise 1. Every pick is worth 300 points.',
    'The first 10 players write. Everybody else is the audience and votes too. All audience votes together count as 3 votes at most.',
    'Equal scores share the win.',
  ],
  minPlayers: 3,
  maxPlayers: 16,
  bigRoomMax: 100,
  passAndPlay: false,
  hiddenInfo: true,
  order: 80,
  icon,
  renderHero,
  renderHelp: () => guide(() => {}),
  renderResults,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.writeSec}\u00a0s to write · ${s.voteSec}\u00a0s to vote${s.adult ? ' · 18+' : ''}`,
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
