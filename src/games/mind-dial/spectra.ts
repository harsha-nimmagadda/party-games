/** Spectrum cards for Mind Dial: [left end, right end]. All original. The adult list is mild, silly and never hateful. */
const f = (s: string): [string, string][] => s.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split('|').map((x) => x.trim()) as [string, string]);

export const FAMILY_SPECTRA: [string, string][] = f(`
Cold | Hot
Useless | Useful
Boring | Exciting
Tiny | Huge
Slow | Fast
Quiet | Loud
Soft | Hard
Cheap | Expensive
Ugly | Beautiful
Sad | Happy
Weak | Strong
Old | New
Rare | Common
Dull | Sharp
Easy | Difficult
Safe | Dangerous
Dirty | Clean
Sour | Sweet
Plain | Fancy
Light | Heavy
Short | Tall
Smelly | Fragrant
Calm | Wild
Bad idea | Great idea
Awful | Delicious
Lazy | Hardworking
Shy | Bold
Silly | Serious
Gloomy | Cheerful
Gross | Cute
Ordinary | Magical
Cozy | Chilly
Tasteless | Tasty
Fake | Real
Forgettable | Unforgettable
Messy | Tidy
Dry | Wet
Thin | Thick
Narrow | Wide
Flat | Bumpy
Sleepy | Energetic
Underrated | Overrated
Relaxing | Stressful
Mild | Spicy
Childish | Mature
Ancient | Futuristic
Casual | Formal
Polite | Rude
Generous | Greedy
Patient | Impatient
Lucky | Unlucky
Scary | Comforting
Crunchy | Squishy
Fragile | Tough
Smooth | Scratchy
Famous | Unknown
Natural | Artificial
Healthy | Unhealthy
Cheap thrill | Big adventure
Bad pet | Good pet
Bad gift | Great gift
Bad breakfast | Great breakfast
Bad superpower | Great superpower
Worst weather | Best weather
Terrible job | Dream job
Terrible holiday | Perfect holiday
Bad sandwich | Amazing sandwich
Weird hobby | Normal hobby
Annoying sound | Pleasant sound
Boring animal | Amazing animal
Lame party trick | Epic party trick
Bad day | Great day
Chore | Treat
Nightmare | Dream
Needed | Optional
Winter | Summer
Morning | Night
City | Countryside
Indoor | Outdoor
Mountain | Beach
Sweet snack | Salty snack
Tea | Coffee
Cats | Dogs
Book | Movie
Sunrise | Sunset
Rain | Sunshine
Pizza topping nobody likes | Pizza topping everybody likes
Forgotten | Remembered forever
Hated | Loved
Predictable | Surprising
Underdressed | Overdressed
Sloppy | Precise
Round | Pointy
Wobbly | Stable
Rough | Gentle
Hidden | Obvious
Nobody's job | Everybody's job
Unfair | Fair
Cowardly | Brave
Kid's toy | Grown-up tool
Not a sport | Definitely a sport
Not a sandwich | Definitely a sandwich
Not a soup | Definitely a soup
Clumsy | Graceful
Greasy | Fresh
Hungry | Stuffed
Lonely | Crowded
Hurried | Leisurely
Wasteful | Thrifty
Embarrassing | Impressive
Bland name | Cool name
Bad movie | Classic movie
Cringe | Cool
Mythical | Everyday
Peaceful | Chaotic
Squeaky | Booming
Pale | Colorful
Fluffy | Spiky
Glass half empty | Glass half full
Ordinary Tuesday | Birthday party
Trash | Treasure
Gloomy song | Dance song
Calm animal | Fierce animal
Tiny problem | Huge problem
Short wait | Endless wait
Beginner | Expert
`);

export const ADULT_SPECTRA: [string, string][] = f(`
Sober | Tipsy
Innocent | Scandalous
Terrible first date | Perfect first date
Awkward | Smooth
Wholesome | Naughty
Bad pickup line | Great pickup line
Cringey text | Flirty text
Hangover cure | Hangover cause
Walk of fame | Walk of shame
Boring party | Wild party
Sweet little lie | Brutal truth
Forgettable kiss | Unforgettable kiss
Mild swear word | Strong swear word
Good decision | Questionable decision
Date night | Netflix and snacks
Respectable | Rowdy
Prude | Cheeky
Embarrassing fashion | Daring fashion
Quiet night in | Night out you won't remember
Polite compliment | Cheesy compliment
Safe for work | Not safe for work
Cheap wine | Fancy wine
Early bedtime | Last call
Tasteful | Tacky
Harmless crush | Obsession
`);

export const SPECTRA: [string, string][] = [...FAMILY_SPECTRA, ...ADULT_SPECTRA];
export const FAMILY_COUNT = FAMILY_SPECTRA.length;
