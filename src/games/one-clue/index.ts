import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import { guide } from './guide';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type OCAction, type OCPriv, type OCPub, type OCSettings, type OCState } from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';
import '@fontsource/fraunces/600.css';
import '@fontsource/fraunces/800.css';
import '@fontsource/nunito-sans/500.css';
import '@fontsource/nunito-sans/700.css';
import '@fontsource/nunito-sans/900.css';
import './theme.css';
import { createUI } from './ui';

/** Home-card icon: a jar of fireflies. */
const icon = `
  <rect x="16" y="24" width="68" height="70" rx="18" fill="#17443f" stroke="#1b1035" stroke-width="4"/>
  <path d="M30 24h40v6c0 5 14 7 14 20v28c0 10-6 16-16 16H32c-10 0-16-6-16-16V50c0-13 14-15 14-20z" fill="#2a6b66" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <rect x="26" y="9" width="48" height="16" rx="5" fill="#e8a04a" stroke="#1b1035" stroke-width="4"/>
  <circle cx="50" cy="60" r="19" fill="#ffd447" opacity=".35"/><circle cx="50" cy="60" r="11" fill="#ffe98a" stroke="#1b1035" stroke-width="3.5"/>
  <path d="M43 49c-9-9-15-3-11 2 2 3 7 3 11-2zM57 49c9-9 15-3 11 2-2 3-7 3-11-2z" fill="#cfeaf2" stroke="#1b1035" stroke-width="3"/>
  <circle cx="31" cy="77" r="5" fill="#ffd447" stroke="#1b1035" stroke-width="3"/><circle cx="70" cy="78" r="4" fill="#ffd447" stroke="#1b1035" stroke-width="3"/>
  <path d="M25 52v14" stroke="#cfeaf2" stroke-width="4" stroke-linecap="round"/>`;

const game: GameDef<OCState, OCAction, OCPub, OCPriv, OCSettings> = {
  id: 'one-clue',
  name: 'One Clue',
  blurb: 'Teamwork! Write a one-word clue to help a friend guess, but twin clues put each other out.',
  rules: [
    'You all play together against a deck of cards. Each card hides a secret word. One player, the guesser, must not see it. The guesser changes every card.',
    'Everyone else sees the word and secretly writes a clue of ONE word. Every clue is a firefly in the jar.',
    'With 3 players, each clue giver writes TWO different clues.',
    'Two clues that are the same put each other out. So do close forms like "jump" and "jumping". A clue that contains the secret word or has more than one word goes out too.',
    'The clue givers then check the clues together and can put out any that are nearly the same, like a translation. More than half must press "Looks good" (on one shared phone, one press is enough).',
    'The guesser opens the jar, sees only the clues still glowing, and types one guess or passes.',
    'Right: you win the card and light a lantern. Wrong: that card and the next one are lost. Pass: only that card is lost.',
    'At the end your team gets a rating for the lanterns you lit.',
  ],
  minPlayers: 3,
  maxPlayers: 16,
  passAndPlay: true,
  hiddenInfo: true,
  order: 70,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.cards} cards · ${s.difficulty} words${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Cards in the deck', [9, 13, 17].map((c) => ({ value: c, text: String(c), sub: c === 9 ? 'quick' : c === 13 ? 'classic' : 'long' })), () => get().cards, (v) => set({ ...get(), cards: v as OCSettings['cards'] }), { disabled }),
        segmented<string>(
          'Word difficulty',
          [
            { value: 'easy', text: 'Easy' },
            { value: 'mixed', text: 'Mixed' },
            { value: 'hard', text: 'Hard' },
          ],
          () => get().difficulty,
          (v) => set({ ...get(), difficulty: v as OCSettings['difficulty'] }),
          { disabled },
        ),
        adultToggle(() => get().adult, (v) => set({ ...get(), adult: v }), disabled),
      );
    },
  },
  engine,
  createUI,
  curtainNote: 'Everyone else: look away, no peeking!',
  renderHero,
  renderHelp: () => guide(() => {}),
  renderResults,
};

export default game;
