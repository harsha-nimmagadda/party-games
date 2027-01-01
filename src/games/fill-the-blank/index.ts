import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type FBAction, type FBPriv, type FBPub, type FBSettings, type FBState } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import '@fontsource/alfa-slab-one/400.css';
import '@fontsource/zilla-slab/500.css';
import '@fontsource/zilla-slab/600-italic.css';
import '@fontsource/zilla-slab/700.css';
import './theme.css';
import { createUI } from './ui';

/** Home-card icon: a front page with a yellow cutting pasted into the headline, and scissors. */
const icon = `
  <rect x="6" y="6" width="88" height="88" rx="14" fill="#5a8f7b" stroke="#1b1035" stroke-width="4"/>
  <path d="M8 32h84M8 62h84M34 8v84M66 8v84" stroke="#79a896" stroke-width="2"/>
  <g transform="rotate(-5 46 50)"><path d="M20 15h54v70H20z" fill="#f3eede" stroke="#1b1035" stroke-width="3.5"/>
  <path d="M27 24h40" stroke="#191713" stroke-width="7"/><path d="M27 31h40" stroke="#191713" stroke-width="1.5"/>
  <path d="M27 39h40" stroke="#191713" stroke-width="5"/>
  <path d="M27 67h17M27 73h17M27 79h17M50 67h17M50 73h17M50 79h17" stroke="#bdb6a2" stroke-width="3.5"/></g>
  <path d="M15 47l8-2 9 2 11-3 12 2 10-2 9 3-2 13-9 2-11-2-10 3-11-2-9 2-8-2z" fill="#ffd447" stroke="#1b1035" stroke-width="3" stroke-linejoin="round"/>
  <path d="M25 54h37" stroke="#191713" stroke-width="5"/>
  <g transform="rotate(-38 76 74)"><path d="M70 68l-27 12M70 80L43 68" stroke="#1b1035" stroke-width="7.500" stroke-linecap="round"/><path d="M70 68l-27 12M70 80L43 68" stroke="#eceef0" stroke-width="3.500" stroke-linecap="round"/>
  <circle cx="77" cy="65" r="6" fill="none" stroke="#1b1035" stroke-width="7"/><circle cx="77" cy="83" r="6" fill="none" stroke="#1b1035" stroke-width="7"/><circle cx="77" cy="65" r="6" fill="none" stroke="#d5452f" stroke-width="3.500"/><circle cx="77" cy="83" r="6" fill="none" stroke="#d5452f" stroke-width="3.500"/></g>`;

const game: GameDef<FBState, FBAction, FBPub, FBPriv, FBSettings> = {
  id: 'fill-the-blank',
  name: 'Fill the Blank',
  blurb: 'Tomorrow\u2019s headline has a hole in it. Paste in the funniest words you have.',
  rules: [
    'Each round one player is the judge. Everybody sees a headline with one or two blanks.',
    'The others fill the blanks with cuttings from their hand of seven. With two blanks, the first cutting goes into blank 1. You see the whole headline before you send it. If time runs out, a finished headline is sent for you.',
    'Written cuttings: the words are your own, up to 60 characters. Each player gets them once for the whole match, not per round. The host sets how many.',
    'The judge turns the front pages one by one and everybody sees the same page. Nobody knows who made which. Then the judge prints the funniest one, and its author gets 1 point.',
    'The next player becomes the judge, and everybody is back to seven cuttings. Once per match you can swap all seven.',
    'Only one headline came in? It wins at once.',
    'If the judge leaves or takes too long, the other players vote instead, but not for their own page. A tie gives a point to each. If there are only two headlines and nobody neutral to vote, both get the point.',
    'Miss two rounds in a row and the others stop waiting for you. Play again at any time to be back in.',
    'The first to reach the target wins. Players who get there together share the win. With fewer than 3 players the match ends.',
  ],
  minPlayers: 3,
  maxPlayers: 16,
  bigRoomMax: 24,
  passAndPlay: false,
  hiddenInfo: true,
  order: 110,
  icon,
  renderHero,
  renderHelp: () => guide(() => {}),
  renderResults,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `First to ${s.target} · ${s.timer}\u00a0s · ${s.blanks === 0 ? 'no written cuttings' : `${s.blanks} written cutting${s.blanks === 1 ? '' : 's'} per match`}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Points to win', ([[3, 'big groups'], [5, 'normal'], [7, 'long'], [10, 'very long']] as const).map(([value, sub]) => ({ value, text: String(value), sub })), () => get().target, (v) => set({ ...get(), target: v as FBSettings['target'] }), { disabled }),
        segmented<number>('Time to choose', [45, 60, 90].map((v) => ({ value: v, text: `${v} s` })), () => get().timer, (v) => set({ ...get(), timer: v as FBSettings['timer'] }), { disabled }),
        segmented<number>(
          'Written cuttings (your own words)',
          [0, 1, 2].map((v) => ({ value: v, text: v === 0 ? 'None' : String(v), sub: v === 0 ? undefined : 'per match' })),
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
