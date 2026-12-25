import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, goalRounds, goalTarget, parseSettings, type FWAction, type FWPriv, type FWPub, type FWSettings, type FWState, type Goal } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import { TEAMS } from './teams';
import '@fontsource/anton/400.css';
import '@fontsource/courier-prime/400.css';
import '@fontsource/courier-prime/700.css';
import './theme.css';
import { createUI } from './ui';

/** Home-card icon: a secret file with a black bar, and the red button. */
const icon = `
  <g transform="rotate(-5 44 50)"><path d="M10 14h26l5 7h39v66H10z" fill="#efe3c4" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M20 34h48" stroke="#1d1b16" stroke-width="7"/><rect x="19" y="44" width="50" height="10" fill="#1d1b16"/><rect x="19" y="59" width="36" height="10" fill="#1d1b16"/></g>
  <path d="M48 73v7c0 9 10 14 22 14s22-5 22-14v-7z" fill="#e9c46a" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M54 63v9c0 6 7 9 16 9s16-3 16-9v-9z" fill="#9c1219" stroke="#1b1035" stroke-width="3.5"/><ellipse cx="70" cy="62" rx="16" ry="9.5" fill="#e02d33" stroke="#1b1035" stroke-width="3.5"/>`;

const GOAL_TEXT: Record<Goal, string> = { p15: '15 points', p25: '25 points', p35: '35 points', r3: '3 rounds', r5: '5 rounds', r8: '8 rounds' };

const game: GameDef<FWState, FWAction, FWPub, FWPriv, FWSettings> = {
  id: 'forbidden-words',
  name: 'Forbidden Words',
  blurb: 'Get your team to say the word without using the forbidden ones. The other team has a very big button.',
  rules: [
    'Two teams, the Inkwells and the Paperclips, take turns. Each turn one player describes and the clock runs.',
    'The describer opens a file: one big word and five forbidden words on black bars. Get your team to say the big word out loud. Do not say it, any forbidden word, or part of one, and make no gestures.',
    'Your own team must NOT see the file. The other team does, and listens for slips.',
    'Got it: 1 point and the next file. Skips are free, cost a point, or are limited to 3 a turn: see the settings.',
    'A slip? The other team hits BUZZ. The file is closed and one point made this turn is taken back.',
    'Fair buzzing: one buzz per file. The button is dead for a moment on every new file (1.5 seconds, or 3 after a buzz). On your own phones, whoever buzzed sits out the next file, unless they listen alone. A buzz never takes points from earlier turns, and no score goes below 0.',
    'The clock starts only when the describer presses Start. If they are not there, a teammate can step in after 10 seconds; after 30 seconds the next teammate is called. After three calls (two in a team of two) the turn is lost.',
    'If the describer leaves in the middle of a turn, a teammate goes on with the time that was left and a new file. If a team is down to one player, someone from the other team moves over. With fewer than four players the match stops.',
    'When time is up you see how every word went. Then the other team describes.',
    'Reach the target score after a full round to win, or lead after the chosen number of rounds. If it is level, you play on.',
    'Online: use voice chat so everyone hears the guesses. On one phone: the describer holds it and presses Skip and Got it; one player of the other team sits beside them and presses BUZZ.',
  ],
  minPlayers: 4,
  maxPlayers: 16,
  bigRoomMax: 40,
  passAndPlay: true,
  hiddenInfo: true,
  order: 40,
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
  teamStyle: TEAMS.map((t) => ({ ...t })),
  renderHero,
  renderHelp: () => guide(),
  renderResults,
};

export default game;
