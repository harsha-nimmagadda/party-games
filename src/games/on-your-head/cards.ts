/**
 * The cards of On Your Head, one list per deck. Written for this game. Every card must be easy to describe or act out for
 * a whole room in a few seconds, and no card may appear twice, not even in two decks (tests check that).
 */
const split = (s: string): string[] => s.split(',').map((x) => x.trim()).filter(Boolean);

export const ANIMALS = split(`
  cat, dog, goldfish, cow, pig, horse, duck, frog, snake, lion, monkey, elephant, rabbit, bee, spider, mouse, owl, turtle, sheep, chicken,
  polar bear, giraffe, kangaroo, penguin, octopus, crocodile, zebra, camel, dolphin, shark, butterfly, peacock, squirrel, hedgehog, flamingo, gorilla,
  parrot, jellyfish, snail, bat, koala, otter, beaver, skunk, moose, goat, donkey, llama, ostrich, turkey, swan, pelican, woodpecker, eagle, seagull,
  pigeon, rhino, hippo, cheetah, tiger, panda, fox, wolf, raccoon, hamster, guinea pig, mole, porcupine, armadillo, sloth, anteater, chameleon, lizard,
  tadpole, lobster, crab, starfish, seahorse, walrus, seal, whale, swordfish, electric eel, clownfish, ladybird, ant, caterpillar, dragonfly, mosquito,
  grasshopper, firefly, scorpion, worm, bull, rooster, puppy, kitten, meerkat, platypus, chimpanzee`);

export const FOOD = split(`
  pizza, apple, banana, ice cream, fried egg, bread, cheese, carrot, cookie, hot dog, burger, milk, orange juice, grapes, tomato soup, popcorn, sandwich,
  strawberry, lemon, apple pie, spaghetti, pancake, taco, sushi, watermelon, pineapple, donut, cupcake, broccoli, french fries, lollipop, cereal,
  pretzel, corn on the cob, milkshake, toast, peanut butter, avocado, mushroom, chili pepper, chocolate, honey, ketchup, mustard, pickle, onion, garlic,
  potato, pumpkin, coconut, mango, kiwi, cherry, peach, pear, blueberry, raspberry, waffle, croissant, bagel, muffin, brownie, cheesecake, jelly, yogurt,
  butter, salad, rice, noodles, dumpling, curry, burrito, nachos, meatball, sausage, bacon, steak, fish fingers, lasagna, omelette, kebab, popsicle,
  marshmallow, gummy bears, cotton candy, bubble gum, hot chocolate, lemonade, tea, coffee, smoothie, olive, cucumber, lettuce, peas, maple syrup,
  gingerbread, fortune cookie, sprinkles, baked beans`);

export const JOBS = split(`
  doctor, teacher, chef, farmer, police officer, firefighter, nurse, singer, artist, baker, dentist, house painter, waiter, builder, bus driver,
  magician, lifeguard, plumber, scientist, photographer, mail carrier, hairdresser, judge, librarian, zookeeper, referee, cashier, gardener, mechanic,
  ballet dancer, surgeon, tour guide, vet, lawyer, actor, film director, news reader, weather presenter, drummer, guitarist, orchestra conductor, DJ,
  comedian, juggler, stunt double, lion tamer, trapeze artist, fashion model, tailor, shoemaker, florist, butcher, fisherman, beekeeper, shepherd,
  cheese maker, pizza delivery rider, taxi driver, train driver, flight attendant, air traffic controller, window cleaner, chimney sweep,
  garbage collector, electrician, carpenter, bricklayer, crane operator, architect, locksmith, security guard, bodyguard, soldier, diver, park ranger,
  mountain guide, ski instructor, football coach, yoga teacher, babysitter, dog walker, school principal, crossing guard, translator, accountant,
  game designer, programmer, inventor, astronomer, archaeologist, marine biologist, museum guide, wedding planner, auctioneer, clockmaker,
  glass blower, makeup artist, tattoo artist, toy maker, shop assistant`);

