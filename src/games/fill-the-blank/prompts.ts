/**
 * Fill the Blank prompt cards. "___" marks a blank (1 or 2 per prompt). Original text.
 * Ids are indexes into PROMPTS (family first, then the 18+ prompts, which are only dealt with settings.adult).
 */
const FAMILY = `Nobody warned me that the school talent show would feature ___.
The new theme park ride is called "The ___ of Doom".
Grandma's secret to a long life: ___.
I knew the party was over when ___ showed up.
The mayor just announced a city-wide ban on ___.
Every great road trip needs snacks, music, and ___.
My therapist says I should stop bringing ___ to dinner.
The museum's most popular exhibit is a life-size statue of ___.
In a surprise twist, the detective's key clue was ___.
My superhero power is the ability to summon ___.
The aliens landed, took one look at ___, and left.
Dad's new hobby is collecting ___.
Breaking news: scientists have discovered that ___ is actually edible.
What's hiding at the bottom of my backpack? ___.
The lunch lady's mystery meat was secretly ___.
My dog's search history is just ___.
Next on the cooking show: a delicious dish of ___.
Our team mascot is a giant, angry ___.
The secret ingredient in my famous chili is ___.
I won the grand prize at the county fair for ___.
You can't enter the clubhouse without ___.
The wizard's spell went wrong and turned my homework into ___.
This summer's hottest toy is ___.
The pirate's treasure chest contained nothing but ___.
Local news: neighbors are furious about ___ on the front lawn.
Why I was late for work: ___.
The best part of the wedding was ___.
My cat has been oddly obsessed with ___.
Plot twist: the substitute teacher is actually ___.
The robot uprising began with ___.
Nothing ruins a picnic faster than ___.
The sequel nobody asked for: "Return of the ___".
At my age I just want ___ and a nap.
The weather report calls for light showers and a chance of ___.
Please do not feed ___ to the zoo animals.
My grandmother's quilt is stitched with images of ___.
The dragon was never interested in gold. He only wanted ___.
For my science project I built a volcano out of ___.
The magic school's newest class is Introduction to ___.
This year's holiday card features the whole family and ___.
I just realized the thing in my fridge is ___.
The kingdom was saved by a brave knight armed with ___.
Wanted poster: "Last seen carrying ___".
At recess, the coolest kid showed up with ___.
The new flavor of ice cream is ___ swirl.
Our class pet escaped and was later found inside ___.
Rule one of the treehouse: no ___ allowed.
My roommate left a note: "Please stop putting ___ in the sink."
The haunted house was scarier than expected because of ___.
Winning the lottery would let me finally afford ___.
The secret to a perfect pancake is ___.
The ice-cream truck's jingle was replaced with the sound of ___.
The princess refused the prince and chose ___ instead.
Today's special at the diner: a bowl of ___.
The marching band's halftime show was all about ___.
Apparently the best way to cheer up a grumpy baby is ___.
The inventor's latest gadget is a self-cleaning ___.
There was a mix-up at the bakery and my birthday cake said "Happy ___".
The scarecrow came to life because of ___.
My favorite thing about camping is ___.
The submarine crew's morale improved after the arrival of ___.
The cowboy's trusty sidekick wasn't a horse. It was ___.
Everyone cheered when the principal announced ___.
Somebody keep ___ away from the karaoke machine.
My neighbor's yard sale had one item priced at a million dollars: ___.
The space station's emergency kit includes ___.
I'm starting a podcast about ___.
The old lighthouse keeper had a strange fondness for ___.
The circus was missing its star act, so they sent out ___.
The talking parrot only ever said one word: "___!"
Welcome to Camp Lakeview, where we proudly offer ___.
The class field trip took a weird turn when we met ___.
The new school rule: bring a note if you plan to bring ___.
What the bees are really making in those hives: ___.
The sloth finally finished its race thanks to ___.
This just in: a giant ___ is blocking the highway.
The drive-thru employee gave me a free ___ with my order.
In my dream last night, I was chased by ___.
The royal bakery's greatest creation was a cake shaped like ___.
My lucky charm is ___.
The detective gasped and said, "It was ___ all along!"
The reason the elevator keeps breaking: ___.
The talent show winner pulled off an incredible act of ___.
I never leave home without ___.
Behind every great inventor stands ___.
At the bottom of the ocean, divers found ___.
The monster under my bed is scared of ___.
My family reunion always turns into a contest about ___.
Instead of a ribbon, first prize at the science fair was ___.
The pilot announced, "Ladies and gentlemen, please fasten your seatbelts and prepare for ___."
The one thing a ninja should never forget: ___.
Today, the library is hosting a special story hour about ___.
A good friend will lend you ___ and ask no questions.
My little brother traded his entire lunch for ___.
The treasure map led us straight to ___.
The coach's halftime speech was mostly about ___.
Today's homework: write a three-page essay on ___.
Why do I keep finding ___ in my shoes?
Good news, everyone! The school is now hiring ___.
Scientists are baffled by the sudden appearance of ___.
Every good magician needs a rabbit, a hat, and ___.
It started with ___ and ended with ___.
I traded my ___ for a single ___.
First I tried ___, then I tried ___. Nothing worked.
The pirate ship was powered by ___ and fueled by ___.
Today's menu: ___ with a side of ___.
The wizard and the dragon bonded over ___ and ___.
The new superhero duo: Captain ___ and the Amazing ___.
You haven't lived until you've combined ___ with ___.
In the museum of weird things, ___ sits right beside ___.
The mayor's two big campaign promises: more ___ and fewer ___.
At the school bake sale: ___ for a dollar, ___ for two.
My two best friends are ___ and ___.
Roses are red, violets are blue, I love ___, and ___ too.
Our camp song is all about ___ and ___.
The perfect birthday has two things: ___ and ___.
This weekend's festival features ___, ___, and nothing else.`;

