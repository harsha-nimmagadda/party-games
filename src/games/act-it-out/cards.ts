/**
 * ACT IT OUT prompt cards. The shared word bank (src/content/words.ts) supplies animals, jobs, sports, objects...;
 * this file adds acting-specific lists (actions, sayings, scenarios) and an 18+ list. All text is original/generic.
 * Each list is [easy, medium, hard] comma-separated strings, like the shared bank.
 */
import { CATEGORIES, WORDS } from '../../content/words';

type Triple = [string, string, string];

const ACTIONS: Triple = [
  'brushing teeth, riding a bike, baking a cake, taking a selfie, walking a dog, catching a cold, fishing, mowing the lawn, playing guitar, painting a wall, swimming, climbing a ladder, washing a car, juggling, having hiccups, shivering, eating spaghetti, blowing out candles, pushing a shopping cart, rocking a baby, shaking hands, vacuuming, ironing a shirt, rowing a boat, skipping rope, milking a cow, flipping pancakes, watering plants, bouncing a ball, wrapping a present',
  'putting up a tent, parallel parking, building flat-pack furniture, untangling headphones, running for a bus, walking on hot sand, carrying too many groceries, tiptoeing past a sleeping dog, getting a splinter, searching for signal, popping bubble wrap, carving a pumpkin, stuck in a revolving door, chasing a runaway hat, slipping on ice, being tickled, jumping out of a plane, defusing a bomb, directing traffic, conducting an orchestra, crossing a rope bridge, reeling in a huge fish, wearing shoes two sizes too small, texting while walking',
  'waiting for a slow elevator, pretending to get the joke, regretting a haircut, trying not to laugh in class, forgetting where you parked, looking for glasses that are on your head, faking a smile for a photo, realising you forgot your wallet, sharing a tiny umbrella, hiding from a wasp, pretending to be asleep, losing at the last second',
];

const PHRASES: Triple = [
  'good morning, happy birthday, thank you, goodnight, let us party, I am hungry, look out, high five, thumbs up, time out, cheers, no way, well done, sweet dreams, come here',
  'break a leg, piece of cake, raining cats and dogs, under the weather, spill the beans, cold shoulder, bite the bullet, hit the road, blessing in disguise, once in a blue moon, let the cat out of the bag, butterflies in my stomach, elephant in the room, on thin ice, elbow grease, hold your horses, cry over spilled milk, back to square one, up in the air, cost an arm and a leg, jump the gun, in hot water, barking up the wrong tree, the bee\'s knees, hit the sack',
  'better late than never, actions speak louder than words, the early bird gets the worm, do not count your chickens, two heads are better than one, curiosity killed the cat, every cloud has a silver lining, a watched pot never boils, do not put all your eggs in one basket, when pigs fly, fish out of water, the last straw, walking on eggshells, beat around the bush, read between the lines, the ball is in your court',
];

const SCENES: Triple = [
  'a pirate finding treasure, an astronaut on the moon, a superhero landing, a robot learning to dance, a chef burning dinner, a cowboy at noon, a snowman in summer, a sleepy bear, a dog chasing its tail, a very slow race',
  'a cooking show gone wrong, a magician whose trick fails, a king who lost his crown, a detective finding a clue, a mermaid on dry land, a knight fighting a dragon, a monster at the dentist, a ghost afraid of people, a wizard casting a bad spell, a lost tourist, a talent show disaster, a penguin on a surfboard, a waiter carrying too many plates, a diver meeting a shark, a squirrel stealing a nut',
  'a zombie at yoga class, a baby giraffe learning to walk, a sleepwalking explorer, a ninja who is very loud, a mime trapped in a box, an alien ordering coffee, a vampire at the beach, a dragon with hiccups, a robot with a low battery, a hero who forgot the plan',
];

/** 18+ (mild, cheeky, never hateful): only used when settings.adult is on. */
const ADULT = [
  'walk of shame, awkward first date, bad pickup line, texting the wrong person, wardrobe malfunction, skinny dipping, tipsy karaoke, embarrassing tattoo, drunk uncle at a wedding, flirting badly, love potion, kissing booth, hot tub party, bachelor party, speed dating, winking at a stranger, sneaking out of a window, hangover morning, spilling wine on the boss, belly dancing, pole dancing class, romantic candlelit dinner, dating app swipe, sending a risky selfie, getting caught in a lie, forgetting your date\'s name, sleeping through the alarm after a party, ordering a round of shots, dancing on a table, losing your trousers',
  'a very loud neighbour, bad massage, awkward elevator ride, shower singing, naked in a dream, nightclub bouncer, striptease for a pizza guy, blind date disaster, a cheeky grandma, moonlit kiss, fake moan at the cinema, walking in on a surprise, midnight snack raid, fancy-dress gone wrong, bedroom eyes, a squeaky bed, couples therapy, tipsy tightrope walk, wine tasting snob, karaoke love ballad, mile high flirting, sunburned in odd places, reading steamy novel in public, auditioning for a saucy film, sneaky kiss under mistletoe, drunk texting an ex, getting a very bad haircut, party game dare, hen night, last orders at the pub',
];

