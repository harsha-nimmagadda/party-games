/**
 * Blend In content: original topic cards, each a public 4x4 grid of 16 words. Views only carry the topic index
 * and a cell index, so changing these lists changes the protocol: only append, never reorder or edit in place.
 */
export interface Topic {
  name: string;
  emoji: string;
  /** Exactly 16 distinct words. */
  words: string[];
}

const t = (name: string, emoji: string, words: string): Topic => ({ name, emoji, words: words.split(',').map((w) => w.trim()) });

/** Family-safe topics. */
export const TOPICS: readonly Topic[] = [
  t('Breakfast', '🥞', 'Pancakes,Waffles,Cereal,Toast,Bacon,Omelette,Oatmeal,Bagel,Yogurt,Muffin,Porridge,Croissant,Hash Browns,French Toast,Granola,Sausage'),
  t('Fruit Bowl', '🍓', 'Apple,Banana,Grapes,Mango,Peach,Pear,Pineapple,Cherry,Kiwi,Melon,Plum,Lemon,Papaya,Fig,Apricot,Lime'),
  t('Veggie Patch', '🥕', 'Carrot,Broccoli,Potato,Onion,Corn,Peas,Spinach,Pumpkin,Celery,Cabbage,Radish,Beet,Cucumber,Lettuce,Leek,Turnip'),
  t('Snack Time', '🍿', 'Popcorn,Pretzels,Crackers,Chips,Raisins,Cookies,Trail Mix,Peanuts,Cheese Cubes,Rice Cakes,Gummies,Granola Bar,Pudding,Nachos,Jerky,Fruit Roll'),
  t('Desserts', '🍰', 'Cupcake,Brownie,Pie,Cheesecake,Donut,Pudding,Sundae,Tiramisu,Cookie,Eclair,Trifle,Fudge,Macaron,Cobbler,Sorbet,Churro'),
  t('Cold Drinks', '🥤', 'Lemonade,Milkshake,Smoothie,Iced Tea,Soda,Cola,Slushie,Cider,Root Beer,Fizzy Water,Juice,Milk,Hot Cocoa,Punch,Float,Coconut Water'),
  t('Fast Food Stop', '🍔', 'Burger,Fries,Hot Dog,Nuggets,Taco,Milkshake,Wrap,Onion Rings,Pizza Slice,Sub Sandwich,Burrito,Nachos,Fried Chicken,Wings,Salad,Soft Serve'),
  t('Kitchen Tools', '🍳', 'Whisk,Spatula,Ladle,Colander,Peeler,Grater,Tongs,Rolling Pin,Blender,Toaster,Kettle,Frying Pan,Cutting Board,Tin Opener,Oven Mitt,Timer'),
  t('Jobs', '👷', 'Teacher,Nurse,Plumber,Pilot,Chef,Farmer,Firefighter,Dentist,Mechanic,Baker,Judge,Artist,Postie,Librarian,Builder,Vet'),
  t('Sports', '⚽', 'Soccer,Tennis,Golf,Rugby,Swimming,Cricket,Hockey,Boxing,Skiing,Archery,Surfing,Baseball,Volleyball,Fencing,Rowing,Judo'),
  t('Zoo Animals', '🦁', 'Lion,Giraffe,Zebra,Penguin,Monkey,Elephant,Hippo,Tiger,Panda,Kangaroo,Flamingo,Gorilla,Rhino,Camel,Koala,Otter'),
  t('Farm Life', '🚜', 'Cow,Pig,Sheep,Chicken,Horse,Goat,Tractor,Barn,Scarecrow,Haystack,Duck,Fence,Hen House,Silo,Plough,Turkey'),
  t('Under the Sea', '🐙', 'Octopus,Shark,Dolphin,Seahorse,Whale,Jellyfish,Crab,Starfish,Turtle,Eel,Clownfish,Lobster,Coral,Seaweed,Squid,Stingray'),
  t('Birds', '🦜', 'Parrot,Owl,Eagle,Penguin,Robin,Crow,Swan,Pigeon,Ostrich,Toucan,Peacock,Sparrow,Hawk,Seagull,Duck,Pelican'),
  t('Creepy Crawlies', '🐛', 'Ant,Spider,Beetle,Butterfly,Bee,Ladybird,Worm,Snail,Cricket,Dragonfly,Moth,Wasp,Caterpillar,Centipede,Firefly,Mosquito'),
  t('Pets', '🐶', 'Dog,Cat,Hamster,Goldfish,Rabbit,Parrot,Guinea Pig,Gecko,Pony,Tortoise,Budgie,Ferret,Mouse,Lizard,Canary,Hermit Crab'),
  t('Prehistoric', '🦖', 'Raptor,Mammoth,Fossil,Volcano,Egg,Cave,Meteor,Tar Pit,Sabre Tooth,Jungle,Footprint,Bones,Fern,Pterodactyl,Swamp,Amber'),
  t('Superpowers', '🦸', 'Flying,Invisibility,Super Speed,Mind Reading,Strength,Teleporting,Shrinking,Fire Breath,X-ray Eyes,Time Stop,Shape Shifting,Ice Blast,Healing,Telekinesis,Stretching,Lightning'),
  t('Fairy Tales', '🏰', 'Dragon,Castle,Wand,Glass Slipper,Beanstalk,Troll,Witch,Prince,Gingerbread,Mirror,Golden Egg,Wolf,Crown,Spell,Tower,Frog'),
  t('Pirate Cove', '🏴‍☠️', 'Parrot,Treasure,Cutlass,Eye Patch,Map,Plank,Anchor,Cannon,Rum,Telescope,Skull Flag,Crow\'s Nest,Island,Chest,Hook,Compass'),
  t('Outer Space', '🚀', 'Rocket,Comet,Moon,Mars,Galaxy,Astronaut,Satellite,Black Hole,Alien,Meteor,Saturn,Telescope,Orbit,Nebula,Rover,Sun'),
  t('Weather', '⛈️', 'Rain,Snow,Thunder,Fog,Rainbow,Hail,Tornado,Breeze,Drizzle,Frost,Heatwave,Lightning,Blizzard,Puddle,Sunshine,Cloud'),
  t('Camping Trip', '⛺', 'Tent,Campfire,Sleeping Bag,Torch,Marshmallow,Compass,Backpack,Lantern,Hiking Boots,Canoe,Penknife,Map,Bug Spray,Kettle,Hammock,Binoculars'),
  t('Beach Day', '🏖️', 'Sandcastle,Bucket,Seashell,Umbrella,Towel,Surfboard,Flip-flops,Sunscreen,Lifeguard,Crab,Ice Cream,Wave,Snorkel,Beach Ball,Deckchair,Pier'),
  t('School Bag', '🎒', 'Pencil,Eraser,Ruler,Notebook,Glue,Scissors,Crayons,Calculator,Lunchbox,Stapler,Marker,Sharpener,Folder,Compass,Highlighter,Textbook'),
  t('School Subjects', '📚', 'Maths,Science,History,Geography,Art,Music,Drama,Gym,English,Cooking,Spelling,Biology,Chemistry,Physics,Languages,Woodwork'),
  t('Playground', '🛝', 'Slide,Swing,See-saw,Sandpit,Climbing Frame,Roundabout,Monkey Bars,Hopscotch,Tag,Skipping Rope,Hide and Seek,Tunnel,Bench,Chalk,Football,Marbles'),
  t('Toy Box', '🧸', 'Teddy Bear,Doll,Blocks,Puzzle,Kite,Yo-yo,Robot,Toy Train,Spinning Top,Rocking Horse,Jigsaw,Slinky,Water Gun,Dollhouse,Marbles,Jack-in-the-box'),
  t('Game Night', '🎲', 'Dice,Chess,Cards,Dominoes,Charades,Jenga,Bingo,Checkers,Puzzle,Trivia,Property Tycoon,Poker,Darts,Snap,Riddles,Tic-tac-toe'),
  t('Instruments', '🎸', 'Guitar,Piano,Drums,Violin,Flute,Trumpet,Harp,Cello,Saxophone,Banjo,Tambourine,Accordion,Ukulele,Triangle,Clarinet,Xylophone'),
  t('Music Styles', '🎵', 'Jazz,Rock,Pop,Blues,Country,Folk,Reggae,Opera,Disco,Techno,Hip Hop,Classical,Punk,Soul,Funk,Lullaby'),
  t('Movie Types', '🎬', 'Comedy,Horror,Western,Musical,Mystery,Cartoon,Romance,Thriller,Documentary,Sci-fi,Fantasy,Action,Heist,Disaster,Superhero,Adventure'),
  t('Circus', '🎪', 'Clown,Juggler,Acrobat,Trapeze,Tightrope,Lion Tamer,Big Top,Unicycle,Magician,Stilts,Cannon,Popcorn,Ringmaster,Elephant,Face Paint,Fire Hoop'),
  t('Theme Park', '🎢', 'Rollercoaster,Ferris Wheel,Carousel,Bumper Cars,Ghost Train,Log Flume,Candy Floss,Haunted House,Coconut Shy,Funfair,Teacups,Drop Tower,Mirror Maze,Souvenir,Queue,Balloon'),
  t('On Wheels', '🚲', 'Bicycle,Scooter,Skateboard,Bus,Tractor,Taxi,Wheelbarrow,Roller Skates,Tricycle,Train,Truck,Pram,Go-kart,Motorbike,Wheelchair,Trolley'),
  t('Airport', '✈️', 'Passport,Suitcase,Runway,Check-in,Boarding Pass,Gate,Pilot,Control Tower,Luggage Belt,Customs,Window Seat,Hangar,Duty Free,Jet Lag,Turbulence,Departure'),
  t('Hotel Stay', '🏨', 'Lobby,Key Card,Bellhop,Minibar,Pool,Room Service,Reception,Elevator,Pillow,Balcony,Breakfast Buffet,Suite,Do Not Disturb,Towels,Concierge,Luggage Cart'),
  t('Doctor\'s Office', '🩺', 'Stethoscope,Thermometer,Bandage,Syrup,Waiting Room,X-ray,Plaster,Crutches,Injection,Lollipop,Scale,Clipboard,Prescription,Mask,Scrubs,Ambulance'),
  t('Bathroom', '🛁', 'Toothbrush,Shower,Soap,Towel,Mirror,Bath Mat,Shampoo,Sponge,Rubber Duck,Bubble Bath,Plug,Comb,Toothpaste,Razor,Loofah,Tap'),
  t('Bedroom', '🛏️', 'Pillow,Blanket,Alarm Clock,Wardrobe,Lamp,Pyjamas,Duvet,Slippers,Teddy,Curtains,Nightlight,Bunk Bed,Mattress,Dresser,Hangers,Rug'),
  t('Living Room', '🛋️', 'Sofa,Remote,Coffee Table,Bookshelf,Rug,Cushion,Fireplace,Lamp,Television,Armchair,Curtains,Plant,Clock,Picture Frame,Footstool,Candle'),
  t('Garden Shed', '🌻', 'Spade,Hose,Watering Can,Rake,Lawnmower,Flower Pot,Gnome,Wheelbarrow,Seeds,Compost,Scarecrow,Trowel,Greenhouse,Hedge,Fountain,Bird Bath'),
  t('Toolbox', '🔧', 'Hammer,Screwdriver,Wrench,Saw,Drill,Pliers,Nails,Tape Measure,Spirit Level,Chisel,Sandpaper,Screws,Ladder,Glue Gun,Paintbrush,Vice'),
  t('Wardrobe', '👕', 'Jeans,Hoodie,Scarf,Raincoat,Skirt,Socks,Jumper,Shorts,Dress,Gloves,Pyjamas,Jacket,Tie,Swimsuit,Dungarees,Belt'),
  t('Hats', '🎩', 'Top Hat,Cap,Beanie,Cowboy Hat,Helmet,Crown,Beret,Sun Hat,Hood,Bowler,Party Hat,Chef Hat,Wizard Hat,Bonnet,Fez,Visor'),
  t('Jewellery Box', '💍', 'Ring,Necklace,Bracelet,Earrings,Brooch,Watch,Pendant,Tiara,Charm,Anklet,Locket,Cufflinks,Bangle,Pearl,Diamond,Chain'),
  t('Colours', '🎨', 'Red,Blue,Green,Yellow,Purple,Orange,Pink,Brown,Turquoise,Indigo,Crimson,Lime,Gold,Silver,Maroon,Teal'),
  t('Shapes', '🔷', 'Circle,Square,Triangle,Star,Heart,Oval,Diamond,Hexagon,Crescent,Cube,Cone,Pyramid,Sphere,Arrow,Spiral,Cross'),
  t('Celebrations', '🎉', 'Birthday,Halloween,Christmas,New Year,Easter,Carnival,Fireworks Night,Harvest,Picnic,Graduation,Street Party,Anniversary,Lantern Fest,Pancake Day,Parade,Reunion'),
  t('Birthday Party', '🎂', 'Cake,Candles,Balloons,Presents,Party Hat,Piñata,Streamers,Clown,Games,Banner,Wrapping Paper,Card,Goodie Bag,Jelly,Confetti,Singing'),
  t('Wedding Day', '💒', 'Bride,Groom,Cake,Ring,Bouquet,Veil,Vows,Confetti,Best Man,Aisle,Dancing,Church Bells,Toast,Photographer,Honeymoon,Guest Book'),
  t('Famous Places', '🗺️', 'Pyramids,Eiffel Tower,Great Wall,Colosseum,Big Ben,Taj Mahal,Niagara Falls,Grand Canyon,Statue of Liberty,Sydney Opera,Stonehenge,Mount Fuji,Machu Picchu,Sahara,Amazon,Everest'),
  t('Landscapes', '⛰️', 'Mountain,Valley,Desert,Canyon,Glacier,Island,Waterfall,Volcano,Meadow,Swamp,Cliff,Cave,Lake,Jungle,Dune,Reef'),
  t('Gemstones', '💎', 'Ruby,Emerald,Sapphire,Diamond,Opal,Amethyst,Topaz,Pearl,Jade,Garnet,Quartz,Amber,Turquoise,Onyx,Coral,Moonstone'),
  t('Trees and Flowers', '🌳', 'Oak,Pine,Maple,Willow,Palm,Birch,Rose,Tulip,Daisy,Sunflower,Lily,Orchid,Daffodil,Poppy,Lavender,Cactus'),
  t('Castles and Knights', '🛡️', 'Knight,Drawbridge,Moat,Sword,Shield,Armour,Jester,Throne,Dungeon,Tournament,Banner,Tower,Archer,Horse,Squire,Feast'),
  t('Wild West', '🤠', 'Cowboy,Sheriff,Saloon,Horse,Lasso,Stagecoach,Gold Rush,Spurs,Tumbleweed,Cactus,Wagon,Bandit,Ranch,Rodeo,Campfire,Canyon'),
  t('Spooky Night', '👻', 'Ghost,Witch,Vampire,Pumpkin,Bat,Skeleton,Cobweb,Cauldron,Haunted House,Zombie,Black Cat,Mummy,Broomstick,Graveyard,Candy,Costume'),
  t('Winter', '⛄', 'Snowman,Sledge,Scarf,Icicle,Snowball,Mittens,Fireplace,Ice Skates,Hot Chocolate,Frost,Igloo,Blizzard,Penguin,Skis,Woolly Hat,Snowflake'),
  t('Science Lab', '🔬', 'Microscope,Beaker,Magnet,Goggles,Test Tube,Bunsen Burner,Volcano Model,Telescope,Lab Coat,Petri Dish,Formula,Atom,Battery,Prism,Scales,Experiment'),
  t('Gadgets', '📱', 'Phone,Laptop,Tablet,Headphones,Camera,Smartwatch,Drone,Speaker,Charger,Keyboard,Mouse,Printer,Robot Vacuum,Torch,Game Console,Remote Control'),
  t('Art Studio', '🖌️', 'Paintbrush,Easel,Palette,Canvas,Clay,Charcoal,Sketchbook,Watercolour,Sculpture,Chalk,Frame,Glitter,Pastel,Stencil,Apron,Gallery'),
  t('Bakery', '🥖', 'Baguette,Bread Roll,Sourdough,Pretzel,Scone,Cinnamon Bun,Flapjack,Pasty,Crumpet,Loaf,Strudel,Danish,Pitta,Bagel,Flatbread,Doughnut'),
  t('Ice Cream Van', '🍦', 'Vanilla,Chocolate,Strawberry,Mint,Cone,Wafer,Sprinkles,Sundae,Lolly,Raspberry Ripple,Toffee,Cookie Dough,Sorbet,Flake,Sauce,Chimes'),
  t('Sweet Shop', '🍬', 'Lollipop,Gobstopper,Jelly Beans,Toffee,Liquorice,Bubblegum,Fudge,Humbug,Marshmallow,Chocolate Bar,Sherbet,Candy Cane,Gummy Bears,Rock,Fizzers,Caramel'),
  t('Mythical Beasts', '🐉', 'Dragon,Unicorn,Phoenix,Mermaid,Griffin,Centaur,Yeti,Kraken,Pegasus,Giant,Goblin,Elf,Sphinx,Werewolf,Fairy,Hydra'),
  t('Fitness', '🏋️', 'Push-up,Sit-up,Jogging,Yoga,Dumbbell,Skipping,Plank,Stretching,Treadmill,Cycling,Squat,Gym Mat,Water Bottle,Sweatband,Stopwatch,Protein Shake'),
];

