import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type WWAction, type WWPriv, type WWPub, type WWSettings, type WWState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a wolf head under a full moon. viewBox 0 0 100 100, bright fills, dark outlines. */
const icon = `
  <circle cx="68" cy="30" r="20" fill="#ffd23f" stroke="#1b1035" stroke-width="3"/>
  <circle cx="62" cy="24" r="4" fill="#f0b400"/><circle cx="74" cy="36" r="3" fill="#f0b400"/>
  <path d="M18 88 L22 40 L36 56 L50 52 L64 56 L76 38 L80 88 Q50 98 18 88z" fill="#a98bff" stroke="#1b1035" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M36 74 L50 86 L62 74 Q50 68 36 74z" fill="#ff4fa3" stroke="#1b1035" stroke-width="3" stroke-linejoin="round"/>
  <path d="M33 64 l8 3 M66 64 l-8 3" stroke="#1b1035" stroke-width="5" stroke-linecap="round"/>
  <path d="M33 64 l8 3 M66 64 l-8 3" stroke="#ffd23f" stroke-width="2" stroke-linecap="round"/>`;

const game: GameDef<WWState, WWAction, WWPub, WWPriv, WWSettings> = {
  id: 'werewolf',
  name: 'Werewolf',
  blurb: 'Wolves hide in the village. Find them by day, survive the night.',
  rules: [
    'Everyone secretly gets a role. Werewolves know each other; everyone else is the village. The app is the narrator.',
    'Night: every living player gets a night screen, picks someone and taps Done, so nobody can tell who has a power. Wolves agree on a victim, the Seer learns if one player is a wolf, the Healer protects one player (not the same one twice in a row). Villagers just name a hunch.',
    'Day: the narrator reveals who died. Talk, nominate suspects, then vote. A majority banishes a player; ties banish no one.',
    'Hunter (optional): when they die, they take one player down with them.',
    'Dead players stay quiet and watch.',
    'The village wins when every wolf is gone. The wolves win when they equal or outnumber everyone else.',
  ],
  minPlayers: 5,
  maxPlayers: 16,
  bigRoomMax: 50,
  passAndPlay: true,
  hiddenInfo: true,
  order: 1300,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) =>
      [
        s.wolves === 'auto' ? 'auto wolves' : s.wolves === 1 ? '1 wolf' : `${s.wolves} wolves`,
        [s.seer && 'seer', s.healer && 'healer', s.hunter && 'hunter'].filter(Boolean).join(' + ') || 'no powers',
        `${s.dayMin} min days`,
      ].join(' · '),
    form(get, set, disabled) {
      const upd = (p: Partial<WWSettings>) => set({ ...get(), ...p });
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>(
          'Werewolves',
          [{ value: 'auto', text: 'Auto', sub: '1 per 4 players' }, { value: '1', text: '1' }, { value: '2', text: '2', sub: '5+' }, { value: '3', text: '3', sub: '7+' }, { value: '4', text: '4', sub: '9+' }],
          () => String(get().wolves),
          (v) => upd({ wolves: v === 'auto' ? 'auto' : (Number(v) as 1 | 2 | 3 | 4) }),
          { disabled },
        ),
        toggle('Seer', () => get().seer, (v) => upd({ seer: v }), { disabled, hint: 'Learns one player’s side each night' }),
        toggle('Healer', () => get().healer, (v) => upd({ healer: v }), { disabled, hint: 'Protects one player each night' }),
        toggle('Hunter', () => get().hunter, (v) => upd({ hunter: v }), { disabled, hint: 'Takes someone down when they die' }),
        segmented<number>('Night timer', [45, 60, 90].map((v) => ({ value: v, text: `${v} s` })), () => get().nightSec, (v) => upd({ nightSec: v as WWSettings['nightSec'] }), { disabled }),
        segmented<number>('Discussion', [2, 3, 5].map((v) => ({ value: v, text: `${v} min` })), () => get().dayMin, (v) => upd({ dayMin: v as WWSettings['dayMin'] }), { disabled }),
        segmented<string>(
          'Banish with',
          [{ value: 'majority', text: 'Majority', sub: 'over half of the living' }, { value: 'plurality', text: 'Most votes' }],
          () => get().rule,
          (v) => upd({ rule: v as WWSettings['rule'] }),
          { disabled },
        ),
        toggle('Reveal roles of the dead', () => get().reveal, (v) => upd({ reveal: v }), { disabled }),
        toggle('Dead players see all roles', () => get().deadSee, (v) => upd({ deadSee: v }), { disabled, hint: 'Only if the dead can keep quiet!' }),
        toggle('Narrator voice', () => get().narrate, (v) => upd({ narrate: v }), { disabled, hint: 'Reads the story aloud on the host’s phone' }),
      );
    },
  },
  engine,
  createUI,
};

export default game;