export const SPORTS = split(`
  football, basketball, tennis, golf, baseball, skipping rope, boxing, running race, chess, frisbee, bowling, darts, hula hoop, surfing, skiing, karate,
  archery, volleyball, ice hockey, gymnastics, wrestling, rowing, diving board, trampoline, marathon, table tennis, hide and seek, tug of war, cartwheel,
  sumo, scuba diving, rock climbing, ice skating, rugby, cricket, badminton, squash, handball, water polo, swimming, snorkeling, sailing, kayaking,
  white water rafting, windsurfing, water skiing, snowboarding, bobsled, curling, figure skating, fencing, judo, kickboxing, weightlifting, push-ups,
  star jumps, high jump, long jump, pole vault, hurdles, relay race, javelin, discus, hammer throw, horse racing, show jumping, cycling, dodgeball,
  arm wrestling, leapfrog, hopscotch, egg and spoon race, sack race, three-legged race, penalty kick, slam dunk, hole in one, home run, goalkeeper,
  cheerleading, yoga, skateboarding, parkour, bungee jumping, skydiving, pool, air hockey, pinball, dominoes, checkers, jigsaw puzzle, rolling dice,
  marbles, playing cards, mini golf, hiking, orienteering, fishing, medal ceremony, warm-up, red card`);

export const MOVIES = split(`
  talking cars, a pirate adventure, a space battle, a haunted house, a high school musical, a heist on a train, a dinosaur park, a shark in the bay,
  a robot falls in love, a wizard school, toys come alive, a giant monster in the city, a cooking contest, a road trip gone wrong, a dog saves the day,
  stuck in a time loop, a silly bank robbery, a mountain rescue, a team of underdogs, a fairy tale ball, a detective in the rain, a lost fish goes home,
  a snowy holiday romance, a car chase, a zombie outbreak, escape from an island, a wedding disaster, how a hero got powers, a school talent show,
  a jungle expedition, a haunted doll, a samurai duel, a traitor on the spaceship, trouble on the farm, a runaway circus, a treasure map,
  a mermaid on land, home alone with burglars, a magical toy shop, swapped bodies, a talking donkey, a dragon and its rider, a princess who fights,
  a genie with three wishes, a bear visits the city, an invisible man, a mummy wakes up, a vampire goes to school, a ghost looking for friends,
  a giant ape, aliens land in the garden, the last day on Earth, a trip to the moon, shrunk to the size of an ant, a museum at night, a jury argues,
  twins meet at camp, a dance competition, a boxer trains hard, a race around the world, a horse nobody can ride, a balloon house, a rat who cooks,
  a snowman who sings, a lion becomes king, a wooden boy, a spy with gadgets, a secret agent family, a prison break, a wild west showdown,
  a train in the snow, a sinking ship, a stormy sea voyage, a plane with no pilot, a submarine hunt, a knight on a quest, a sword in the stone,
  a ring nobody should wear, a witch with a red apple, a cursed necklace, a beast with a kind heart, a girl falls down a hole, a flying nanny,
  a chocolate factory, a mouse detective, a chicken escape plan, a penguin who dances, a superhero team-up, a villain with a cat, a mad inventor,
  the chosen one, a boy raised by wolves, a letter in a bottle, a band gets famous, a rainy love story, the big game, a robot butler,
  a computer takes over, a monster under the bed, a kidnapped birthday cake`);

export const POWERS = split(`
  flying, invisibility, super strength, reading minds, time travel, teleporting, shape shifting, talking to animals, super speed, x-ray vision, freezing touch,
  controlling the weather, breathing underwater, growing giant, shrinking, walking through walls, super hearing, healing others, controlling fire,
  super bouncing, laser eyes, stretchy arms, climbing walls, stopping time, never getting tired, making plants grow, turning things to gold,
  glowing in the dark, throwing lightning, moving things by thought, super jumping, making copies of yourself, always finding lost keys, never needing sleep,
  speaking every language, perfect memory, seeing the future, controlling gravity, magnet hands, making anything delicious, unbreakable skin,
  spitting fire, turning into water, turning into smoke, super smell, night vision, eyes in the back of your head, super long tongue, turning to stone,
  growing wings, growing a tail, extra arms, super sneeze, super scream, ice breath, spinning like a tornado, making earthquakes, parting the sea,
  riding a rainbow, making it snow, controlling shadows, blinding light, force field, sticky fingers, shooting webs, sharp claws, rocket feet,
  spring legs, elastic neck, hypnosis, mind control, swapping bodies, making people dance, making people laugh, making people tell the truth,
  always being lucky, never being late, instant cleaning, opening any lock, fixing anything, drawings that come alive, talking to ghosts,
  talking to machines, commanding insects, calling a dragon, disguising as anyone, becoming a giant hamster, living forever, turning back the clock,
  rewinding five seconds, skipping Mondays, endless pockets, bottomless stomach, walking on water, walking on clouds, sleeping while standing, pausing the TV by blinking,
  charging phones by hand, smelling lies, growing a beard instantly`);

