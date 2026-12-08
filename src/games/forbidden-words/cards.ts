/**
 * Forbidden Words cards: original. Each line is "target: forbidden1, forbidden2, ..." (exactly 5 forbidden words).
 * FAMILY cards come first in CARDS, then the ADULT cards (cheeky grown-up party topics, shown only with settings.adult).
 * Card ids are indices into CARDS; the deck is bundled in the client so views only ever carry an id.
 */
export interface Card {
  w: string;
  f: string[];
}

const FAMILY_RAW = `
pizza: cheese, pepperoni, slice, Italian, crust
banana: yellow, peel, monkey, fruit, split
chocolate: sweet, cocoa, candy, brown, bar
popcorn: movie, kernels, butter, microwave, snack
spaghetti: pasta, noodles, sauce, meatballs, Italian
hamburger: bun, patty, beef, fries, cheese
pancake: syrup, breakfast, flip, batter, stack
ice cream: cone, scoop, cold, vanilla, dessert
sandwich: bread, ham, lunch, slices, filling
watermelon: seeds, summer, green, juicy, slice
pumpkin: Halloween, orange, pie, carve, lantern
honey: bee, sweet, hive, sticky, bear
cookie: chip, oven, dough, milk, bake
soup: bowl, spoon, hot, broth, tomato
salad: lettuce, greens, healthy, dressing, bowl
coffee: caffeine, morning, mug, bean, espresso
tea: cup, leaves, kettle, hot, bag
cheese: mouse, cheddar, dairy, milk, melted
egg: chicken, yolk, shell, breakfast, scrambled
bread: toast, loaf, bake, slice, butter
lemon: sour, yellow, juice, citrus, squeeze
strawberry: red, jam, seeds, fruit, shortcake
cupcake: frosting, muffin, birthday, sprinkles, small
doughnut: hole, glaze, sprinkles, ring, bakery
taco: Mexican, shell, Tuesday, tortilla, salsa
sushi: rice, raw, fish, Japan, chopsticks
french fries: potato, ketchup, salty, fast food, chips
pretzel: knot, salty, twisted, baked, snack
marshmallow: roast, campfire, fluffy, white, squishy
jelly: jam, peanut butter, wobbly, toast, grape
lollipop: stick, candy, sucker, sweet, lick
cereal: milk, bowl, breakfast, flakes, box
peanut butter: jelly, spread, sandwich, nuts, jar
barbecue: grill, smoke, ribs, sauce, summer
waffle: syrup, iron, breakfast, square, Belgian
sausage: link, hot dog, breakfast, pork, sizzle
avocado: guacamole, green, toast, pit, fruit
popsicle: frozen, stick, summer, ice, flavor
milkshake: straw, blend, ice cream, thick, diner
elephant: trunk, big, gray, tusk, Africa
giraffe: neck, tall, spots, Africa, zoo
penguin: Antarctica, waddle, ice, tuxedo, bird
kangaroo: pouch, hop, Australia, joey, jump
dolphin: ocean, flipper, smart, porpoise, swim
octopus: tentacles, eight, ink, sea, arms
owl: night, hoot, wise, bird, feathers
butterfly: caterpillar, wings, flutter, insect, colorful
spider: web, eight legs, arachnid, creepy, tarantula
snake: slither, hiss, venom, reptile, scales
shark: fin, ocean, teeth, fish, bite
bat: cave, wings, night, vampire, flying
gorilla: ape, jungle, banana, strong, chest
camel: hump, desert, sand, Sahara, ride
turtle: shell, slow, reptile, tortoise, swim
frog: pond, hop, croak, tadpole, green
bee: honey, sting, hive, buzz, wasp
ant: colony, tiny, insect, picnic, queen
crab: pinch, claw, beach, sideways, shell
horse: gallop, saddle, mane, ride, stable
cow: milk, moo, farm, udder, barn
pig: oink, bacon, mud, farm, snout
duck: quack, pond, waddle, feathers, bread
rabbit: hop, carrot, ears, bunny, Easter
squirrel: nut, acorn, tree, bushy, tail
hedgehog: spikes, prickly, spiny, small, garden
panda: bamboo, black, white, China, bear
lion: king, mane, roar, jungle, pride
tiger: stripes, orange, jungle, cat, roar
zebra: stripes, black, white, Africa, horse
chameleon: color, lizard, change, camouflage, tongue
flamingo: pink, leg, bird, one, Florida
peacock: feathers, tail, colorful, bird, display
seal: ocean, clap, flipper, balance, arctic
whale: ocean, huge, blue, spout, mammal
snail: slow, shell, slime, garden, trail
jellyfish: sting, ocean, tentacles, transparent, float
parrot: pirate, talk, colorful, bird, repeat
umbrella: rain, open, handle, wet, shelter
toothbrush: teeth, bristles, paste, brush, mouth
pillow: bed, sleep, soft, feathers, head
mirror: reflection, glass, face, look, bathroom
candle: wax, flame, wick, birthday, light
scissors: cut, paper, blades, snip, hair
broom: sweep, witch, floor, dust, handle
ladder: climb, rungs, steps, tall, roof
backpack: school, straps, carry, books, bag
wallet: money, cards, pocket, leather, cash
clock: time, tick, hands, hour, wall
lamp: light, bulb, shade, desk, switch
blanket: bed, warm, cover, cozy, wool
bucket: water, pail, handle, sand, pour
envelope: letter, stamp, mail, seal, paper
flashlight: torch, battery, beam, dark, light
key: lock, door, open, metal, ring
magnet: stick, metal, fridge, attract, north
microwave: oven, heat, popcorn, kitchen, beep
refrigerator: cold, fridge, food, freezer, kitchen
vacuum: clean, carpet, suck, dust, cleaner
hammer: nail, tool, hit, wood, smash
suitcase: travel, luggage, pack, trip, wheels
sunglasses: sun, shades, eyes, cool, summer
calendar: date, month, year, days, wall
battery: power, charge, AA, energy, remote
balloon: air, helium, pop, float, birthday
kite: string, wind, fly, sky, tail
trampoline: bounce, jump, springs, backyard, net
piano: keys, black, white, music, grand
guitar: strings, strum, rock, pick, acoustic
drum: beat, sticks, bang, rhythm, band
telescope: stars, lens, space, look, moon
camera: photo, picture, lens, flash, click
headphones: music, ears, listen, wireless, song
passport: travel, country, stamp, airport, ID
treasure chest: pirate, gold, coins, buried, map
hourglass: sand, time, glass, minutes, flip
compass: north, direction, needle, navigate, map
skateboard: wheels, ramp, trick, deck, ride
bicycle: pedal, wheels, ride, helmet, chain
toaster: bread, pop, slices, kitchen, crisp
shower: wash, water, soap, bathroom, head
bathtub: bubbles, soak, water, relax, bathroom
couch: sofa, sit, living room, cushions, TV
curtain: window, drapes, close, fabric, stage
fan: cool, blades, spin, air, breeze
rug: carpet, floor, mat, woven, living room
sponge: wash, absorb, dishes, kitchen, yellow
doctor: hospital, nurse, patient, medicine, white coat
teacher: school, class, students, lesson, homework
firefighter: flames, truck, hose, rescue, ladder
pilot: plane, fly, cockpit, airline, captain
chef: cook, kitchen, restaurant, hat, food
farmer: crops, tractor, barn, field, harvest
astronaut: space, rocket, moon, suit, NASA
detective: clues, mystery, magnifying, solve, crime
pirate: ship, treasure, parrot, eye patch, sea
magician: trick, hat, rabbit, wand, abracadabra
clown: circus, nose, funny, red, makeup
dentist: teeth, drill, cavity, mouth, checkup
mailman: letters, deliver, post, stamp, package
cowboy: horse, hat, ranch, boots, rodeo
police officer: badge, arrest, law, siren, cop
lifeguard: pool, swim, rescue, beach, whistle
plumber: pipes, toilet, leak, wrench, sink
barber: haircut, scissors, shave, razor, shop
photographer: camera, pictures, lens, flash, wedding
soccer: ball, goal, kick, field, football
basketball: hoop, dribble, court, dunk, orange ball
tennis: racket, court, net, serve, ball
swimming: pool, water, lap, stroke, dive
bowling: pins, strike, alley, ball, lane
golf: club, hole, course, tee, putt
baseball: bat, pitcher, homerun, glove, diamond
boxing: gloves, ring, punch, fight, knockout
yoga: stretch, mat, pose, calm, flexible
chess: board, king, queen, pawn, checkmate
jigsaw puzzle: pieces, picture, fit, box, edges
karate: martial arts, belt, kick, chop, dojo
fishing: rod, hook, bait, lake, catch
camping: tent, fire, outdoors, sleeping bag, woods
hiking: trail, boots, mountain, walk, backpack
surfing: wave, board, ocean, beach, ride
skiing: snow, slope, poles, winter, mountain
snowman: carrot, scarf, winter, coal, frosty
rainbow: colors, storm, sky, arch, seven
volcano: lava, erupt, mountain, hot, ash
waterfall: cliff, river, falls, Niagara, cascade
desert: sand, dry, camel, hot, cactus
island: sea, palm, beach, surrounded, tropical
forest: trees, woods, leaves, wild, jungle
mountain: peak, climb, high, snow, hill
ocean: sea, waves, blue, salt, water
river: flow, water, stream, bank, bridge
cave: dark, bats, underground, rock, explore
thunder: storm, loud, lightning, rumble, clap
lightning: bolt, storm, thunder, flash, strike
tornado: twister, wind, funnel, storm, spin
snowflake: winter, cold, ice, crystal, unique
sunset: evening, sun, sky, orange, dusk
moon: night, sky, full, crescent, lunar
star: night, twinkle, sky, shine, galaxy
cloud: sky, rain, fluffy, white, weather
cactus: desert, spikes, prickly, green, plant
sunflower: yellow, seeds, tall, petals, field
airplane: fly, pilot, wings, airport, passenger
helicopter: blades, fly, rotor, chopper, hover
submarine: underwater, periscope, navy, dive, ship
train: tracks, station, locomotive, rail, conductor
bus: school, stop, passengers, driver, wheels
taxi: cab, yellow, fare, driver, ride
motorcycle: helmet, ride, engine, two wheels, biker
rocket: space, launch, blast, astronaut, fuel
sailboat: wind, mast, ship, yacht, lake
ambulance: hospital, siren, emergency, sick, rush
tractor: farm, field, big wheels, farmer, plow
roller coaster: ride, loops, park, scream, track
hot air balloon: basket, float, sky, fire, fly
escalator: stairs, moving, mall, steps, ride
elevator: lift, floor, button, up, down
castle: king, queen, tower, medieval, knight
lighthouse: beacon, coast, ship, tower, shine
pyramid: Egypt, pharaoh, desert, triangle, tomb
bridge: river, cross, over, span, tunnel
zoo: animals, cage, visit, keeper, wildlife
library: books, quiet, borrow, shelves, librarian
museum: art, exhibit, history, gallery, visit
hospital: doctor, sick, nurse, patient, emergency
airport: planes, flights, terminal, luggage, security
supermarket: groceries, aisles, cart, shopping, checkout
playground: swings, slide, kids, park, sandbox
farm: animals, barn, tractor, crops, countryside
circus: clown, tent, acrobat, tickets, elephant
carnival: games, rides, prizes, fair, cotton candy
aquarium: fish, tank, water, sharks, visit
beach: sand, sea, waves, sunbathe, shells
swimming pool: water, dive, lifeguard, splash, laps
birthday: cake, candles, present, party, age
wedding: bride, groom, ring, ceremony, marry
Christmas: December, tree, Santa, gifts, holiday
Halloween: costume, trick, spooky, pumpkin, candy
fireworks: bang, sky, July, sparkle, explode
picnic: basket, blanket, park, outdoors, sandwich
parade: march, float, street, band, celebrate
graduation: cap, gown, diploma, school, ceremony
New Year: January, midnight, resolution, countdown, party
Easter: bunny, eggs, spring, chocolate, hunt
fairy tale: once upon a time, princess, story, happily, magic
dragon: fire, wings, scales, castle, knight
unicorn: horn, horse, magical, rainbow, fantasy
mermaid: tail, sea, fish, half, ocean
robot: machine, metal, beep, artificial, android
ghost: spooky, boo, haunt, white, Halloween
wizard: magic, wand, spell, beard, hat
vampire: blood, fangs, bat, Dracula, night
zombie: undead, brains, walking, monster, apocalypse
alien: space, UFO, planet, green, extraterrestrial
superhero: cape, powers, mask, save, villain
princess: castle, crown, royal, dress, tiara
knight: armor, sword, castle, horse, medieval
giant: huge, tall, big, beanstalk, enormous
genie: lamp, wish, magic, bottle, three
snow globe: shake, glass, winter, water, souvenir
smartphone: call, screen, apps, text, pocket
laptop: computer, keyboard, screen, portable, work
television: watch, screen, channel, remote, show
video game: console, play, controller, level, joystick
internet: web, online, WiFi, connect, browser
password: secret, login, account, hack, letters
selfie: photo, phone, face, camera, yourself
emoji: smiley, face, text, icon, message
email: message, inbox, send, computer, address
printer: paper, ink, copy, document, office
headline: newspaper, news, title, top, story
drone: fly, camera, remote, propellers, unmanned
charger: phone, cable, battery, plug, power
GPS: directions, map, location, satellite, navigate
t-shirt: cotton, sleeves, wear, clothing, top
jeans: denim, pants, blue, pockets, trousers
sneakers: shoes, run, laces, sports, feet
scarf: neck, wool, winter, wrap, warm
gloves: hands, fingers, winter, pair, mittens
hat: head, cap, brim, wear, sun
belt: waist, buckle, pants, leather, hold
pajamas: bed, sleep, night, wear, comfy
raincoat: wet, jacket, yellow, waterproof, storm
costume: dress up, Halloween, wear, outfit, disguise
necklace: jewelry, chain, pendant, pearls, throat
crown: king, queen, head, gold, royal
ring: finger, jewelry, wedding, diamond, gold
slippers: feet, house, soft, bedroom, shoes
sleepover: friends, night, pajamas, pillow, party
homework: school, assignment, teacher, study, evening
exam: test, school, questions, study, grade
recess: break, playground, school, outside, kids
detention: school, punishment, stay, teacher, late
alarm clock: wake, morning, ring, snooze, bed
nap: sleep, afternoon, short, rest, tired
dream: sleep, night, imagine, bed, nightmare
laughter: giggle, funny, ha, joke, smile
whisper: quiet, secret, soft, ear, low
tickle: laugh, feather, giggle, ribs, touch
hiccup: sudden, breath, sound, cure, water
sneeze: nose, achoo, cold, tissue, allergy
yawn: tired, mouth, sleepy, open, bored
shadow: dark, sun, follow, outline, light
echo: sound, mountain, repeat, shout, bounce
secret: tell, hidden, whisper, private, keep
riddle: puzzle, answer, guess, brain, clever
treasure hunt: map, clues, find, prize, search
magic trick: illusion, hat, wand, rabbit, abracadabra
time machine: travel, past, future, device, clock
campfire: marshmallows, wood, flames, night, songs
sandcastle: beach, bucket, tide, build, shore
bubble: soap, blow, pop, round, float
confetti: paper, party, throw, colorful, celebrate
trophy: winner, cup, gold, award, first
medal: gold, award, Olympics, neck, winner
race: fast, finish, run, win, competition
tug of war: rope, pull, teams, mud, strength
hide and seek: count, find, hiding, game, ready
musical chairs: sit, stop, game, circle, song
karaoke: sing, microphone, lyrics, song, bar
orchestra: conductor, instruments, violin, concert, symphony
choir: sing, church, voices, group, harmony
violin: bow, strings, fiddle, orchestra, music
trumpet: horn, blow, brass, jazz, loud
dance floor: party, move, music, disco, groove
ballet: dance, tutu, toes, stage, graceful
magnifying glass: detective, zoom, lens, look, bigger
dictionary: words, meaning, book, definition, alphabet
globe: world, map, spin, round, countries
`;

