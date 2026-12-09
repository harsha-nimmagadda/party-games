import { h } from '../../ui/dom';
import { adultToggle, segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type AAction, type APriv, type APub, type ASettings, type AState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a comedy mask with a waving star. viewBox 0 0 100 100, bright fills, dark outlines. */
const icon = `
  <path d="M18 24 q32 -10 64 0 q2 36 -12 50 q-20 12 -40 0 q-14 -14 -12 -50z" fill="#ffd23f" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M30 40 q8 -8 16 0 M54 40 q8 -8 16 0" stroke="#1b1035" stroke-width="5" stroke-linecap="round" fill="none"/>
  <path d="M30 58 q20 22 40 0z" fill="#ff4fa3" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M82 8 l4 9 10 1 -8 7 3 10 -9 -6 -9 6 3 -10 -8 -7 10 -1z" fill="#2de2e6" stroke="#1b1035" stroke-width="3" stroke-linejoin="round"/>`;

const game: GameDef<AState, AAction, APub, APriv, ASettings> = {
  id: 'act-it-out',
  name: 'Act It Out',
  blurb: 'Charades on your phones: act it out, no talking, everyone shouts guesses.',
  rules: [
    'One player at a time is the actor. Only the actor sees the secret prompt on their phone. Everyone sees the category, word count and the timer.',
    'Act it out with no words, sounds or pointing at things. Everyone else shouts guesses out loud.',
    'Free-for-all: when someone gets it, the actor taps who guessed it. The guesser and the actor each score 1.',
    'Teams: the actor\'s team guesses against the clock. Tap Got it for +1 and a fresh card, or Skip. Get as many as you can!',
    'Skips are limited by the skip rule. Out of time? The prompt is revealed and the turn moves on.',
    'The match ends after the chosen number of turns, or when someone hits the target score.',
  ],
  minPlayers: 3,
  maxPlayers: 16,
  passAndPlay: true,
  hiddenInfo: true,
  order: 50,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) =>
      `${s.mode === 'teams' ? `${s.teams} teams` : 'Free-for-all'} · ${s.seconds}s · ${s.target > 0 ? `to ${s.target}` : `${s.turns} turn${s.turns > 1 ? 's' : ''} each`}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      const upd = (p: Partial<ASettings>) => set({ ...get(), ...p });
      return h(
        'div',
        { class: 'settings-form' },
        segmented<string>('Mode', [{ value: 'ffa', text: 'Free-for-all', sub: 'anyone guesses' }, { value: 'teams', text: 'Teams', sub: '4+ players' }], () => get().mode, (v) => upd({ mode: v as ASettings['mode'] }), { disabled }),
        segmented<number>('Teams', [2, 3, 4].map((t) => ({ value: t, text: String(t) })), () => get().teams, (v) => upd({ teams: v as ASettings['teams'] }), { disabled }),
        segmented<number>('Time per turn', [60, 90, 120].map((t) => ({ value: t, text: `${t}s` })), () => get().seconds, (v) => upd({ seconds: v as ASettings['seconds'] }), { disabled }),
        segmented<number>('Skips per turn', [{ value: 0, text: 'None' }, { value: 1, text: '1' }, { value: 3, text: '3' }, { value: 99, text: 'Free' }], () => get().skips, (v) => upd({ skips: v as ASettings['skips'] }), { disabled }),
        segmented<number>('Turns each', [{ value: 1, text: '1' }, { value: 2, text: '2' }, { value: 3, text: '3', sub: 'teams: x2' }], () => get().turns, (v) => upd({ turns: v as ASettings['turns'] }), { disabled }),
        segmented<number>('Target score', [{ value: 0, text: 'Off' }, ...[5, 10, 20].map((t) => ({ value: t, text: String(t) }))], () => get().target, (v) => upd({ target: v as ASettings['target'] }), { disabled }),
        segmented<string>('Difficulty', [{ value: 'easy', text: 'Easy' }, { value: 'mixed', text: 'Mixed' }, { value: 'any', text: 'Tricky' }], () => get().level, (v) => upd({ level: v as ASettings['level'] }), { disabled }),
        toggle('Show category + word count', () => get().hint, (v) => upd({ hint: v }), { disabled }),
        adultToggle(() => get().adult, (v) => upd({ adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
};

export default game;
