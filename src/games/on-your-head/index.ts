import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DECKS } from './decks';
import { DEFAULT_SETTINGS, engine, parseSettings, type OYAction, type OYPriv, type OYPub, type OYSettings, type OYState } from './engine';
import { createUI } from './ui';

/** Home-card icon: a happy face with a card on its forehead. viewBox 0 0 100 100. */
const icon = `
  <circle cx="50" cy="64" r="28" fill="#ffcf5c" stroke="#1b1035" stroke-width="4"/>
  <rect x="24" y="12" width="52" height="34" rx="7" fill="#ffffff" stroke="#1b1035" stroke-width="4" transform="rotate(-6 50 29)"/>
  <path d="M38 24 h22 M38 33 h14" stroke="#ff4fa3" stroke-width="5" stroke-linecap="round" transform="rotate(-6 50 29)"/>
  <circle cx="40" cy="62" r="4" fill="#1b1035"/><circle cx="60" cy="62" r="4" fill="#1b1035"/>
  <path d="M38 74 q12 12 24 0" stroke="#1b1035" stroke-width="4" fill="none" stroke-linecap="round"/>`;

const game: GameDef<OYState, OYAction, OYPub, OYPriv, OYSettings> = {
  id: 'on-your-head',
  name: 'On Your Head',
  blurb: 'Hold the phone to your forehead and guess the card from your friends\' wild clues.',
  rules: [
    'One player at a time is the guesser. Tap Start, then hold the phone against your forehead with the screen facing your friends.',
    'Everyone else sees the card and shouts clues: describe it, act it out, make noises. Never say the words on the card.',
    'Nod the phone DOWN when you guess it (+1 point, next card) or UP to pass. You can also tap the right half (got it) or left half (pass).',
    'You have 60 or 90 seconds. Then a recap shows every card you got or passed, and the phone moves to the next guesser.',
    'Online, everyone sees the card on their own phone. Pass & play: hand the one phone round, the guesser holds it and the rest give clues.',
    'Each player guesses a few times. Most correct cards wins!',
  ],
  minPlayers: 2,
  maxPlayers: 16,
  passAndPlay: true,
  hiddenInfo: true,
  curtainNote: 'Hold it to your forehead. Everyone else: look and give clues!',
  order: 60,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.secs}s · ${s.turns} turn${s.turns === 1 ? '' : 's'} each · ${s.deck === 'mix' ? 'mixed decks' : (DECKS.find((d) => d.id === s.deck)?.name ?? 'mixed decks')}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      const deckHost = h('div');
      const renderDecks = () => {
        const adult = get().adult;
        const opts = [{ value: 'mix', text: '🎲 Mixed' }, ...DECKS.filter((d) => adult || !d.adult).map((d) => ({ value: d.id, text: `${d.emoji} ${d.name}` }))];
        deckHost.replaceChildren(segmented<string>('Deck', opts, () => get().deck, (v) => set({ ...get(), deck: v }), { disabled }));
      };
      renderDecks();
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Time per turn', [60, 90].map((m) => ({ value: m, text: `${m} s` })), () => get().secs, (v) => set({ ...get(), secs: v as OYSettings['secs'] }), { disabled }),
        segmented<number>('Turns each', [1, 2, 3].map((m) => ({ value: m, text: String(m) })), () => get().turns, (v) => set({ ...get(), turns: v as OYSettings['turns'] }), { disabled }),
        deckHost,
        adultToggle(
          () => get().adult,
          (v) => {
            const cur = get();
            const stale = !v && !!DECKS.find((d) => d.id === cur.deck)?.adult;
            set({ ...cur, adult: v, deck: stale ? 'mix' : cur.deck });
            renderDecks();
          },
          disabled,
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
