import '@fontsource/bowlby-one/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/700.css';
import '@fontsource/outfit/800.css';
import './theme.css';
import { h } from '../../ui/dom';
import { adultToggle, segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import { deckIcon, dress } from './art';
import { deckById, DECKS } from './decks';
import { DEFAULT_SETTINGS, engine, parseSettings, type OYAction, type OYPriv, type OYPub, type OYSettings, type OYState } from './engine';
import { guide } from './guide';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';
import { plural } from './words';

/** Home-card icon: a face with a sweatband and a phone on the forehead. viewBox 0 0 100 100. */
const icon = `
  <path d="M24 58c0-32 52-32 52 0v8c0 18-11 27-26 27S24 84 24 66z" fill="#c97f54" stroke="#1b1035" stroke-width="4"/>
  <path d="M23 55q27-7 54 0v11q-27-7-54 0z" fill="#fffaf0" stroke="#1b1035" stroke-width="4" stroke-linejoin="round"/><path d="M26 60.500q24-5 48 0" stroke="#ff7a45" stroke-width="3" fill="none"/>
  <path d="M37 73q3-4 6 0M57 73q3-4 6 0" stroke="#1b1035" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M41 81q9 8 18 0z" fill="#fffaf0" stroke="#1b1035" stroke-width="3" stroke-linejoin="round"/>
  <g transform="rotate(-5 50 32)"><rect x="9" y="10" width="82" height="42" rx="7" fill="#1b1035"/><rect x="14" y="15" width="72" height="32" rx="3" fill="#ffc62e"/><path d="M14 19h72M14 43h72" stroke="#fffaf0" stroke-width="4"/><path d="M30 31h40" stroke="#1b1035" stroke-width="9" stroke-linecap="round"/></g>`;

const deckName = (s: OYSettings): string => (s.deck === 'mix' ? 'all decks mixed' : (deckById(s.deck)?.name ?? 'all decks mixed'));

function deckPicker(get: () => OYSettings, set: (d: string) => void, disabled: boolean): HTMLElement {
  const tile = (id: string, name: string) => {
    const b = h('button', { class: 'oyh-deck', attrs: { type: 'button' }, on: { click: () => (set(id), mark()) } }, h('span', { class: 'oyh-band top' }), deckIcon(id), h('b', { text: name }));
    dress(b, deckById(id) ?? null);
    b.disabled = disabled;
    b.dataset.deck = id;
    return b;
  };
  const tiles = [tile('mix', 'All mixed'), ...DECKS.filter((d) => get().adult || !d.adult).map((d) => tile(d.id, d.name))];
  const mark = () => tiles.forEach((t) => {
    const on = t.dataset.deck === get().deck;
    t.classList.toggle('on', on);
    t.setAttribute('aria-pressed', String(on));
  });
  mark();
  return h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Deck' }), h('div', { class: 'oyh-decks', attrs: { role: 'group', 'aria-label': 'Deck' } }, ...tiles), h('p', { class: 'oyh-line left', text: 'If one deck runs out, the others follow. No card comes back in the same match.' }));
}

const game: GameDef<OYState, OYAction, OYPub, OYPriv, OYSettings> = {
  id: 'on-your-head',
  name: 'On Your Head',
  blurb: 'Everybody knows the word but you. Guess it from your friends\' wild clues before the whistle.',
  rules: [
    'One player guesses at a time. All the others see the word and give clues: describe it, act it out, make noises. Never say a word that is on the card.',
    'One phone: the guesser presses Start and holds the phone to their forehead, with the screen facing the others.',
    'Everyone on their own phone: the word shows on every phone except the guesser\'s.',
    'Got it: nod down, tap the right side or press the right arrow. That is 1 point and a new card.',
    'Pass: nod up, tap the left side or press the left arrow. No point, new card.',
    'When the time is up, the recap lists all cards. A wrong nod? The guesser taps the word to change it.',
    'To stop early, tap "End turn" at the top twice.',
    'Everybody gets the same number of turns. The most points win, and equal points share the place.',
    'Online: a guesser who does not press Start for 60 seconds loses the turn.',
  ],
  minPlayers: 2,
  maxPlayers: 16,
  passAndPlay: true,
  hiddenInfo: true,
  curtainNote: 'No secrets here: you guess, and everyone else must look at the screen and give you clues.',
  order: 60,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary: (s) => `${s.secs}\u00a0s · ${plural(s.turns, 'turn')} each · ${deckName(s)}${s.adult ? ' · 18+' : ''}`,
    form(get, set, disabled) {
      const deckHost = h('div');
      const renderDecks = () => deckHost.replaceChildren(deckPicker(get, (deck) => set({ ...get(), deck }), disabled));
      renderDecks();
      return h(
        'div',
        { class: 'settings-form' },
        segmented<number>('Time per turn', [60, 90].map((m) => ({ value: m, text: `${m} s` })), () => get().secs, (v) => set({ ...get(), secs: v as OYSettings['secs'] }), { disabled }),
        segmented<number>('Turns for each player', [1, 2, 3].map((m) => ({ value: m, text: String(m) })), () => get().turns, (v) => set({ ...get(), turns: v as OYSettings['turns'] }), { disabled }),
        deckHost,
        adultToggle(
          () => get().adult,
          (v) => {
            const cur = get();
            const stale = !v && !!deckById(cur.deck)?.adult;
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
  renderHero,
  renderHelp: () => guide(() => undefined),
  renderResults,
};

export default game;
