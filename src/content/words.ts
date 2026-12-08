/**
 * SHARED WORD BANK for drawing / acting / describing games (Sketch Rush, Act It Out, Forbidden Words, On Your Head,
 * One Clue, Doodle Telephone...). Common, concrete, family-safe nouns and phrases, tagged by category and difficulty:
 *   easy   = anyone can draw/act it in seconds (cat, pizza, ball)
 *   medium = a little more thought (lighthouse, dentist, karaoke)
 *   hard   = abstract-ish or tricky to show (déjà vu-level is avoided; still guessable: time machine, gravity)
 * ADULT_WORDS is a separate, small 18+ list (mild and cheeky, never hateful): only use it when the match setting
 * `adult` is on (see src/ui/widgets.ts adultToggle), mixed in or alone as the game prefers.
 *
 * Pick with the seeded rng:  pickDistinct(rng, wordPool({ difficulty: ['easy', 'medium'] }), 5, used)
 * Games may add their own lists in their folder; put lists here only if several games can share them.
 */
import { pickDistinct } from './pick';

export { pickDistinct, pickOne } from './pick';

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

export type CategoryId =
  | 'animals'
  | 'food'
  | 'home'
  | 'places'
  | 'jobs'
  | 'actions'
  | 'sports'
  | 'nature'
  | 'transport'
  | 'clothing'
  | 'fantasy'
  | 'entertainment'
  | 'adult';

export const CATEGORIES: readonly { id: CategoryId; name: string }[] = [
  { id: 'animals', name: 'Animals' },
  { id: 'food', name: 'Food & drink' },
  { id: 'home', name: 'Around the house' },
  { id: 'places', name: 'Places' },
  { id: 'jobs', name: 'Jobs & people' },
  { id: 'actions', name: 'Actions' },
  { id: 'sports', name: 'Sports & games' },
  { id: 'nature', name: 'Nature & weather' },
  { id: 'transport', name: 'Travel & transport' },
  { id: 'clothing', name: 'Clothes & body' },
  { id: 'fantasy', name: 'Fantasy & stories' },
  { id: 'entertainment', name: 'Music, film & fun' },
];

export interface WordEntry {
  w: string;
  cat: CategoryId;
  d: Difficulty;
}

