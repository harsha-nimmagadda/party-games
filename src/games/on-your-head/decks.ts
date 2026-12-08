/**
 * On Your Head decks. Family decks reuse the shared word bank where it fits (animals, food, jobs, sports, home,
 * transport) and add original card lists. Adult decks are only offered with the `adult` setting on.
 * A deck's cards must be easy to describe or act out for a whole room in a few seconds.
 */
import { wordPool, ADULT_WORDS, type CategoryId } from '../../content/words';

export interface Deck {
  id: string;
  name: string;
  emoji: string;
  /** Accent colour of the card. */
  color: string;
  adult: boolean;
  cards: string[];
}

const split = (s: string): string[] => s.split(',').map((x) => x.trim()).filter(Boolean);
const fromBank = (cat: CategoryId): string[] => wordPool({ categories: [cat], difficulty: ['easy', 'medium'] }).map((e) => e.w);

const SUPERPOWERS = split(
  'flying, invisibility, super strength, reading minds, time travel, teleporting, shape shifting, talking to animals, super speed, x-ray vision, freezing things with a touch, controlling the weather, breathing underwater, growing giant, shrinking tiny, walking through walls, super hearing, healing others, controlling fire, bouncing off anything, laser eyes, stretching like rubber, climbing walls, stopping time, never getting tired, controlling plants, turning things to gold, glowing in the dark, summoning storms, floating objects with your mind, super jumping, making copies of yourself, always finding lost things, never needing sleep, instant language learning, perfect memory, predicting the future, controlling gravity, magnetic powers, making anything delicious',
);

const PARTY = split(
  'balloons, birthday candles, party hat, confetti, piñata, goodie bag, karaoke, dance floor, disco ball, pizza boxes, a surprise guest, musical chairs, pass the parcel, a playlist, loud music, a photo booth, limbo, a conga line, a cake with sparklers, a slice of cake, dancing on a table, someone telling a long story, a group selfie, fancy dress, a costume contest, the snack table, the last slice, a tipsy uncle dance, an awkward toast, a party popper, streamers, a bouncy castle, hide and seek, a barbecue, a game of charades, truth or dare, a speech nobody asked for, a playlist argument, dancing in the kitchen, a surprise party, singing happy birthday',
);

const IMPRESSIONS = split(
  'a chicken crossing the road, a sneezing elephant, a robot dancing, a baby learning to walk, a grumpy cat, a diver finding a shark, a cowboy on a wild horse, someone stuck in a tiny elevator, a toddler eating spaghetti, a rock star smashing a guitar, a chef who burned dinner, a waiter carrying too many plates, a penguin on ice, a monkey at a banana party, a magician whose trick failed, a sleepy sloth, a surfer catching a wave, a mime in a box, a pirate on a wobbly ship, a ghost scaring someone, a superhero landing, a fish out of water, a runner at the finish line, a dog shaking off water, a cat in a bathtub, a snowman melting, a person walking a giant dog, a phone with a cracked screen, someone who is very late, an astronaut floating, a bored lifeguard, a dinosaur in a tiny car, a sailor in a storm, an old person using a smartphone, a kid with a loose tooth, a champion holding a trophy, a very tired parent, a person with a hiccup, a cheerleader, a knight with a stuck visor',
);

const LANDMARKS = split(
  'Eiffel Tower, Statue of Liberty, Great Wall of China, Taj Mahal, Pyramids of Giza, Big Ben, Colosseum, Sydney Opera House, Leaning Tower of Pisa, Golden Gate Bridge, Mount Everest, Niagara Falls, Stonehenge, Machu Picchu, Christ the Redeemer, Grand Canyon, Mount Rushmore, Burj Khalifa, Tower Bridge, Empire State Building, Space Needle, Angkor Wat, Petra, Acropolis, Brandenburg Gate, Buckingham Palace, Times Square, Hollywood sign, Great Barrier Reef, Victoria Falls, Mount Fuji, Sagrada Familia, Louvre pyramid, Kremlin, Neuschwanstein Castle, Sahara Desert, Easter Island heads, Amazon rainforest, Dead Sea, Panama Canal, Gateway Arch, CN Tower, Table Mountain, Santorini',
);

const CHARACTERS = split(
  'pirate, astronaut, ninja, wizard, cowboy, robot, mermaid, vampire, zombie, superhero, detective, knight, dragon, fairy, giant, ghost, mad scientist, scarecrow, snowman, gingerbread man, caveman, space alien, viking, spy, clown, genie, werewolf, princess, king, queen, dinosaur, mummy, elf, troll, circus strongman, tooth fairy, bandit, lumberjack, explorer, time traveler, bounty hunter, sea captain, jester, samurai, gladiator, witch, goblin, yeti, secret agent, pilot',
);