const ADULT = `Nothing says "I love you" like ___ in the bedroom.
My secret shame is my collection of ___.
The after-party got weird when somebody brought out ___.
My dating profile says I'm into long walks and ___.
At the office holiday party, Carol was caught with ___.
I woke up with a headache, no pants, and ___.
The bachelor party's biggest scandal: ___.
Nobody warned me that adult summer camp involves ___.
My therapist's notes simply say, "Obsessed with ___".
The honeymoon suite was ruined by ___.
What's in the drawer next to my bed? ___.
Tonight's wine-and-cheese night turned into a night of ___.
Never trust someone who owns this much ___.
The group chat exploded when somebody posted a photo of ___.
This weekend, I'm getting wildly drunk on ___.
The hot tub was fun until ___ appeared.
Our couples' retreat includes yoga, meditation, and ___.
The most embarrassing thing in my search history: ___.
Last night's karaoke performance featured a very passionate rendition of ___.
Who needs a gym membership when you have ___?
Mom walked in and caught me with ___.
The cruise ship's late-night entertainment was ___.
The bartender cut me off after I asked for ___.
Her love language is ___.
The wedding toast was going great until he mentioned ___.
My new year's resolution is to explore more ___.
The pizza delivery guy was shocked to find ___ at my door.
Caution: this product may cause ___ and mild regret.
The spa package includes a hot-stone massage and ___.
I accidentally sent my boss a photo of ___.
My neighbors keep complaining about the sound of ___.
You know it's a bad hotel when the minibar contains ___.
Some say it's the world's oldest profession, but I say it's ___.
My horoscope says tonight I will encounter ___.
The magazine's cover story: "Fifty Ways to Love ___".
It's not a midlife crisis if you buy ___.
During last night's date, I panicked and ordered ___.
Everything is fine until somebody mentions ___.
My idea of a perfect Saturday night: ___ and ___.
The nightclub was packed, with ___ on the dance floor and ___ at the bar.
She said I could have either ___ or ___, but never both.
This hangover was brought to you by ___ and ___.
The couple's therapist suggested we try ___ instead of ___.
Our anniversary dinner featured candles, wine, and ___.
When the lights go out, ___ comes alive.
The villain's evil lair was decorated with ___.
Only after three margaritas did I admit my love of ___.`;

const split = (s: string): string[] => s.split('\n').map((x) => x.trim()).filter(Boolean);

export const FAMILY_PROMPTS: readonly string[] = split(FAMILY);
export const ADULT_PROMPTS: readonly string[] = split(ADULT);
export const PROMPTS: readonly string[] = [...FAMILY_PROMPTS, ...ADULT_PROMPTS];

/** Number of blanks (cards to play) for a prompt id. */
export const blanksOf = (id: number): number => ((PROMPTS[id] ?? '').split('___').length - 1) || 1;
export const isAdultPrompt = (id: number): boolean => id >= FAMILY_PROMPTS.length;
