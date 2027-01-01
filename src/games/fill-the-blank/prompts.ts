/**
 * Fill the Blank headlines. "___" marks a blank (one or two). Original text, written in the voice of a very bad local
 * newspaper. A cutting can be "a goose", "the mayor's trousers", "warm gravy" or "three geese", so a headline never puts
 * an article or a possessive before the blank and never a present-tense verb (is, has, wins) after it.
 * Ids are indexes into PROMPTS (family first, then the 18+ headlines, which are only dealt with settings.adult).
 */
const FAMILY = `Mayor found hiding behind ___
Town hall now run entirely by ___
Bridge closed again because of ___
___ blamed for town-wide power cut
Local man marries ___ in quiet ceremony
Bakery sorry for selling ___ as bread
Police ask public not to approach ___
School trip cut short by ___
Lost: ___. Reward: half a sandwich
Woman, 94, credits long life to ___
Museum pays millions for ___
Dog show won by ___, judges baffled
Council spends entire budget on ___
Weather: cloudy, with a chance of ___
Scientists finally teach ___ to dance
Library bans ___ after noisy afternoon
Fire brigade rescues ___ from tree
New swimming pool accidentally filled with ___
Village fair ruined by ___
Headteacher quits to spend more time with ___
Astronauts return to Earth with ___
Bus driver refuses to carry ___
___ voted most beautiful thing in town
Zoo escape: keepers say it was ___
Farmer swaps tractor for ___
Statue of founder replaced by ___
Airport delays blamed on ___
Chef wins award for soup made from ___
Ghost at old mill turns out to be ___
Recipe of the week: roast potatoes with ___
Man breaks world record for juggling ___
Your horoscope: today you will meet ___
Mystery smell traced to ___
Town's only traffic light replaced by ___
Wedding guests stunned by ___
New national anthem to feature ___
Burglar leaves everything, takes only ___
Football final decided by ___
Town twinned with ___
Experts warn: do not lend money to ___
For sale: ___, hardly used
Nursery play steals the show with ___
Local band replaces drummer with ___
Parents shocked as homework eaten by ___
Hotel guest complains of ___ in the minibar
Lighthouse keeper lonely no more thanks to ___
Royal visit spoiled by ___
Postman chased down High Street by ___
Dentist recommends ___ twice a day
Train stuck for six hours behind ___
Town clock now powered by ___
Explorer crosses desert with nothing but ___
Magician cannot undo trick, apologises to ___
Restaurant fined for hiding ___ in the salad
Giant shadow over town was only ___
New gym class replaces weights with ___
Grandmother builds life-size model of ___
Art critic weeps at sight of ___
Flood warning lifted, ___ warning begins
Secret tunnel under school leads to ___
Tooth fairy caught leaving ___ instead of coins
Snow day declared because of ___
Gardener's prize pumpkin contained ___
Ferry turned back by ___
Breakfast cereal recalled over ___
Aliens visit, ask only for ___
New perfume smells exactly like ___
Town crier loses voice shouting about ___
Robot vacuum falls in love with ___
Treasure hunters dig for years, find ___
Haunted house closes after complaint from ___
Letters page: "I am tired of ___"
Babysitter demands extra pay for ___
Lift out of order: occupied by ___
Choir practice interrupted by ___
Birthday boy, 7, asks only for ___
Inventor unveils umbrella made of ___
Peace talks saved at last minute by ___
Wind blows ___ into next county
Supermarket shelves empty after run on ___
Tourists flock to see ___
Detective admits: "I suspected ___ all along"
Mountain rescue called out for ___
Theme park opens ride based on ___
Town choir apologises to ___
Wax museum melts, only ___ survived
Hero cat defends house against ___
Spelling bee champion defeated by ___
Camping trip remembered mainly for ___
Substitute teacher revealed to be ___
Queue at post office blamed on ___
Snowman contest disqualifies ___
City to replace all buses with ___
Nation holds minute's silence for ___
Anonymous donor leaves hospital ___
Goalkeeper distracted by ___
Crossword solved after 40 years: answer was ___
Man returns from holiday as expert on ___
Fishing trip ends in argument with ___
Yoga class evacuated after ___
Carpet shop sale: everything must go, including ___
School menu: fish, peas and ___
Opera star replaced at short notice by ___
Neighbours unite against ___
New app helps you find ___ near you
Snail race marred by ___
Cinema refuses refund over ___
Pirates seen off coast demanding ___
Plumber pulls ___ out of kitchen sink
Town's tallest building to be named after ___
Man sues own umbrella, blames ___
Doctors baffled by sudden craving for ___
Exam cheat used ___ to hide answers
Volcano erupts, covers village in ___
Princess gives up throne for ___
Vegetable contest won by ___ for third year
Ice cream van now sells ___
TV chef drops ___ live on air
Local twins disagree about ___
Motorway closed: lorry sheds load of ___
Time capsule opened, contains only ___
Choose your new mayor: the favourite so far, ___
Pet shop denies selling ___ as a hamster
Warning: this newspaper may contain ___
Correction: last week's photo showed ___, not the bishop
Tonight on TV: a three-hour film about ___
Sports: marathon leader stops to admire ___
Advert: tired of your sofa? Try ___
Lonely hearts: quiet librarian seeks ___
Obituary for a goldfish: "He loved ___"
Travel tip: never go abroad without ___
Scarecrow fired, job goes to ___
Gold medal melted down to make ___
Milkman's secret: it was ___ the whole time
Judge sentences man to a week with ___
Town's oldest resident still afraid of ___
Mayor swaps ___ for ___
Thieves take ___, leave behind ___
Recipe of the week: ___ stuffed with ___
Court case: ___ against ___
Ring road closed after ___ collided with ___
Wedding of the year: ___ and ___
Local man cannot tell ___ from ___
Forget ___, says doctor, try ___
Boxing tonight: ___ versus ___
Museum mix-up: ___ labelled as ___
Farmer crosses ___ with ___
Weather: ___ in the north, ___ in the south
Scientists turn ___ into ___
Peace at last between ___ and ___
School swaps maths for ___ and ___
Exhibition compares ___ with ___
Poll: voters prefer ___ to ___
Lost: ___. Found: ___
Chef mixes up ___ and ___, wins award
Woman trades ___ for ___, regrets nothing
Diet of ___ and ___ "not working", man admits
Ship carrying ___ rescued by ___
Town divided: half want ___, half want ___
Burglar distracted guard dog with ___, escaped on ___
New school uniform: ___ on top, ___ below
Fashion: ___ out, ___ in
Dance contest: ___ beaten by ___
Secret of a happy marriage: ___ and ___
Grandfather sees ___, mistakes it for ___
Inventor glues ___ to ___, calls it progress`;

