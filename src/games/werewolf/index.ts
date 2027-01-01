import '@fontsource/alegreya/500.css';
import '@fontsource/alegreya/700.css';
import '@fontsource/alegreya/800.css';
import '@fontsource/grenze-gotisch/600.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type WWAction, type WWPriv, type WWPub, type WWSettings, type WWState } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: a wolf between the roofs, under a full moon. viewBox 0 0 100 100. */
const icon = `
  <circle cx="50" cy="50" r="46" fill="#26304d" stroke="#1b1035" stroke-width="4"/>
  <circle cx="62" cy="35" r="21" fill="#f1e6c8" stroke="#1b1035" stroke-width="3"/><path d="M52 29q5-5 10-3M68 42q5 1 8-4" stroke="#cdbd94" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M8 69V58l17-17 17 17v8h16v-6l16-16 18 18v9Q80 95 50 96 18 95 8 69z" fill="#7a3f52" stroke="#1b1035" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M19 62h11v11H19zM69 62h11v11H69z" fill="#ffb84d" stroke="#1b1035" stroke-width="2.5"/>
  <path d="M32 95l2-22-3-19 13 10q6-2 12 0l13-10-3 19 2 22q-18 4-36 0z" fill="#0c0e18" stroke="#f1e6c8" stroke-width="2" stroke-linejoin="round"/>
  <path d="M39 74l8 4-7 2zM61 74l-8 4 7 2z" fill="#ff5468"/>`;

const game: GameDef<WWState, WWAction, WWPub, WWPriv, WWSettings> = {
  id: 'werewolf',
  name: 'Werewolf',
  blurb: 'Wolves hide in the village. Find them by day, survive the night.',
  rules: [
    'Hold your card to see who you are. Werewolves know each other. All the others are the village. The app tells the story.',
    'Night: every living player chooses a house, holds their card to read what came of it, and goes to sleep. All screens look the same, so nobody can tell who has a power.',
    'The werewolves hunt the player most of them chose. If they cannot agree, chance decides between the most chosen.',
    'The seer learns whether the chosen player is a werewolf. The healer keeps the chosen player safe, but not the same one twice in a row. Villagers and the hunter note whom they suspect; the story at the end tells who had the best nose.',
    'Choosing your own house means staying home. Only the healer is safe there.',
    'Day: you hear who was lost. Talk, accuse, then vote. More than half of the living must agree to banish somebody. A tie banishes nobody.',
    'The hunter, if there is one, shoots one more player when killed or banished.',
    'Players who are out keep quiet and watch.',
    'The village wins when every werewolf is gone. The werewolves win as soon as they are as many as all the others, because they can no longer be outvoted.',
  ],
  minPlayers: 5,
  maxPlayers: 16,
  bigRoomMax: 50,
  passAndPlay: true,
  hiddenInfo: true,
  curtainNote: 'Everybody else: close your eyes!',
  order: 140,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) =>
      [
        s.wolves === 'auto' ? 'Wolves by table size' : s.wolves === 1 ? '1 wolf' : `${s.wolves} wolves`,
        [s.seer && 'seer', s.healer && 'healer', s.hunter && 'hunter'].filter(Boolean).join(' + ') || 'no powers',
        s.dayMin === 'auto' ? '' : `${s.dayMin} min to talk`,
      ].filter(Boolean).join(', '),
    form(get, set, disabled) {
      const upd = (p: Partial<WWSettings>) => set({ ...get(), ...p });
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>(
          'Werewolves',
          [{ value: 'auto', text: 'Auto', sub: '1 in 4' }, { value: '1', text: '1' }, { value: '2', text: '2', sub: '5+' }, { value: '3', text: '3', sub: '7+' }, { value: '4', text: '4', sub: '9+' }],
          () => String(get().wolves),
          (v) => upd({ wolves: v === 'auto' ? 'auto' : (Number(v) as 1 | 2 | 3 | 4) }),
          { disabled },
        ),
        toggle('Seer', () => get().seer, (v) => upd({ seer: v }), { disabled, hint: 'Learns one player’s side each night' }),
        toggle('Healer', () => get().healer, (v) => upd({ healer: v }), { disabled, hint: 'Protects one player each night' }),
        toggle('Hunter', () => get().hunter, (v) => upd({ hunter: v }), { disabled, hint: 'Shoots one player when they die' }),
        segmented<number>('Night timer', [45, 60, 90].map((v) => ({ value: v, text: `${v} s` })), () => get().nightSec, (v) => upd({ nightSec: v as WWSettings['nightSec'] }), { disabled }),
        segmented<string>('Time to talk', [{ value: 'auto', text: 'Fits the table', sub: '2 to 6 min' }, ...['2', '3', '5'].map((v) => ({ value: v, text: `${v} min` }))], () => String(get().dayMin), (v) => upd({ dayMin: v === 'auto' ? 'auto' : (Number(v) as 2 | 3 | 5) }), { disabled }),
        segmented<string>(
          'Banish with',
          [{ value: 'majority', text: 'Majority', sub: 'over half of the living' }, { value: 'plurality', text: 'Most votes' }],
          () => get().rule,
          (v) => upd({ rule: v as WWSettings['rule'] }),
          { disabled },
        ),
        toggle('Reveal roles of the dead', () => get().reveal, (v) => upd({ reveal: v }), { disabled, hint: 'Off: nobody learns who was lost until the end' }),
        toggle('Dead players see all roles', () => get().deadSee, (v) => upd({ deadSee: v }), { disabled, hint: 'Only if they can keep quiet. A hunter sees them after the shot' }),
        toggle('Narrator voice', () => get().narrate, (v) => upd({ narrate: v }), { disabled, hint: 'Reads the story aloud on the host’s phone' }),
      );
    },
  },
  engine,
  createUI,
  renderHero,
  renderHelp: () => guide(() => undefined),
  renderResults,
};

export default game;