const ADULT_RAW = `
hangover: headache, morning, drunk, regret, drinking
tequila: shot, lime, salt, Mexico, margarita
blind date: stranger, set up, dinner, meet, romance
wingman: friend, bar, help, pick up, single
pickup line: flirt, cheesy, bar, smooth, hello
skinny dipping: naked, swim, nude, lake, night
beer pong: cups, ball, party, drinking, table
designated driver: sober, car, wheel, drunk, ride
last call: bar, closing, drink, bartender, final
nightclub: dance, bouncer, DJ, drinks, VIP
bouncer: door, club, ID, big, kick out
cocktail: drink, bar, shaker, umbrella, mix
bartender: bar, drinks, pour, tips, mix
champagne: bubbles, cork, toast, celebrate, pop
margarita: tequila, salt, glass, lime, frozen
bachelorette party: bride, wedding, girls, night out, sash
bachelor party: groom, wedding, last night, friends, Vegas
Las Vegas: casino, gambling, strip, desert, slot
ex: past, relationship, dumped, old flame, breakup
rebound: breakup, after, new, fling, heartbroken
romance novel: love, steamy, book, cover, reading
kiss: lips, smooch, love, peck, mouth
make out: kiss, couple, teenagers, passionate, lips
hot tub: bubbles, jets, warm, soak, steamy
spin the bottle: kiss, circle, game, party, teenagers
truth or dare: game, secret, challenge, party, honest
drunk text: phone, night, regret, message, ex
dating app: swipe, profile, match, phone, singles
swipe right: dating, like, app, match, profile
ghosting: disappear, stop replying, dating, ignore, text
honeymoon: wedding, newlyweds, trip, married, vacation
one-night stand: stranger, fling, casual, hookup, morning
walk of shame: morning, last night, clothes, home, embarrassing
afterparty: late, club, event, continue, celebrate
happy hour: bar, discount, drinks, evening, after work
whiskey: bourbon, glass, ice, barrel, strong
cigar: smoke, tobacco, Cuban, rich, puff
casino: gambling, chips, slots, cards, Vegas
poker: cards, bluff, chips, bet, Texas
slot machine: casino, lever, jackpot, spin, coins
roulette: wheel, casino, red, black, spin
lap dance: club, private, dancing, seat, tip
massage: oil, relax, back, spa, rub
perfume: scent, smell, bottle, spray, fragrance
tattoo: ink, needle, skin, design, permanent
love bite: neck, hickey, mark, kiss, vampire
strip tease: dance, clothes, remove, music, slowly
lingerie: underwear, lace, bedroom, silk, Valentine
Valentine's Day: February, hearts, roses, lovers, chocolates
mid-life crisis: sports car, forties, change, aging, panic
sugar daddy: rich, older, spoils, money, gifts
gold digger: money, marry, rich, greedy, spouse
affair: cheating, secret, married, lover, scandal
divorce: marriage, split, lawyer, papers, separate
prenup: marriage, contract, money, wedding, lawyer
cuddle: hug, couch, snuggle, close, couple
midnight snack: fridge, late, hungry, kitchen, bed
sommelier: wine, expert, restaurant, taste, cellar
wine tasting: vineyard, glasses, sip, swirl, grapes
bottomless brunch: mimosas, unlimited, weekend, eggs, drinks
dive bar: cheap, grungy, drinks, local, neighborhood
shots: tequila, glass, drink, quick, party
karaoke night: sing, drunk, microphone, bar, bad
designer handbag: expensive, fashion, luxury, purse, brand
hot sauce: spicy, burn, bottle, chili, wings
catfish: fake, online, dating, profile, pretending
situationship: undefined, dating, complicated, relationship, label
friend zone: crush, only, platonic, rejected, buddy
pillow talk: bed, whisper, after, couple, night
`;

function parse(raw: string): Card[] {
  return raw
    .trim()
    .split('\n')
    .map((line) => {
      const i = line.indexOf(':');
      return { w: line.slice(0, i).trim(), f: line.slice(i + 1).split(',').map((x) => x.trim()) };
    });
}

export const FAMILY: Card[] = parse(FAMILY_RAW);
export const ADULT: Card[] = parse(ADULT_RAW);
export const FAMILY_COUNT = FAMILY.length;
export const ADULT_COUNT = ADULT.length;
/** Every card; ids 0..FAMILY_COUNT-1 are family, the rest adult. */
export const CARDS: Card[] = [...FAMILY, ...ADULT];