export const PARTY = split(`
  balloons, birthday candles, party hat, confetti, piñata, goodie bag, karaoke, dance floor, disco ball, pizza boxes, a surprise guest, musical chairs,
  pass the parcel, a playlist, loud music, a photo booth, limbo, a conga line, a cake with sparklers, the last slice of cake, a very long story,
  a group selfie, fancy dress, a costume contest, the snack table, Grandpa dancing, an awkward toast, a party popper, streamers, a bouncy castle,
  a barbecue, charades, a speech nobody asked for, fighting over the music, dancing in the kitchen, a surprise party, singing happy birthday, blowing out candles,
  making a wish, unwrapping a present, a present nobody wants, wrapping paper, a birthday card, an invitation, the doorbell rings, arriving too early,
  arriving too late, the last one to leave, saying goodbye for an hour, spilling juice on the carpet, a broken vase, a popped balloon, a dance battle,
  air guitar, the robot dance, the chicken dance, moonwalking, breakdancing, doing the splits, a slow dance, shy people in the corner, kids under the table,
  a dog eating the cake, face painting, balloon animals, a puppet show, a fire pit, toasting marshmallows, fairy lights, paper lanterns, fireworks, sparklers,
  a punch bowl, paper cups, chips and dip, a chocolate fountain, a popcorn machine, a cake that fell over, too many cupcakes, a party game gone wrong,
  blind man's buff, simon says, statues, a treasure hunt, a pillow fight, a sleepover, a pool party, a garden party, a picnic, a street party,
  New Year's countdown, a wedding cake, throwing the bouquet, a school disco, a masked ball, a neighbor complaining, cleaning up the next day, washing the dishes,
  a lost coat, a phone full of photos, matching outfits`);

export const ACTS = split(`
  a chicken crossing the road, a sneezing elephant, a robot dancing, a baby learning to walk, a grumpy cat, a diver meeting a shark, a cowboy on a wild horse,
  stuck in a tiny elevator, a toddler eating pasta, smashing a guitar, a chef who burned dinner, carrying too many plates, a penguin on ice,
  a monkey with a banana, a magic trick that fails, a sleepy sloth, catching a wave, a mime in a box, a pirate on a wobbly ship, a ghost scaring someone,
  a superhero landing, a fish out of water, crossing the finish line, a dog shaking off water, a cat in a bathtub, a melting snowman, walking a giant dog,
  a cracked phone screen, running for the bus, an astronaut floating, a bored lifeguard, a T. rex making the bed, a sailor in a storm, Grandma on a video call,
  a wobbly tooth, lifting a trophy, a very tired parent, hiccups, a cheerleader, a knight with a stuck helmet, stepping on a toy brick, walking on hot sand,
  eating a very sour lemon, a brain freeze, a mosquito at night, looking for your glasses, a sneeze that will not come, threading a needle,
  an umbrella in the wind, opening a jam jar, putting up a tent, parking a huge truck, a shopping cart with a bad wheel, gum under your shoe,
  a shower that turns cold, a barking dog on TV, a cat knocking over a cup, an opera singer, a sleepwalker, a tightrope walker, a weightlifter, a snake charmer,
  a kangaroo boxing, a crab going shopping, a flamingo doing yoga, a gorilla in an office, a bee in the car, a spider in the bath, an owl at noon,
  a dragon with a cold, a vampire at the dentist, a zombie ballet, a robot with low battery, a mermaid on a bike, a wizard losing his hat, a clown who is sad,
  a king without a crown, a statue that itches, a bodybuilder knitting, pulling a suitcase upstairs, losing at chess, winning the lottery, a bad haircut,
  seeing yourself on TV, trying not to laugh, a secret handshake, flat tire in the rain, first day on skates, learning to drive, a soccer dive,
  a referee nobody likes, painting the ceiling, changing a diaper, chopping onions, flipping a pancake, eating with chopsticks, blowing up an air mattress,
  a selfie stick accident, waiting for the kettle, dancing when nobody looks`);