/** Cheeky grown-up topics (only with settings.adult). Mild and silly: no slurs, nobody targeted. */
export const ADULT_TOPICS: readonly Topic[] = [
  t('Cocktail Hour', '🍹', 'Mojito,Martini,Margarita,Negroni,Daiquiri,Cosmopolitan,Sangria,Mimosa,Whisky Sour,Pina Colada,Bellini,Old Fashioned,Spritz,Gin Fizz,Mai Tai,Shandy'),
  t('Night Out', '🪩', 'Dance Floor,Bouncer,Taxi Queue,Karaoke,Shots,Cloakroom,Kebab,Wristband,Lip Gloss,Heels,DJ,Selfie,Last Orders,Tab,Bar Stool,Glitter'),
  t('Hangover Cures', '🤕', 'Fry-up,Aspirin,Sunglasses,Greasy Burger,Water,Sleep,Coffee,Bacon Sandwich,Cold Shower,Dry Toast,Sports Drink,Hair of the Dog,Paracetamol,Pizza,Hoodie,Dark Room'),
  t('Date Disasters', '💔', 'Spinach Teeth,Ghosting,Wrong Name,Split Bill,Awkward Hug,Bad Joke,Exes,Late Arrival,Spilled Wine,Phone Out,Silent Dinner,Fake Number,Blind Date,Cold Soup,Cringe Text,Lift Home'),
  t('Office Annoyances', '🖇️', 'Reply All,Printer Jam,Meeting Overrun,Stolen Lunch,Open Plan,Loud Chewing,Passive Aggression,Hot Desk,Buzzword,Monday,Fire Drill,Cold Coffee,Small Talk,Deadline,Spreadsheet,Mute Button'),
  t('Guilty Pleasures', '🙈', 'Reality TV,Fast Food,Naps,Karaoke,Cheesy Pop,Online Shopping,Binge Watching,Gossip,Chocolate,Duvet Day,Cheap Wine,Romance Novels,Sleep In,Doomscrolling,Bubble Bath,Cartoons'),
  t('Bad Habits', '🚬', 'Nail Biting,Snoozing,Procrastinating,Interrupting,Gossiping,Swearing,Oversharing,Late Texts,Knuckle Cracking,Overspending,Staying Up,Skipping Gym,Messy Room,Double Dipping,Mumbling,Fibbing'),
  t('Awkward Moments', '😬', 'Wrong Wave,Name Blank,Zipper Down,Wrong Group Chat,Open Mic,Loud Burp,Trip Over,Elevator Silence,Slow Clap,Cough Laugh,Mistimed Joke,Fake Laugh,Lost Seat,Bad Haircut,Plan Clash,Embarrassing Song'),
  t('Bar Snacks', '🥜', 'Peanuts,Scratchings,Olives,Crisps,Wings,Nachos,Pickled Egg,Chips,Sliders,Cheese Board,Calamari,Mozzarella Sticks,Pretzel,Popcorn,Sausage Roll,Jalapeno Poppers'),
  t('Spicy Foods', '🌶️', 'Chilli,Curry,Hot Sauce,Jalapeno,Wasabi,Salsa,Peri Peri,Mustard,Horseradish,Kimchi,Pepper,Tabasco,Vindaloo,Ginger,Paprika,Ghost Pepper'),
  t('Romantic Gestures', '💌', 'Roses,Candlelight,Love Letter,Serenade,Slow Dance,Chocolates,Sunset Walk,Surprise Trip,Mixtape,Breakfast in Bed,Massage,Proposal,Picnic,Poem,Cuddle,Champagne'),
  t('Wild Weekend', '🎰', 'Road Trip,Festival,Stag Do,Casino,Tattoo,Karaoke,Camping,Fancy Dress,Tequila,Weekend Away,Spa Day,Hot Tub,Bungee,Cabin,Boat Party,Sleepover'),
];
