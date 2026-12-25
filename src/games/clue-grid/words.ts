/**
 * Clue Grid word list (original): concrete nouns for the 5x5 map, each with a hand-made list of association tags
 * (related clue words). Bot navigators pick clues from these tags; bot diggers rank cards by them.
 * Format: one entry per line, `word: tag tag tag ...` (lowercase, single words); a `# tag tag` line adds group tags
 * to the words below it. Words are shown in capitals.
 */

import { LINKS } from './links';

const FAMILY = `
# animal
dog: pet bark bone tail puppy fur walk leash animal loyal
cat: pet purr fur tail whisker kitten mouse animal claw
horse: ride farm saddle gallop hoof race tail animal mane
cow: farm milk moo cheese grass beef animal spot
pig: farm mud pink oink bacon tail animal
sheep: farm wool white fluffy flock animal sleep
goat: farm horn beard cheese climb animal milk
hen: farm egg bird feather nest chick
duck: pond bird swim feather quack water beak
rabbit: hop ear carrot pet fur bunny magic fast
mouse: small cheese squeak tail computer click pet
# animal wild
lion: king roar mane cat jungle wild zoo gold
tiger: stripe cat jungle wild roar orange zoo
bear: fur honey forest wild hug teddy brown cave sleep
wolf: howl moon forest pack wild gray tooth
fox: sly orange forest tail wild clever
deer: forest antler horn wild brown fast
elephant: trunk big gray zoo memory ear tusk heavy
giraffe: neck tall spot zoo yellow africa
zebra: stripe black white horse zoo africa
monkey: banana jungle climb tail zoo funny tree
kangaroo: hop jump pouch australia tail
camel: desert hump sand ride thirsty
snake: hiss poison bite long slither scale
frog: green jump hop pond prince swamp croak
turtle: shell slow green sea swim old
# animal bird
owl: bird night wise feather hoot tree eye
eagle: bird fly feather sharp sky claw beak
parrot: bird talk feather green pirate color
penguin: bird ice cold snow swim black white tuxedo
swan: bird white lake neck feather swim grace
crow: bird black feather scare corn
bat: night fly wing cave dark vampire baseball hit
# animal bug
bee: honey sting buzz insect yellow flower hive bug
ant: insect small tiny bug colony hill picnic
spider: web leg insect bug scary silk
butterfly: wing insect flower color garden fly bug
snail: slow shell slime garden
worm: dirt garden fishing bait apple soil
# animal sea
crab: sea beach shell claw red sand sideways
octopus: sea ocean arm ink tentacle swim
shark: sea ocean fin tooth bite fish swim danger
whale: sea ocean big giant swim blue tail
dolphin: sea ocean swim smart jump fin
jellyfish: sea ocean sting wobble float
seal: sea ice swim clap fish whisker
# animal
panda: bamboo black white bear zoo china
koala: tree australia gray sleep
hippo: river water big mud africa heavy
crocodile: river swamp tooth bite green tail scale
unicorn: horn magic horse myth rainbow white
dragon: fire myth wing tail scale castle knight fly
dinosaur: fossil bone old giant tail extinct museum
squirrel: nut tree tail climb forest
hedgehog: spike garden small hibernate
lobster: sea claw red shell dinner
starfish: sea beach star arm
peacock: feather tail color bird proud
flamingo: pink bird leg lake
# fruit food
apple: fruit red tree pie green juice
banana: fruit yellow monkey peel split
orange: fruit juice color citrus round
lemon: fruit yellow sour citrus juice
grape: fruit purple vine wine juice
cherry: fruit red tree pie stone
strawberry: fruit red berry sweet jam
pineapple: fruit tropical juice spike yellow
watermelon: fruit green red seed summer juice
peach: fruit fuzzy pie orange stone
coconut: fruit tropical palm island shell milk
pear: fruit green tree juice
# vegetable food
carrot: vegetable orange rabbit root crunch
potato: vegetable root chip fries mash
tomato: vegetable red sauce salad ketchup
onion: vegetable layer cry soup
corn: vegetable yellow farm pop cob
pumpkin: vegetable orange halloween pie seed carriage
mushroom: forest fungus pizza soup
pepper: spice hot red green salt
# food
bread: bake toast sandwich loaf wheat breakfast
cheese: milk mouse pizza yellow sandwich hole
egg: breakfast shell chicken yolk nest
butter: milk toast spread yellow bake
honey: bee sweet sticky gold yellow
sugar: sweet cake candy white sticky
salt: sea white pepper spice
pizza: cheese slice italy dinner tomato round
pasta: italy dinner sauce noodle
soup: bowl spoon hot dinner
cake: birthday sweet bake candle party slice
cookie: sweet bake chocolate jar crunch
candy: sweet sugar halloween wrapper
chocolate: sweet brown bar candy cocoa
popcorn: movie corn snack butter pop
sandwich: bread lunch cheese picnic slice
pancake: breakfast flat syrup flip
icecream: cold sweet summer cone scoop
jam: fruit sweet toast jar sticky
noodle: pasta soup long bowl
cereal: breakfast bowl milk spoon
pie: bake apple slice dessert crust
# drink
milk: cow white drink cereal glass
juice: drink fruit orange glass
coffee: drink cup morning hot bean
tea: drink cup hot leaf kettle
water: drink wet river sea rain glass
soda: drink fizz bubble bottle sweet
# kitchen
cup: drink tea coffee handle mug
spoon: soup eat cereal metal stir
fork: eat dinner metal sharp
knife: cut sharp kitchen metal blade
plate: dinner round kitchen dish
bowl: soup cereal round kitchen
pot: cook kitchen soup plant metal
pan: cook fry kitchen metal flat
oven: bake hot kitchen cook cake
fridge: cold kitchen milk ice
kettle: tea boil hot water kitchen
toaster: bread toast kitchen hot pop
# house furniture
table: furniture dinner leg wood
chair: furniture sit leg wood seat
sofa: furniture sit soft living couch
bed: sleep furniture pillow blanket night dream
pillow: sleep soft bed fight feather
blanket: sleep warm soft bed picnic
# house
lamp: light bulb night desk
candle: light wax fire birthday flame
clock: time tick alarm hand wall
mirror: glass reflect face wall magic
window: glass house view open
door: house open knock key lock handle
key: lock door open metal piano
roof: house top rain tile
wall: brick house paint stone
stairs: climb up step house
# bathroom house
bath: water wash soap bubble tub
shower: water wash rain soap
soap: wash bubble clean bath
towel: dry bath beach soft
toothbrush: teeth clean bathroom brush
#
brush: paint hair clean bristle
comb: hair tooth tidy
broom: sweep clean witch fly stick
bucket: water sand beach pail
basket: picnic wicker carry egg
box: square cardboard gift pack
bag: carry shop pack paper
bottle: glass drink water message cap
jar: glass jam cookie lid
umbrella: rain wet open handle
ladder: climb step tall up
rope: tie knot climb long
chain: metal link lock bike
# tool
hammer: tool nail hit build metal
nail: hammer metal sharp finger tool
saw: tool cut wood sharp
drill: tool hole spin
screw: tool metal turn
shovel: dig dirt tool snow sand garden
axe: chop wood tool sharp tree
scissors: cut sharp paper
glue: sticky paper craft
# sew
needle: sew sharp thread pin
thread: sew needle string
button: shirt sew round press
zipper: jacket close pull
#
magnet: metal pull fridge north science
# electric
battery: power electric charge phone
bulb: light electric idea lamp glass
wire: electric metal cable
# machine electric
robot: machine metal future computer arm
computer: screen keyboard mouse internet work
phone: call ring screen talk
camera: photo picture flash lens
television: screen watch show channel
radio: music sound news song
# music instrument
piano: music key instrument black white
guitar: music string instrument rock band
drum: music beat loud band instrument stick
violin: music string instrument bow
trumpet: music loud brass instrument
flute: music instrument blow
harp: music string angel instrument
# music sound
bell: ring sound church school loud
whistle: blow sound referee loud
microphone: sing sound stage voice
headphones: music ear sound listen
# sport game
ball: round sport game play kick throw bounce
football: sport ball kick goal team
basketball: sport ball hoop team bounce
tennis: sport ball racket net court
golf: sport ball club hole green
skate: ice wheel board slide
ski: snow mountain slope winter
sled: snow winter slide hill
# toy
bicycle: wheel ride pedal bike
helmet: head safe bike hard
kite: fly wind string sky
balloon: party air float pop
# game toy
puzzle: piece game solve
dice: game roll number cube
card: game deck play birthday
chess: game board king queen knight
doll: toy play girl house
teddy: toy bear soft hug
yoyo: toy string spin
# prize
trophy: win gold prize cup
medal: win gold prize sport
# royal castle
crown: king queen gold jewel royal head
throne: king queen sit royal gold
castle: king queen tower knight wall
tower: tall castle stone clock
# castle medieval
knight: armor sword horse castle chess
sword: sharp blade knight fight metal
shield: protect knight armor metal
armor: metal knight protect
arrow: bow shoot sharp point
bow: arrow shoot ribbon violin
cannon: pirate ship boom fire
#
flag: country pole wave color
# adventure
map: treasure travel road find island
compass: north direction map travel
treasure: gold pirate chest map jewel island
# adventure sea
pirate: ship treasure sea parrot island captain
ship: sea sail captain boat water
boat: water sail sea river row
anchor: ship sea heavy metal
sail: wind boat ship white
# nature
island: sea beach palm treasure sand
beach: sand sea summer sun wave
wave: sea water surf hand beach
river: water flow fish bridge boat
lake: water swim boat fish
pond: water frog duck fish
waterfall: water river fall rock
bridge: river cross road
# nature
mountain: tall rock climb snow peak
volcano: fire lava mountain hot erupt
cave: dark rock bat hole bear
desert: sand hot camel dry sun
# nature
forest: tree wood green wild
jungle: tree green wild monkey tiger
tree: wood leaf green forest branch
leaf: tree green autumn fall plant
flower: garden petal smell rose spring bee
rose: flower red thorn love smell
sunflower: flower yellow sun seed tall
grass: green lawn garden cow
cactus: desert spike plant dry
seed: plant grow garden small
#
rock: stone hard mountain heavy
# treasure rich
diamond: jewel ring shine hard expensive
gold: metal shine rich yellow coin
coin: money metal round gold
money: rich bank coin buy
bank: money safe vault
wallet: money pocket card
ring: jewel gold finger wedding circle
necklace: jewel neck chain gold
# sky
sun: hot light day yellow summer sky star
moon: night sky round space star
star: night sky shine space bright
# space
planet: space round orbit sky
rocket: space fly fast launch
astronaut: space moon rocket helmet
alien: space green planet strange
# weather
cloud: sky white rain fluffy weather
rain: wet water cloud weather storm
snow: cold white winter ice flake
ice: cold frozen water slippery winter
rainbow: color sky rain arch
storm: thunder rain wind weather dark
lightning: storm flash electric sky bolt
wind: air blow weather kite storm
#
fire: hot flame burn red smoke
smoke: fire gray chimney cloud
# transport vehicle travel
car: drive road wheel engine fast
bus: drive school road wheel stop
train: track station travel fast whistle
plane: fly sky wing airport travel
helicopter: fly spin sky rescue
truck: drive road wheel big heavy
tractor: farm wheel field
taxi: car yellow city drive
ambulance: hospital siren rescue
# travel
road: car drive travel street
tunnel: dark underground train road
airport: plane travel flight ticket
station: train bus ticket platform
# place
city: town street building busy
farm: cow pig field barn tractor
barn: farm red hay cow
house: home roof door window
tent: camp sleep outdoor
school: teacher class learn book bus
hospital: doctor nurse sick medicine
library: book read quiet shelf
museum: art history old dinosaur
zoo: animal lion cage monkey
circus: clown tent juggle acrobat
park: grass tree bench play
garden: flower plant grass grow
church: bell wedding tower
# job person
doctor: hospital nurse medicine sick
nurse: hospital doctor care
teacher: school class learn
chef: cook kitchen hat food
farmer: farm cow field tractor
clown: circus funny nose red
# fantasy magic
wizard: magic spell hat wand beard
witch: magic broom hat spell halloween
# halloween spooky
ghost: halloween scary white haunt sheet
vampire: night bite blood halloween bat
mummy: egypt halloween wrap tomb
skeleton: bone halloween scary
# fantasy
angel: wing halo heaven white
mermaid: sea tail swim myth fish
giant: big tall huge myth
fairy: wing magic tiny wand
# paper
book: read page story paper library
pen: write ink paper
pencil: write draw paper lead
paper: write sheet white page
letter: write mail envelope alphabet
stamp: mail letter post
newspaper: read news paper
notebook: write paper page school
# art
crayon: draw color wax kid
paint: color brush art wall
picture: art frame photo wall
photo: camera picture frame memory
#
glasses: eye see read lens
# clothes wear
hat: head wear sun cap
cap: head hat bottle sport
coat: warm winter wear jacket
scarf: neck warm winter wool
glove: hand warm winter
sock: foot wear wool pair
shoe: foot wear lace walk pair
boot: foot snow rain wear
shirt: wear button sleeve
dress: wear party girl
jacket: wear warm zipper coat
pocket: jacket money pants
belt: pants waist leather
tie: neck shirt knot suit
#
mask: face hide party halloween
wig: hair head fake
# travel
backpack: school carry bag hike
suitcase: travel pack bag trip
ticket: train movie plane show
passport: travel country photo airport
# body
tooth: mouth bite white dentist
hand: finger wave arm glove
foot: leg toe shoe walk
eye: see look face blue
nose: smell face sneeze
ear: hear listen face sound
heart: love red beat body
brain: think smart head
bone: skeleton dog white body
hair: head comb brush wig
beard: face hair chin wizard
#
snowman: snow winter carrot cold
# party celebrate
present: gift birthday box party
gift: present box party birthday
party: birthday cake balloon fun dance
birthday: cake candle party gift
wedding: ring bride cake church
#
holiday: trip beach summer travel
# outdoor
picnic: basket blanket park sandwich
campfire: fire camp night marshmallow
marshmallow: sweet campfire white soft
# light
lantern: light camp night
torch: light fire dark
flashlight: light dark battery
# science
telescope: star space lens look
microscope: small lab lens science
#
globe: world map round earth
calendar: date day month year
alarm: clock wake loud morning
# ancient
pillar: stone column temple
pyramid: egypt desert triangle stone tomb
temple: stone old pillar
statue: stone art museum
fountain: water park coin
# park
bench: park sit wood
swing: park play rope
slide: park play down
# beach
sandcastle: beach sand bucket
shell: beach sea snail turtle
pearl: sea white jewel shell
# fishing
net: fish catch tennis
fishing: fish rod boat lake
rod: fishing stick metal
hook: fishing pirate sharp
# bird
nest: bird egg tree
feather: bird light soft pillow
wing: bird fly plane angel
horn: unicorn goat car loud
tail: dog cat fish monkey
claw: crab cat bear sharp
web: spider internet silk
hive: bee honey insect
# nature disaster
lava: volcano hot fire red
earthquake: shake ground disaster
tornado: wind storm spin
# cold
iceberg: ice sea cold ship
snowflake: snow winter cold white
# summer
sunglasses: sun summer eye
sunscreen: sun beach summer
#
fan: wind cool spin summer
heater: warm winter hot
chimney: smoke house roof
fireplace: fire warm house winter
`;