export const LANDMARKS = split(`
  Eiffel Tower, Statue of Liberty, Great Wall of China, Taj Mahal, Great Pyramid, Big Ben, Colosseum, Sydney Opera House, Leaning Tower of Pisa,
  Golden Gate Bridge, Mount Everest, Niagara Falls, Stonehenge, Machu Picchu, Christ the Redeemer, Grand Canyon, Mount Rushmore, Burj Khalifa, Tower Bridge,
  Empire State Building, Space Needle, Angkor Wat, Petra, Acropolis, Brandenburg Gate, Buckingham Palace, Times Square, Hollywood sign, Great Barrier Reef,
  Victoria Falls, Mount Fuji, Sagrada Familia, Louvre, Kremlin, Sahara Desert, Easter Island, Amazon Rainforest, Dead Sea, Panama Canal, Gateway Arch,
  CN Tower, Table Mountain, Santorini, Venice canals, Alps, Himalayas, North Pole, South Pole, Loch Ness, Nile, Mississippi River, Hawaii, Iceland, Greenland,
  Mount Vesuvius, Pompeii, Vatican, Trevi Fountain, Sphinx, Valley of the Kings, Mount Kilimanjaro, Serengeti, Cape of Good Hope, Madagascar, Uluru, Bondi Beach,
  Forbidden City, Terracotta Army, Shibuya Crossing, Golden Temple, Ganges, Gateway of India, Petronas Towers, Marina Bay, Hagia Sophia, Red Square, Trans-Siberian Railway,
  Arc de Triomphe, Notre-Dame, Mont Saint-Michel, London Eye, Loch Lomond, Giant's Causeway, Atomium, Dutch windmills, Little Mermaid statue, northern lights,
  Matterhorn, Mont Blanc, Alcatraz, Central Park, Brooklyn Bridge, White House, Las Vegas Strip, Route 66, Yellowstone, Death Valley, Chichen Itza, Galapagos Islands, Bermuda Triangle`);

export const HOME = split(`
  chair, dining table, bunk bed, front door, window, lamp, wall clock, mug, spoon, fork, book, key, telephone, sofa, pillow, toothbrush, mirror, kitchen sink,
  bathtub, stairs, fridge, television, vacuum cleaner, washing machine, umbrella, candle, ladder, microwave, frying pan, teapot, light bulb, remote control,
  alarm clock, scissors, hammer, broom, doorbell, mailbox, bookshelf, toaster, laptop, headphones, blanket, curtains, carpet, doormat, coat hanger,
  clothes pegs, ironing board, laundry basket, dishwasher, oven glove, rolling pin, cheese grater, can opener, corkscrew, whisk, kettle, blender, sieve,
  chopping board, dish sponge, trash can, recycling bin, mop, bucket, dustpan, shower curtain, toilet paper, rubber duck, soap, shampoo, towel,
  hair dryer, comb, nail clippers, tweezers, tissue box, bathroom scales, picture frame, houseplant, watering can, flower pot, lawn mower, garden hose, hammock,
  rocking chair, piano, radio, calculator, stapler, sticky tape, pencil sharpener, sewing machine, screwdriver, power drill, flashlight, fire alarm,
  phone charger, piggy bank`);

