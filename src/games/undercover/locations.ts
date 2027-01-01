/**
 * Undercover content, written for this game: places, twelve roles each, and example questions. Every client has this list and
 * views only carry indices, so changing it changes the protocol.
 * Three platforms of twelve places. Names have at most 13 letters (the width of the flap board).
 */
export interface Location {
  name: string;
  roles: readonly string[];
}

export const PLATFORMS: readonly string[] = ['Town', 'Outdoors', 'Days out'];
export const PER_PLATFORM = 12;
/** Cells on the big flap board. */
export const NAME_MAX = 13;

const P = (name: string, ...roles: string[]): Location => ({ name, roles });

export const LOCATIONS: readonly Location[] = [
  // Town
  P('Bakery', 'Head baker', 'Cake decorator', 'Bread slicer', 'Cashier', 'Apprentice', 'Flour delivery driver', 'Birthday cake customer', 'Dough kneader', 'Sandwich maker', 'Food blogger', 'Oven repairer', 'Early bird customer'),
  P('Library', 'Librarian', 'Story time reader', 'Student before an exam', 'Visiting author', 'Book club member', 'Napping visitor', 'Shelf stacker', 'Crossword fan', 'Late book returner', 'Map collector', 'Toddler with a parent', 'Computer helper'),
  P('Fire Station', 'Fire chief', 'Engine driver', 'Rookie firefighter', 'Ladder climber', 'Station cook', 'Call handler', 'School visitor', 'Hose checker', 'Station dog walker', 'Paramedic', 'Siren mechanic', 'Calendar photographer'),
  P('Hair Salon', 'Stylist', 'Colour expert', 'Hair washer', 'Receptionist', 'Nervous first timer', 'Regular customer', 'Bride to be', 'Floor sweeper', 'Shampoo salesperson', 'Kid who hates haircuts', 'Wig maker', 'Manicurist'),
  P('Vet Clinic', 'Vet', 'Vet nurse', 'Worried cat owner', 'Parrot owner', 'Receptionist', 'Dog in a cone', 'Hamster owner', 'Pet food seller', 'Dog groomer', 'Vet student', 'Farmer with a goat', 'X-ray assistant'),
  P('Toy Shop', 'Shop owner', 'Toy tester', 'Undecided grandparent', 'Kid with pocket money', 'Gift wrapper', 'Teddy bear repairer', 'Model train fan', 'Puzzle expert', 'Yo-yo champion', 'Window decorator', 'Tired parent', 'Board game designer'),
  P('Laundromat', 'Owner', 'Student with ten socks', 'Machine repairer', 'Towel folder', 'Traveller with a backpack', 'Lost sock hunter', 'Ironing expert', 'Coin changer', 'Waiter with a stain', 'Football team helper', 'Novel reader', 'New neighbour'),
  P('Courthouse', 'Judge', 'Lawyer', 'Witness', 'Court artist', 'Jury member', 'Guard', 'Typist', 'Newspaper reporter', 'Parking ticket fighter', 'Interpreter', 'Law student', 'Robe tailor'),
  P('Post Office', 'Counter clerk', 'Letter carrier', 'Parcel sorter', 'Stamp collector', 'Pen pal', 'Birthday card sender', 'Van driver', 'Online shop owner', 'Lost parcel hunter', 'Postcard tourist', 'Box packer', 'Queue jumper'),
  P('Building Site', 'Site manager', 'Crane operator', 'Bricklayer', 'Electrician', 'Architect', 'Plumber', 'Safety inspector', 'Cement mixer', 'Roofer', 'Tea maker', 'Curious neighbour', 'Future homeowner'),
  P('Night Market', 'Noodle cook', 'Lantern seller', 'Street musician', 'Hungry tourist', 'Bargain hunter', 'Fortune teller', 'Dumpling maker', 'Jewellery seller', 'Lost child', 'Stall builder', 'Juice presser', 'Night guard'),
  P('Dentist', 'Dentist', 'Dental assistant', 'Brave patient', 'Kid with a loose tooth', 'Receptionist', 'Braces expert', 'Toothbrush salesperson', 'Patient afraid of drills', 'Magazine reader', 'Denture maker', 'Patient with a toothache', 'Trainee dentist'),
  // Outdoors
  P('Lighthouse', 'Lighthouse keeper', 'Lamp repairer', 'Painter on a rope', 'Supply boat captain', 'Gull researcher', 'Writer looking for quiet', 'Day visitor', 'Shipwreck expert', 'Weather watcher', 'Radio operator', 'Stair counter', 'Keeper\'s cousin'),
  P('Harbour', 'Harbour master', 'Fisher', 'Net mender', 'Ferry captain', 'Crab seller', 'Dock worker', 'Boat painter', 'Customs officer', 'Sailor on leave', 'Tourist feeding gulls', 'Rope maker', 'Yacht owner'),
  P('Farm', 'Farmer', 'Tractor driver', 'Sheep shearer', 'Egg collector', 'Cheese maker', 'Scarecrow maker', 'City kid on a visit', 'Beekeeper', 'Pumpkin grower', 'Milking helper', 'Sheepdog trainer', 'Farm shop cashier'),
  P('Ski Slope', 'Ski instructor', 'Snowboarder', 'Lift operator', 'Hot chocolate seller', 'First time skier', 'Snowplough driver', 'Rescue patroller', 'Ski jumper', 'Gear renter', 'Snowman builder', 'Race timekeeper', 'Parent holding coats'),
  P('Dive Boat', 'Boat captain', 'Diving teacher', 'Nervous first diver', 'Underwater filmer', 'Coral scientist', 'Seasick passenger', 'Air tank filler', 'Treasure hunter', 'Wetsuit fitter', 'Deckhand', 'Dolphin spotter', 'Lunch cook'),
  P('Cave Tour', 'Cave guide', 'Bat researcher', 'Lamp carrier', 'Tourist afraid of the dark', 'Rock collector', 'Cave painter', 'Helmet hander', 'Underground river rower', 'Echo tester', 'Lost explorer', 'School teacher', 'Ticket seller'),
  P('Fossil Dig', 'Dinosaur expert', 'Student volunteer', 'Brush specialist', 'Camp cook', 'Museum buyer', 'Truck driver', 'Bone artist', 'Science reporter', 'Site guard', 'Lucky hiker', 'Plaster mixer', 'Dinosaur mad kid'),
  P('Volcano Lab', 'Volcano scientist', 'Helicopter pilot', 'Lava sampler', 'Alarm watcher', 'Drone pilot', 'Nervous intern', 'Documentary maker', 'Heat suit tailor', 'Village mayor', 'Ash cleaner', 'Earthquake expert', 'Mountain guide'),
  P('Campsite', 'Park ranger', 'Campfire storyteller', 'Tent beginner', 'Marshmallow toaster', 'Birdwatcher', 'Camper van owner', 'Scout leader', 'Scared city person', 'Guitar player', 'Firewood collector', 'Stargazer', 'Kayak renter'),
  P('Rainforest', 'Jungle guide', 'Frog researcher', 'Tree climber', 'Plant hunter', 'River boat pilot', 'Wildlife filmer', 'Mosquito magnet', 'Canopy bridge builder', 'Butterfly counter', 'Camp doctor', 'Lost backpacker', 'Parrot expert'),
  P('Ice Hotel', 'Ice sculptor', 'Shivering guest', 'Blanket manager', 'Sled dog driver', 'Northern lights guide', 'Receptionist in mittens', 'Soup cook', 'Honeymooner', 'Ice bed maker', 'Travel writer', 'Igloo architect', 'Boot warmer'),
  P('Orchard', 'Apple picker', 'Orchard owner', 'Cider maker', 'Ladder holder', 'Beekeeper', 'Jam cook', 'Tree pruner', 'School class teacher', 'Basket weaver', 'Worm inspector', 'Pie baker', 'Market driver'),
  // Days out
  P('Wedding', 'Bride', 'Groom', 'Best friend', 'Photographer', 'Wedding planner', 'Dancing uncle', 'Flower child', 'Ring carrier', 'Band singer', 'Cake cutter', 'Crying aunt', 'Uninvited guest'),
  P('Puppet Show', 'Puppeteer', 'Voice actor', 'Puppet maker', 'Kid in the front row', 'Curtain puller', 'Costume sewer', 'Ticket tearer', 'Popcorn seller', 'Piano player', 'String untangler', 'Theatre critic', 'Stage painter'),
  P('Planetarium', 'Star guide', 'Projector operator', 'Astronomer', 'Sleepy visitor', 'Kid who loves rockets', 'Telescope seller', 'Retired astronaut', 'Couple on a date', 'Sci-fi writer', 'Meteorite collector', 'Dome cleaner', 'School group leader'),
  P('Water Park', 'Lifeguard', 'Slide tester', 'Wave machine operator', 'Kid with armbands', 'Towel renter', 'Ice cream seller', 'Swimming teacher', 'Splash photographer', 'Parent guarding bags', 'Daredevil teen', 'Pool cleaner', 'Lost goggles hunter'),
  P('Haunted House', 'Actor in a sheet', 'Ghost hunter', 'Creaky floor builder', 'Visitor who screams', 'Visitor who never screams', 'Cobweb decorator', 'Fog machine operator', 'Ticket seller', 'Makeup artist', 'Organ player', 'Brave little sister', 'Skeleton mover'),
  P('Radio Studio', 'Morning host', 'Newsreader', 'Weather reporter', 'Sound engineer', 'Nervous guest', 'Jingle singer', 'Quiz caller', 'Music picker', 'Traffic reporter', 'Coffee fetcher', 'Band playing live', 'Radio drama actor'),
  P('Film Set', 'Director', 'Lead actor', 'Stunt performer', 'Makeup artist', 'Camera operator', 'Extra', 'Scriptwriter', 'Prop master', 'Animal trainer', 'Lunch caterer', 'Clapperboard holder', 'Autograph hunter'),
  P('Castle Tour', 'Tour guide', 'Actor playing a knight', 'Castle owner', 'Dungeon keeper', 'Armour polisher', 'History teacher', 'Archery coach', 'Gift shop clerk', 'Royal family fan', 'Moat gardener', 'Lost tourist', 'Tapestry restorer'),
  P('Moon Base', 'Base commander', 'Moon gardener', 'Rover driver', 'Space doctor', 'Space tourist', 'Airlock engineer', 'Rock scientist', 'Robot repairer', 'Spacesuit tailor', 'Freeze-dried food cook', 'Homesick astronaut', 'Radio officer'),
  P('Viking Ship', 'Ship captain', 'Rower', 'Shield painter', 'Navigator', 'Storyteller', 'Drummer', 'Sail mender', 'Lookout', 'Fish cook', 'Map maker', 'Stowaway', 'Helmet maker'),
  P('Aquarium', 'Shark feeder', 'Penguin keeper', 'Tank cleaner', 'Marine biologist', 'Kid at the touch pool', 'Seahorse breeder', 'Gift shop clerk', 'Night guard', 'Jellyfish photographer', 'School group leader', 'Octopus trainer', 'Glass tunnel visitor'),
  P('Escape Room', 'Game master', 'Puzzle designer', 'Clock watcher', 'Code breaker', 'Player who panics', 'Player who finds nothing', 'Lock collector', 'Birthday guest', 'Team captain', 'Hint asker', 'Set builder', 'Office team member'),
];

/** More players than roles (big rooms): the same twelve people again, with a twist, so that no two tickets are the same. */
export const TWISTS: readonly string[] = ['', 'first time here', 'running late'];
export const ROLE_CARDS = PER_PLATFORM * TWISTS.length;

export function roleText(loc: number, card: number): string {
  const role = LOCATIONS[loc]?.roles[card % PER_PLATFORM] ?? '';
  const twist = TWISTS[Math.floor(card / PER_PLATFORM)] ?? '';
  return twist ? `${role}, ${twist}` : role;
}

/** Questions that fit any place, for players who cannot think of one. */
export const QUESTIONS: readonly string[] = [
  'What would you wear there?',
  'Is it noisy or quiet?',
  'What does it smell like?',
  'Would you take a small child?',
  'What is the best time of day to go?',
  'What do you carry in your hands there?',
  'How long do people usually stay?',
  'Who is in charge there?',
  'What can go wrong there?',
  'Would you go alone?',
  'Do you need to book first?',
  'What is the floor like?',
  'Is it warm or cold?',
  'What sound do you hear first?',
  'Would you eat something there?',
  'What is not allowed there?',
  'Do people smile there?',
  'How do you get there?',
  'What would you take home?',
  'Would you like to work there?',
];
