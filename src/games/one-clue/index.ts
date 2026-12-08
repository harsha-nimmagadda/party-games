import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type OCAction, type OCPriv, type OCPub, type OCSettings, type OCState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a speech bubble holding a single big word-card with a crossed-out duplicate. */
const icon = `
  <rect x="12" y="14" width="64" height="44" rx="10" fill="#ffd23f" stroke="#1b1035" stroke-width="4"/>
  <path d="M30 58 l-6 16 l22 -16z" fill="#ffd23f" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/>
  <path d="M30 58 l-4 -2 h22z" fill="#ffd23f"/>
  <path d="M26 36 h36" stroke="#1b1035" stroke-width="6" stroke-linecap="round"/>
  <circle cx="74" cy="66" r="18" fill="#2de2e6" stroke="#1b1035" stroke-width="4"/>
  <path d="M65 66 h18 M74 57 v18" stroke="#1b1035" stroke-width="5" stroke-linecap="round" transform="rotate(45 74 66)"/>`;

const game: GameDef<OCState, OCAction, OCPub, OCPriv, OCSettings> = {
  id: 'one-clue',
  name: 'One Clue',
  blurb: 'Teamwork! One word each to help a friend guess, but twin clues cancel out.',
  rules: [
    'You all play together against a deck of cards. Each card hides a secret word, and one player (the guesser, rotating) must not see it.',
    'Everyone else sees the word and secretly writes ONE single-word clue. Do not be too obvious: identical clues cancel each other.',
    'Clues that match, are close variants (plurals, "jump" and "jumping"), contain the secret word, or are more than one word are cancelled automatically.',
    'The clue givers then review the clues together. Tap any clue that is a look-alike (same word family, a translation) to cancel it, then press "Looks good".',
    'The guesser sees only the surviving clues and types a guess, or passes.',
    'Right: you win the card. Wrong: that card and the next one are lost. Pass: only this card is lost.',
    'At the end your score out of the deck earns a rating. Can you reach a perfect mind meld?',
  ],
  minPlayers: 3,
  maxPlayers: 12,
  passAndPlay: false,
  hiddenInfo: true,
  order: 140,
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
};

export default game;