export const CHARACTERS = split(`
  pirate, astronaut, ninja, wizard, cowboy, robot, mermaid, vampire, zombie, superhero, detective, knight, dragon, fairy, giant, ghost, mad scientist,
  scarecrow, snowman, gingerbread man, caveman, space alien, viking, spy, clown, genie, werewolf, princess, king, queen, dinosaur, mummy, elf, troll, strongman,
  tooth fairy, bandit, lumberjack, explorer, time traveler, bounty hunter, sea captain, jester, samurai, gladiator, witch, goblin, yeti, pilot,
  pharaoh, Roman emperor, centaur, unicorn, phoenix, sea monster, cyclops, minotaur, ogre, leprechaun, gnome, garden gnome, guardian angel, grim reaper, skeleton,
  headless horseman, evil twin, talking mirror, fairy godmother, wicked stepmother, prince charming, frog prince, big bad wolf, three little pigs, boy with a beanstalk, puppet,
  ventriloquist, fortune teller, ringmaster, rock star, opera diva, secret admirer, sheriff, train robber, treasure hunter, castaway, lighthouse keeper, beach bum,
  bookworm, class clown, teacher's pet, grumpy neighbor, sleepy janitor, nosy reporter, superfan, sidekick, supervillain, henchman, butler, crossword champion, cave bear, tin soldier`);

export const RIDES = split(`
  car, bus, steam train, sailing boat, airplane, mountain bike, truck, cruise ship, rocket, taxi, tractor, helicopter, scooter, canoe, ambulance, fire engine, motorbike,
  road map, ticket machine, suitcase, hot air balloon, submarine, cable car, police car, school bus, double-decker bus, roller coaster, skateboard, jet ski,
  parachute, unicycle, steering wheel, traffic light, passport, gas station, seatbelt, speed bump, life jacket, rowboat, tricycle, tandem, roller skates,
  sled, snowmobile, dog sled, ski lift, escalator, elevator, tram, subway, bullet train, freight train, railway crossing, platform, conductor's whistle, tunnel, drawbridge,
  roundabout, traffic jam, parking meter, car wash, tow truck, flat tire, windshield wipers, car horn, rear-view mirror, spare wheel, race car, pit stop, go-kart, bumper cars, limousine,
  convertible, camper van, caravan, ice cream van, garbage truck, bulldozer, excavator, forklift, cement mixer, crane, tank, horse and cart, stagecoach, sleigh, rickshaw,
  gondola, ferry, hovercraft, speedboat, kayak paddle, anchor, raft, glider, jumbo jet, airport runway, control tower, space station, flying saucer, magic carpet, wheelbarrow, stroller`);

export const NIGHT_OUT = split(`
  karaoke disaster, bad pickup line, sloppy slow dance, drunk uncle, buying a round, the friend who always cries, regrettable tattoo, losing your jacket,
  fries at 2 am, never-ending bar tab, dancing on the bar, group shots, chatting up the bartender, the last train home, bachelorette sash, stag party,
  the queue for the toilet, flirty text, tripping in heels, snoring on the sofa, forgetting their name, bad dance moves, hangover breakfast,
  singing in the shower, secret crush, awkward first date, ghosting someone, losing a drinking game, sent to the wrong group chat, karaoke duet,
  wine tasting snob, kissing under mistletoe, sharing a taxi, too many cocktails, midnight snack, happy hour, bouncer, pub quiz, tequila, champagne cork,
  whisky on the rocks, margarita, beer garden, bar stool, cocktail umbrella, coat check, guest list, silent disco, lost phone, calling your ex,
  meeting your ex, waking up in your shoes, glitter everywhere, sunrise walk home, sore feet, lipstick on the collar, a wink across the room, wrong house key,
  sunglasses at breakfast, never drinking again`);

export const GROWN_UP = split(`
  hangover, beer pong, tipsy, a long kiss, wedding night, hot tub, bikini, flirting, blind date, skinny dipping, love bite, bachelor party, walk of shame,
  cougar, sugar daddy, booty call, pole dance, lap dance, cheeky wink, speed dating, the morning after, body shot, toga party, hen night, bar crawl, last call,
  kiss cam, tan lines, bubble bath for two, couch potato, one night stand, strip poker, love handles, mile high club, friends with benefits, pickup line, dad bod,
  drunk text, beer belly, sexting, spin the bottle, truth or dare, wardrobe malfunction, breakup text, hickey, honeymoon, bikini wax, rebound, third wheel,
  fake tan, booty shorts, thong, push-up bra, beer goggles, designated driver, best man speech, sleeping on the couch, dating app swipe, cold shower,
  chest hair, morning breath, sports bra, wedding crasher, wingman, pillow talk, the friend zone`);