/** Cheeky grown-up words (only with settings.adult). Mild and silly. */
const ADULT = `
hangover: party drink morning headache
bikini: beach summer swim wear
kiss: lips love date
flirt: date wink love
champagne: drink party bubble celebrate
cocktail: drink party bar glass
beer: drink party bar foam
wine: drink grape glass red
casino: money gamble card dice
lipstick: lips red makeup kiss
date: love dinner romance
hottub: bubble water hot party
underwear: wear pants clothes
nudist: naked beach sun
massage: relax oil hand
handcuffs: police lock chain metal
diet: food weight gym
fart: smell noise wind
burp: noise drink rude
selfie: phone camera photo face
divorce: wedding lawyer ring
honeymoon: wedding travel romance
cleavage: dress top low
bachelor: party wedding single
tequila: drink party shot
flask: drink pocket metal
spank: hand naughty bottom
skinnydip: swim naked night lake
toyboy: young date romance
hickey: kiss neck mark
`;

export interface WordEntry {
  /** Display word (capitals). */
  word: string;
  /** Association tags (lowercase). */
  tags: string[];
  adult: boolean;
}

function parse(src: string, adult: boolean, into: Map<string, WordEntry>): void {
  let group: string[] = [];
  for (const line of src.split('\n')) {
    // `# tag tag`: group tags added to every following word (until the next `#` line).
    if (line.startsWith('#')) {
      group = line.slice(1).trim().split(/\s+/).filter(Boolean);
      continue;
    }
    const m = /^\s*([a-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const w = m[1]!.toUpperCase();
    const tags = [...m[2]!.split(/\s+/), ...group].filter((t) => /^[a-z]+$/.test(t) && t.toUpperCase() !== w);
    const prev = into.get(w);
    // A word listed twice merges its tags (keeps the table easy to extend).
    if (prev) for (const t of tags) prev.tags.includes(t) || prev.tags.push(t);
    else into.set(w, { word: w, tags: Array.from(new Set(tags)), adult });
  }
}

const table = new Map<string, WordEntry>();
parse(FAMILY, false, table);
parse(ADULT, true, table);

/** The broader links: `clue: word word ...`. Words that are not in the list are skipped. */
for (const line of LINKS.split('\n')) {
  const m = /^([a-z]+): (.+)$/.exec(line);
  if (!m) continue;
  for (const w of m[2]!.split(' ')) {
    const e = table.get(w.toUpperCase());
    if (e && w !== m[1] && !e.tags.includes(m[1]!)) e.tags.push(m[1]!);
  }
}

/** All entries: family words first, then the adult ones. Index = word id used in the game state. */
export const ENTRIES: readonly WordEntry[] = Array.from(table.values());
export const FAMILY_IDS: readonly number[] = ENTRIES.map((e, i) => (e.adult ? -1 : i)).filter((i) => i >= 0);
export const ADULT_IDS: readonly number[] = ENTRIES.map((e, i) => (e.adult ? i : -1)).filter((i) => i >= 0);
export const WORD_ID = new Map<string, number>(ENTRIES.map((e, i) => [e.word, i]));