/** category -> [easy, medium, hard] comma-separated lists. */
const RAW: Record<Exclude<CategoryId, 'adult'>, [string, string, string]> = {
  animals: [
    'cat, dog, fish, bird, cow, pig, horse, duck, frog, snake, lion, monkey, elephant, rabbit, bee, spider, mouse, owl, turtle, sheep, chicken, bear',
    'giraffe, kangaroo, penguin, octopus, crocodile, zebra, camel, dolphin, shark, butterfly, peacock, squirrel, hedgehog, flamingo, gorilla, parrot, jellyfish, snail, bat, koala',
    'chameleon, platypus, sloth, armadillo, seahorse, woodpecker, porcupine, stingray, meerkat, walrus, hummingbird, lobster',
  ],
  food: [
    'pizza, apple, banana, cake, ice cream, egg, bread, cheese, carrot, cookie, hot dog, burger, milk, orange, grapes, candy, soup, popcorn, sandwich, strawberry, lemon, pie',
    'spaghetti, pancake, taco, sushi, watermelon, pineapple, donut, cupcake, broccoli, french fries, lollipop, cereal, pretzel, corn on the cob, milkshake, toast, peanut butter, avocado, mushroom, chili pepper',
    'birthday cake, fortune cookie, gingerbread house, cotton candy, smoothie, lasagna, picnic basket, chopsticks, food truck, barbecue, salad bowl, sour lemon',
  ],
  home: [
    'chair, table, bed, door, window, lamp, clock, cup, spoon, fork, book, key, phone, sofa, pillow, toothbrush, mirror, sink, bathtub, stairs, fridge, television',
    'vacuum cleaner, washing machine, umbrella, candle, ladder, microwave, frying pan, teapot, light bulb, remote control, alarm clock, scissors, hammer, broom, doorbell, mailbox, bookshelf, toaster, laptop, headphones',
    'ceiling fan, smoke alarm, coat hanger, rubber duck, power outlet, garden hose, rocking chair, tape measure, fire extinguisher, jigsaw puzzle, junk drawer, snow globe',
  ],
  places: [
    'beach, school, house, park, farm, zoo, castle, island, bank, library, hospital, bakery, kitchen, garden, church, shop, cave, forest, desert, pool, playground, bridge',
    'airport, lighthouse, museum, circus, volcano, waterfall, stadium, pyramid, igloo, treehouse, train station, cinema, supermarket, campsite, aquarium, haunted house, skyscraper, jungle, restaurant, gym',
    'space station, theme park, ski resort, art gallery, car wash, parking lot, post office, laundromat, rooftop, submarine base, swamp, lost and found',
  ],
  jobs: [
    'doctor, teacher, chef, farmer, police officer, firefighter, nurse, pilot, singer, artist, baker, clown, king, queen, baby, dentist, painter, cowboy, waiter, builder, driver, student',
    'astronaut, magician, lifeguard, detective, plumber, scientist, photographer, mail carrier, hairdresser, judge, librarian, zookeeper, referee, cashier, gardener, mechanic, dancer, surgeon, sailor, tour guide',
    'archaeologist, ventriloquist, stunt double, weather presenter, lion tamer, beekeeper, lumberjack, tightrope walker, auctioneer, mime artist, life coach, influencer',
  ],
  actions: [
    'sleeping, eating, running, jumping, swimming, dancing, crying, laughing, singing, reading, writing, cooking, sneezing, clapping, waving, hugging, brushing teeth, yawning, walking, climbing, kicking, fishing',
    'juggling, skateboarding, knitting, sweeping, ironing, painting nails, blowing bubbles, taking a selfie, tying shoelaces, doing yoga, building a sandcastle, walking the dog, flying a kite, washing the car, making a bed, hiccuping, whispering, texting, shaving, stretching',
    'sleepwalking, sword swallowing, parallel parking, assembling furniture, catching a fly, losing your keys, stepping on a pin, opening a stuck jar, winning the lottery, missing the bus, carrying a tray, walking on ice',
  ],
  sports: [
    'football, basketball, tennis, golf, soccer ball, baseball, skipping rope, kite, bicycle, swing, slide, boxing, running race, cards, dice, chess, ball, frisbee, bowling, darts, hula hoop, skates',
    'surfing, skiing, karate, archery, volleyball, hockey, gymnastics, wrestling, rowing, diving board, trampoline, marathon, table tennis, hide and seek, tug of war, cartwheel, sumo, scuba diving, rock climbing, ice skating',
    'synchronized swimming, pole vault, curling, hurdles, relay race, penalty kick, high five, photo finish, hat trick, scoreboard, hopscotch, musical chairs',
  ],
  nature: [
    'sun, moon, star, tree, flower, rain, snow, cloud, rainbow, mountain, river, leaf, rock, fire, grass, sea, wind, ice, lake, sand, shell, mud',
    'lightning, tornado, volcano eruption, snowman, sunset, puddle, cactus, palm tree, iceberg, seaweed, mushroom ring, coral reef, waterfall pool, thunderstorm, dew drop, acorn, pine cone, fog, meteor, eclipse',
    'gravity, earthquake, avalanche, northern lights, quicksand, heat wave, tide, ozone, compass, shooting star, autumn, hibernation',
  ],
  transport: [
    'car, bus, train, boat, plane, bike, truck, ship, rocket, taxi, tractor, helicopter, scooter, canoe, ambulance, fire engine, motorbike, wheel, road, map, ticket, suitcase',
    'hot air balloon, submarine, sailboat, cable car, police car, school bus, double decker, roller coaster, skateboard, jet ski, parachute, unicycle, steering wheel, traffic light, passport, gas station, seatbelt, speed bump, life jacket, rowboat',
    'rickshaw, monorail, gondola, zeppelin, tandem bicycle, hovercraft, conveyor belt, escalator, jet lag, roadblock, flat tire, lost luggage',
  ],
  clothing: [
    'hat, shoe, sock, shirt, dress, glasses, ring, crown, scarf, glove, belt, boots, jacket, pajamas, nose, hand, foot, eye, ear, tooth, hair, mouth',
    'sunglasses, raincoat, bow tie, swimsuit, high heels, backpack, wristwatch, necklace, earrings, mittens, flip flops, apron, tuxedo, sweater, eyebrow, elbow, knee, belly button, fingerprint, mustache',
    'tiara, monocle, kilt, wedding dress, superhero cape, tracksuit, ponytail, goosebumps, funny bone, freckles, tongue twister, bad hair day',
  ],
  fantasy: [
    'dragon, ghost, witch, wizard, robot, alien, fairy, pirate, monster, mermaid, unicorn, giant, princess, knight, zombie, vampire, magic wand, treasure, superhero, angel, elf, troll',
    'genie, werewolf, spaceship, time machine, invisibility cloak, crystal ball, flying carpet, haunted castle, magic beans, sea monster, treasure map, mummy, ninja, cyclops, centaur, phoenix, giant beanstalk, gingerbread man, talking mirror, spell book',
    'parallel universe, sleeping curse, shape shifter, haunted doll, poison apple, glass slipper, golden goose, wishing well, black hole, teleportation, mind reader, secret passage',
  ],
  entertainment: [
    'guitar, drum, piano, movie, camera, balloon, party, gift, music, microphone, cake candle, clown nose, puppet, magic trick, ticket booth, painting, video game, cartoon, song, violin, trumpet, disco ball',
    'karaoke, orchestra, rock concert, talent show, red carpet, popcorn bucket, award trophy, selfie stick, piñata, fireworks, birthday party, sleepover, board game, pajama party, comedy show, film director, opera singer, DJ, headliner, encore',
    'stage fright, plot twist, standing ovation, behind the scenes, sequel, soundtrack, blooper, cliffhanger, air guitar, flash mob, game show host, one hit wonder',
  ],
};