const MOVIES = split(
  'a scary clown movie, a cartoon about talking cars, a pirate adventure, a space battle, a spooky haunted house film, a high school musical, a heist on a train, a dinosaur theme park, a shark in the bay, a robot who learns to love, a wizard school story, a toy that comes alive, a giant monster in the city, a cooking contest comedy, a road trip gone wrong, a talking dog story, a time travel mix-up, a bank robbery gone silly, a mountain rescue, a sports team of underdogs, a fairy tale remake, a detective in the rain, a lost fish finding home, a snowy holiday romance, a car chase through town, a zombie outbreak, an escape from an island, a wedding disaster, a superhero origin story, a school talent show, a jungle expedition, a haunted doll, a samurai showdown, a space crew with a traitor, a farm full of animals, a circus on the run, a treasure map quest, a mermaid under the sea, a kid home alone, a magical toy shop',
);

const NIGHTOUT = split(
  'karaoke disaster, bad pickup line, sloppy slow dance, drunk uncle, buying a round, the friend who cries at parties, regrettable tattoo, dance floor spin, losing your jacket, ordering fries at 2am, fake ID, never-ending bar tab, dancing on the bar, group shots, chatting up the bartender, the last train home, bachelorette sash, stag party, a very long queue for the bathroom, flirty text, tripping in heels, snoring on the sofa, forgot-your-name moment, bad dance moves, designated driver duty, hangover breakfast, singing in the shower, secret crush, awkward first date, wedding dance floor, ghosting someone, walk of shame, losing a drinking game, accidental group chat leak, karaoke duet, wine tasting snob, kissing under mistletoe, sharing a taxi, too many cocktails, midnight snack, party foul',
);

const dedupe = (a: string[]): string[] => [...new Set(a)];

export const DECKS: readonly Deck[] = [
  { id: 'animals', name: 'Animals', emoji: '🐾', color: '#4fd18b', adult: false, cards: dedupe(fromBank('animals')) },
  { id: 'food', name: 'Food & drink', emoji: '🍕', color: '#ff8a3d', adult: false, cards: dedupe(fromBank('food')) },
  { id: 'jobs', name: 'Jobs', emoji: '🧑‍🍳', color: '#4aa8ff', adult: false, cards: dedupe(fromBank('jobs')) },
  { id: 'sports', name: 'Sports & games', emoji: '⚽', color: '#ffd23f', adult: false, cards: dedupe(fromBank('sports')) },
  { id: 'movies', name: 'Movie plots', emoji: '🎬', color: '#ff4fa3', adult: false, cards: dedupe(MOVIES) },
  { id: 'powers', name: 'Superpowers', emoji: '⚡', color: '#a98bff', adult: false, cards: dedupe(SUPERPOWERS) },
  { id: 'party', name: 'At a party', emoji: '🎉', color: '#2de2e6', adult: false, cards: dedupe(PARTY) },
  { id: 'acts', name: 'Act it like', emoji: '🎭', color: '#ff6b6b', adult: false, cards: dedupe(IMPRESSIONS) },
  { id: 'landmarks', name: 'Landmarks', emoji: '🗼', color: '#7ad7f0', adult: false, cards: dedupe(LANDMARKS) },
  { id: 'home', name: 'Around the house', emoji: '🛋️', color: '#c7a26b', adult: false, cards: dedupe(fromBank('home')) },
  { id: 'chars', name: 'Characters', emoji: '🏴‍☠️', color: '#8b7bff', adult: false, cards: dedupe(CHARACTERS) },
  { id: 'rides', name: 'Things that go', emoji: '🚀', color: '#5ee0b0', adult: false, cards: dedupe(fromBank('transport')) },
  { id: 'grownup', name: 'Grown-up words', emoji: '🍸', color: '#ff3b8d', adult: true, cards: dedupe(ADULT_WORDS.filter((e) => e.d !== 'hard').map((e) => e.w)) },
  { id: 'nightout', name: 'Night out', emoji: '🪩', color: '#c34bff', adult: true, cards: dedupe(NIGHTOUT) },
];

export const DECK_IDS: readonly string[] = DECKS.map((d) => d.id);
export const deckById = (id: string): Deck | undefined => DECKS.find((d) => d.id === id);
export const deckIndex = (id: string): number => DECKS.findIndex((d) => d.id === id);

/** Card pool for a setting: 'mix' = every family deck (plus the adult ones when `adult`), or one deck. */
export function poolDecks(deck: string, adult: boolean): number[] {
  const one = deckIndex(deck);
  if (one >= 0 && (adult || !DECKS[one]!.adult)) return [one];
  return DECKS.map((d, i) => (d.adult && !adult ? -1 : i)).filter((i) => i >= 0);
}