/** Category names: the shared bank's families, then ours. */
export const CAT_NAMES: readonly string[] = [...CATEGORIES.map((c) => c.name), 'Sayings', 'Scenarios', 'After dark'];
/** A nudge for the guessers, in the order of CAT_NAMES. It says what the category can hold, never anything about the card. */
export const CAT_TIPS: readonly string[] = [
  'Pets, farm, jungle, sea or sky? Big or small?',
  'Sweet or savoury? Eaten, cooked or poured?',
  'Which room is it in? What do you do with it?',
  'Indoors or outdoors? Near or far away?',
  'What do they wear? What do they hold?',
  'Say what you see: a doing word, then the rest.',
  'With a ball? In a team? On water or on ice?',
  'Weather, plants, land or sky?',
  'Wheels, wings or water? Who drives?',
  'Where on the body is it?',
  'A hero, a monster, a place or magic?',
  'Played, watched or danced to?',
  'A saying: find the small words first.',
  'Who is it, and what is happening to them?',
  'Something for the grown-ups.',
];
const PHRASE_CAT = CATEGORIES.length;
const SCENE_CAT = CATEGORIES.length + 1;
const ADULT_CAT = CATEGORIES.length + 2;
const ACTION_CAT = CATEGORIES.findIndex((c) => c.id === 'actions');

export interface Card {
  w: string;
  c: number;
  /** 0 easy, 1 medium, 2 hard */
  d: 0 | 1 | 2;
  adult: boolean;
}

const split = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

function build(): Card[] {
  const out: Card[] = [];
  const seen = new Set<string>();
  const add = (w: string, c: number, d: 0 | 1 | 2, adult: boolean) => {
    const k = w.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ w, c, d, adult });
  };
  const own = (t: Triple, c: number) => t.forEach((list, d) => split(list).forEach((w) => add(w, c, d as 0 | 1 | 2, false)));
  own(ACTIONS, ACTION_CAT);
  own(PHRASES, PHRASE_CAT);
  own(SCENES, SCENE_CAT);
  for (const e of WORDS) add(e.w, CATEGORIES.findIndex((c) => c.id === e.cat), e.d === 'easy' ? 0 : e.d === 'medium' ? 1 : 2, false);
  ADULT.forEach((list, i) => split(list).forEach((w) => add(w, ADULT_CAT, i === 0 ? 1 : 2, true)));
  return out.filter((c) => c.c >= 0);
}

export const CARDS: readonly Card[] = build();

/** Number of words in a prompt ("hot air balloon" = 3). */
export const wordCount = (w: string): number => w.split(/[\s-]+/).filter(Boolean).length;

export type Level = 'easy' | 'mixed' | 'any';
const cache = new Map<string, number[]>();

/** Indices into CARDS allowed by the level / adult settings. */
export function pool(level: Level, adult: boolean): number[] {
  const key = `${level}:${adult}`;
  let p = cache.get(key);
  if (!p) {
    const maxD = level === 'easy' ? 0 : level === 'mixed' ? 1 : 2;
    p = [];
    CARDS.forEach((c, i) => {
      if (c.d <= maxD && (adult || !c.adult)) p!.push(i);
    });
    cache.set(key, p);
  }
  return p;
}

/** The classic gesture cheat-sheet shown to everyone. */
export const GESTURES: readonly { sign: string; means: string }[] = [
  { sign: 'Hold up fingers', means: 'How many words' },
  { sign: 'Then fingers on your forearm', means: 'Which word you are acting' },
  { sign: 'Pinch finger and thumb', means: 'A small word (a, of, the)' },
  { sign: 'Chop your forearm with your hand', means: 'Break the word into syllables' },
  { sign: 'Tug your ear', means: '"Sounds like..."' },
  { sign: 'Draw a box in the air', means: 'A show or a film' },
  { sign: 'Open your hands like a book', means: 'A book or a story' },
  { sign: 'Sweep your arms wide', means: 'The whole thing' },
  { sign: 'Beckon with both hands', means: 'Closer! Keep going!' },
  { sign: 'Point at the guesser, then your nose', means: 'You got it!' },
];
