/**
 * On Your Head decks: a flat loud colour, a towel stripe pattern (theme.css, `.oyh-pat-*`) and an icon (art.ts) each.
 * A card is known by its code: deck index * 1000 + card index. Adult decks are only offered with the `adult` setting on.
 */
import * as C from './cards';

export interface Deck {
  id: string;
  name: string;
  /** Flat background, and the ink that reads best on it. */
  color: string;
  ink: string;
  adult: boolean;
  cards: readonly string[];
}

const NAVY = '#14205a';
const TOWEL = '#fffaf0';

export const DECKS: readonly Deck[] = [
  { id: 'animals', name: 'Animals', color: '#ff7a45', ink: NAVY, adult: false, cards: C.ANIMALS },
  { id: 'food', name: 'Food and drink', color: '#ffc62e', ink: NAVY, adult: false, cards: C.FOOD },
  { id: 'jobs', name: 'Jobs', color: '#1d56c4', ink: TOWEL, adult: false, cards: C.JOBS },
  { id: 'sports', name: 'Sports and games', color: '#0b646b', ink: TOWEL, adult: false, cards: C.SPORTS },
  { id: 'movies', name: 'At the movies', color: '#ff97bb', ink: NAVY, adult: false, cards: C.MOVIES },
  { id: 'powers', name: 'Superpowers', color: '#cbe63c', ink: NAVY, adult: false, cards: C.POWERS },
  { id: 'party', name: 'At a party', color: '#3ed3c6', ink: NAVY, adult: false, cards: C.PARTY },
  { id: 'acts', name: 'Act it like', color: '#98350f', ink: TOWEL, adult: false, cards: C.ACTS },
  { id: 'landmarks', name: 'Places', color: '#86cbf5', ink: NAVY, adult: false, cards: C.LANDMARKS },
  { id: 'home', name: 'Around the house', color: '#6a4424', ink: TOWEL, adult: false, cards: C.HOME },
  { id: 'chars', name: 'Characters', color: '#7c1f58', ink: TOWEL, adult: false, cards: C.CHARACTERS },
  { id: 'rides', name: 'Things that go', color: '#3b4a63', ink: TOWEL, adult: false, cards: C.RIDES },
  { id: 'grownup', name: 'Grown-up words', color: '#5c0f2e', ink: TOWEL, adult: true, cards: C.GROWN_UP },
  { id: 'nightout', name: 'Night out', color: '#1e1e2e', ink: TOWEL, adult: true, cards: C.NIGHT_OUT },
];

export const DECK_IDS: readonly string[] = DECKS.map((d) => d.id);
export const deckById = (id: string): Deck | undefined => DECKS.find((d) => d.id === id);
export const deckIndex = (id: string): number => DECKS.findIndex((d) => d.id === id);

export const isCard = (c: unknown): c is number => Number.isInteger(c) && (c as number) >= 0 && DECKS[Math.floor((c as number) / 1000)]?.cards[(c as number) % 1000] !== undefined;
export const cardText = (c: number): string => DECKS[Math.floor(c / 1000)]?.cards[c % 1000] ?? '?';
export const cardDeck = (c: number): Deck => DECKS[Math.floor(c / 1000)] ?? DECKS[0]!;

/** The decks of a match: 'mix' = every family deck (plus the adult ones when `adult`), or one deck. */
export function poolDecks(deck: string, adult: boolean): number[] {
  const one = deckIndex(deck);
  if (one >= 0 && (adult || !DECKS[one]!.adult)) return [one];
  return DECKS.map((d, i) => (d.adult && !adult ? -1 : i)).filter((i) => i >= 0);
}

/** One deck can run out with many players: these follow it, so that no card comes back during a match. */
export function spareDecks(deck: string, adult: boolean): number[] {
  const own = poolDecks(deck, adult);
  return DECKS.map((d, i) => (d.adult || own.includes(i) ? -1 : i)).filter((i) => i >= 0);
}