const ADULT = `Hotel apologises for ___ in honeymoon suite
Vicar's browser history reveals interest in ___
Life drawing class surprised by ___
Man's dating profile mostly pictures of ___
Stag night ends in police cell with ___
Hen party banned from spa over ___
Nudist beach complains about ___
Office party photos show boss with ___
Couple's secret to lasting passion: ___
Lonely hearts: widow, 62, seeks ___ for weekends
Wife finds ___ under marital bed
Marriage counsellor recommends ___
Wine tasting descends into ___
Man wakes in strange flat next to ___
Drunk tourist proposes to ___
Hot tub drained after discovery of ___
Mayor's love letters to ___ leaked
Swingers' club mistakenly books ___
Neighbours complain of loud nights with ___
New dating app matches singles with ___
First date ruined by ___
Lingerie shop window replaced by ___
Woman leaves husband for ___
Romance novel of the year: "In the Arms of ___"
Customs officers find ___ in tourist's trousers
Massage parlour closed over ___
Bartender refuses to serve any more ___
Pole dancing class injured by ___
Doctor asks patient to stop sitting on ___
Survey: most people think of ___ in bed
Blind date turns out to be ___
Man admits affair with ___
Best man's speech mentions ___, wedding cancelled
Naked gardener arrested with ___
Divorce settled: she keeps house, he keeps ___
Late-night shop runs out of ___
Your horoscope: tonight, romance with ___
Secret drawer in town hall contained ___
Hangover cure of the week: ___
Strip poker night won by ___
Mattress shop tests new model with ___
Widower finds comfort in ___
Group chat ruined by photo of ___
Man texts ex about ___ at 3 a.m.
Burlesque show opens with ___
Saucy calendar raises money for ___
Karaoke bar bans ballads about ___
Couple caught in car park with ___
Divorce: he wanted ___, she wanted ___
Honeymoon ruined by ___ and ___
Aphrodisiac of the month: ___ with ___
Cocktail of the week: ___ with a splash of ___
Affair revealed: ___ seen kissing ___
Advice column: "I love ___ but I married ___"
Bachelor auction: ___ sold for less than ___
Roleplay night: he came as ___, she came as ___`;

const split = (s: string): string[] => s.split('\n').map((x) => x.trim()).filter(Boolean);

export const FAMILY_PROMPTS: readonly string[] = split(FAMILY);
export const ADULT_PROMPTS: readonly string[] = split(ADULT);
export const PROMPTS: readonly string[] = [...FAMILY_PROMPTS, ...ADULT_PROMPTS];

/** Number of blanks (cards to play) for a prompt id. */
export const blanksOf = (id: number): number => ((PROMPTS[id] ?? '').split('___').length - 1) || 1;
export const isAdultPrompt = (id: number): boolean => id >= FAMILY_PROMPTS.length;