/** Mild, cheeky 18+ party words (never hateful, never about real people). Only with the `adult` setting on. */
const ADULT_RAW: [string, string, string] = [
  'hangover, beer pong, tipsy, kiss, wedding night, hot tub, bikini, flirting, blind date, skinny dipping, love bite, bachelor party, walk of shame, cougar, sugar daddy, booty call, pole dance, lap dance, cheeky wink, speed dating, morning after, body shot, toga party, hen night, bar crawl, last call, kiss cam, tan lines, bubble bath, couch potato',
  'one night stand, strip poker, love handles, mile high club, friends with benefits, pickup line, dad bod, drunk text, beer belly, sexting, spin the bottle, truth or dare, wardrobe malfunction, breakup text, hickey, honeymoon, bikini wax, rebound, third wheel, fake tan, booty shorts, thong, push up bra, beer goggles, designated driver, best man speech, sleeping on the couch, dating app swipe, cold shower, chest hair, morning breath, sports bra, wedding crasher, wingman, pillow talk, the friend zone',
  'awkward hookup, open relationship, midlife crisis, safe word, handcuffs, whipped cream, karaoke meltdown, buns of steel, massage oil, naughty list, love triangle, power couple, sweaty palms, sexy dance, dirty dancing, shotgun wedding, quickie divorce, nip slip, cuddle puddle, lipstick on the collar, kinky, tequila shots, a lost bet, embarrassing tattoo, accidental reply all, ex at the party, bedroom eyes, sleepover gone wrong, skinny jeans struggle, mystery bruise, regrettable selfie, chocolate body paint, love song serenade, rose petals on the bed',
];

function build(cat: CategoryId, [e, m, hd]: [string, string, string]): WordEntry[] {
  const out: WordEntry[] = [];
  const add = (s: string, d: Difficulty) => {
    for (const w of s.split(',')) {
      const t = w.trim();
      if (t) out.push({ w: t, cat, d });
    }
  };
  add(e, 'easy');
  add(m, 'medium');
  add(hd, 'hard');
  return out;
}

/** Remove later duplicates (same word in two categories keeps the first). */
function dedupe(list: WordEntry[]): WordEntry[] {
  const seen = new Set<string>();
  return list.filter((e) => {
    const k = e.w.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** All family-safe entries (>= 600). */
export const WORDS: readonly WordEntry[] = dedupe((Object.keys(RAW) as (keyof typeof RAW)[]).flatMap((c) => build(c, RAW[c])));
/** 18+ entries (~100), category 'adult'. */
export const ADULT_WORDS: readonly WordEntry[] = dedupe(build('adult', ADULT_RAW)).filter((e) => !WORDS.some((w) => w.w.toLowerCase() === e.w.toLowerCase()));

export interface PoolOpts {
  /** Restrict to these categories (default: all family categories). */
  categories?: readonly CategoryId[];
  difficulty?: readonly Difficulty[];
  /** Include the 18+ list (the match's `adult` setting). */
  adult?: boolean;
  /** Only the 18+ list (implies adult). */
  adultOnly?: boolean;
}

/** Filtered list of entries. */
export function wordPool(opts: PoolOpts = {}): WordEntry[] {
  const base = opts.adultOnly ? [] : WORDS.filter((e) => !opts.categories || opts.categories.includes(e.cat));
  const extra = opts.adult || opts.adultOnly ? ADULT_WORDS : [];
  return [...base, ...extra].filter((e) => !opts.difficulty || opts.difficulty.includes(e.d));
}

/** Convenience: `n` distinct words (strings) from a pool, avoiding `used`. */
export function pickWords(rng: import('../games/types').Rng, n: number, opts: PoolOpts = {}, used: Iterable<string> = []): string[] {
  return pickDistinct(
    rng,
    wordPool(opts).map((e) => e.w),
    n,
    used,
  );
}
