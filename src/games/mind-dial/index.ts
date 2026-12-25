import { h } from '../../ui/dom';
import { adultToggle, segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, TEAMS, type MDAction, type MDPriv, type MDPub, type MDSettings, type MDState } from './engine';
import { guideCard } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';
import '@fontsource/righteous/latin-400.css';
import '@fontsource/righteous/latin-ext-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-ext-500.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-ext-700.css';
import './theme.css';

/** Home-card icon: the radio tuner with its needle on the station. */
const icon = `
  <rect x="7" y="17" width="86" height="68" rx="11" fill="#8a4d2b" stroke="#1b1035" stroke-width="4"/>
  <rect x="15" y="25" width="70" height="34" rx="5" fill="#ffc24d" stroke="#1b1035" stroke-width="3.5"/>
  <path d="M23 29v9M31 29v6M39 29v6M47 29v9M55 29v6M63 29v6M71 29v9M79 29v6" stroke="#1b1035" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M17 45h66v12H17z" fill="#1b1035"/><path d="M46 45h28v12H46z" fill="#ff8a3d"/><path d="M53 45h14v12H53z" fill="#fff6df"/>
  <path d="M60 22v39" stroke="#1b1035" stroke-width="7" stroke-linecap="round"/><path d="M60 23v37" stroke="#e8352b" stroke-width="3.6" stroke-linecap="round"/>
  <circle cx="24" cy="72" r="7" fill="#ecd5a0" stroke="#1b1035" stroke-width="3"/><circle cx="76" cy="72" r="7" fill="#ecd5a0" stroke="#1b1035" stroke-width="3"/>
  <rect x="37" y="66" width="26" height="11" rx="5.5" fill="#fff6df" stroke="#1b1035" stroke-width="3"/>`;

const game: GameDef<MDState, MDAction, MDPub, MDPriv, MDSettings> = {
  id: 'mind-dial',
  name: 'Mind Dial',
  blurb: 'Give a clue, and see whether your friends can find the secret spot between two opposites.',
  rules: [
    'Each turn one player is the Reader. The radio shows two opposites, like Cold and Hot, and only the Reader sees where the hidden station sits between them.',
    'The Reader sends a short clue that belongs at that spot: "soup" could be a clue for quite warm. No numbers, spelled out or not.',
    'Everyone else drags their own needle to where they think the station is and locks it in. If the time runs out, the needle counts where it stands. A needle you never moved is no guess.',
    'Then the shutter opens: 4 points on the station, 3 or 2 close by, 0 further away. The Reader earns the average of the guesses.',
    'Teams: only the Reader\'s team tunes in, and the average of their needles counts. The other team bets whether the station is more left or more right, for 1 point.',
    'Pass and play: you all play together. The Reader looks alone, then the table moves one needle. At the end your team gets a rating.',
  ],
  minPlayers: 2,
  maxPlayers: 16,
  bigRoomMax: 100,
  passAndPlay: true,
  hiddenInfo: true,
  order: 20,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.mode === 'teams' ? 'Teams' : 'Free for all'} · ${s.turns} turn${s.turns > 1 ? 's' : ''} each · ${s.guessSec}s guess${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>('Mode', [{ value: 'ffa', text: 'Free for all', sub: 'one phone: together' }, { value: 'teams', text: 'Teams', sub: '4 or more, online' }], () => get().mode, (v) => set({ ...get(), mode: v as MDSettings['mode'] }), { disabled }),
        segmented<number>('Turns as Reader', [1, 2].map((t) => ({ value: t, text: String(t) })), () => get().turns, (v) => set({ ...get(), turns: v as MDSettings['turns'] }), { disabled }),
        segmented<number>('Guess time', [45, 60].map((t) => ({ value: t, text: `${t}s` })), () => get().guessSec, (v) => set({ ...get(), guessSec: v as MDSettings['guessSec'] }), { disabled }),
        toggle('Team bets', () => get().bets, (v) => set({ ...get(), bets: v }), { disabled, hint: 'Teams: the other team bets left or right for a bonus point' }),
        adultToggle(() => get().adult, (v) => set({ ...get(), adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
  renderHero,
  renderHelp() {
    const host = h('div');
    host.append(guideCard(() => host.remove()));
    return host;
  },
  renderResults,
  teamStyle: TEAMS,
  curtainNote: 'You are the Reader. Everyone else: eyes off the radio!',
};

export default game;
