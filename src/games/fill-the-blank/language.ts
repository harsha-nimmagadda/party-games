/**
 * A modest local filter for what players write themselves (nothing leaves the game). It looks at whole words, so place
 * names and words that merely contain others (Scunthorpe, Essex, cocktail, shiitake, blue tits) pass. Strong language is
 * stopped while 18+ is off; slurs about people are always stopped.
 */

/** Blocked wherever they appear inside a word: no innocent word contains these. */
const INSIDE = ['fuck', 'motherf'];
/** Blocked when a word starts or ends with them, except for the words in INNOCENT. */
const EDGE = ['shit', 'cunt'];
const INNOCENT = /^(shita+k[ei]s?|shittah|shittim|mishits?)$/;
/** Whole words. */
const STRONG = new Set(
  `fuk fukin fck fcking fcuk effing wank wanks wanker wankers wanking wanky twat twats twatty bitch bitches bitchy bitching
  bastard bastards whore whores slut sluts slutty bollocks bollock piss pissed pissing pisser pisshead arse arses arsehole arseholes
  asshole assholes asshat dumbass dumbasses jackass dickhead dickheads dicks knobhead knobheads bellend bellends cocks cocksucker
  cocksuckers cumshot jizz porn porno porny pornography pornographic dildo dildos blowjob blowjobs handjob handjobs tits titties
  pussy pussies penis penises vagina vaginas boobs orgasm orgasms orgasmic rape raped rapes rapist rapists milf milfs`.split(/\s+/),
);
const SLURS = new Set(
  `nigger niggers nigga niggas faggot faggots retard retards retarded paki pakis chink chinks chinky spics kike kikes tranny
  trannies wetback wetbacks gook gooks coons golliwog golliwogs kaffir kaffirs raghead ragheads towelhead towelheads`.split(/\s+/),
);
/** Ordinary uses of words on the lists: taken out of the text before it is checked. */
const ORDINARY = [
  /\b(blue|great|coal|marsh|willow|crested|bearded|long-tailed|penduline) tits?\b/g,
  /\bpussy ?-?(cat|cats|willow|willows|foot|footing)\b/g,
  /\bfaggots?(?= (and|with|in|&) (mushy |onion )?(peas|gravy|mash|chips))/g,
  /\bchinks?(?= (in|of) (the |his |her |their |my |our |your )?(armou?r|light|curtains?|wall|fence))/g,
  /\bkaffir limes?\b/g,
  /\boil ?seed rape\b|\brape ?seed\b|\bfields? of rape\b/g,
  /\bmaine coons\b/g,
  /\bweather ?cocks\b|\bcocks (and|or) hens\b|\bhens and cocks\b/g,
];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's', '!': 'i' };

/** fuuuck -> fuck, shiiit -> shit: only for words with a letter three times in a row, so "bookkeeper" stays itself. */
const squeeze = (w: string): string[] => (/(.)\1\1/.test(w) ? [w.replace(/(.)\1{2,}/g, '$1'), w.replace(/(.)\1+/g, '$1')] : [w]);

function hit(word: string, adult: boolean): boolean {
  return squeeze(word).some((w) => {
    if (SLURS.has(w)) return true;
    if (adult) return false;
    if (STRONG.has(w) || INSIDE.some((x) => w.includes(x))) return true;
    return !INNOCENT.test(w) && EDGE.some((x) => w.startsWith(x) || w.endsWith(x));
  });
}

/** f*ck, s**t: the stars stand for letters of a word on the list. */
function starred(w: string, adult: boolean): boolean {
  if (!/^[a-z][a-z*]*\*[a-z*]*[a-z]$/.test(w) || w.length < 4) return false;
  const re = new RegExp(`^${w.replace(/\*+/g, (m) => `[a-z]{${m.length}}`)}$`);
  const words = ['nigger', 'nigga', 'faggot', ...(adult ? [] : ['fuck', 'fucks', 'fucked', 'fucker', 'fucking', 'shit', 'shits', 'shitty', 'cunt', 'cunts', 'bitch', 'twat', 'wanker', 'bastard'])];
  return words.some((x) => re.test(x));
}

/** True when a written cutting should not be printed. */
export function tooStrong(text: string, adult: boolean): boolean {
  let t = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u2018\u2019]/g, "'");
  for (const re of ORDINARY) t = t.replace(re, ' ');
  const words = t
    .split(/[^a-z0-9*@$!]+/)
    .map((w) => w.replace(/^[!*]+|!+$/g, ''))
    .filter(Boolean);
  let spelled = '';
  for (const w of [...words, '--']) {
    // Letters with spaces or dots between them: f u c k.
    if (w.length === 1 && /[a-z]/.test(w)) {
      spelled += w;
      continue;
    }
    if (spelled.length > 2 && hit(spelled, adult)) return true;
    spelled = '';
    if (hit(w.replace(/[^a-z]/g, ''), adult) && /^[a-z]+[^a-z]*$/.test(w)) return true;
    if (starred(w, adult)) return true;
    // Digits and signs in the place of letters, but never a plain number such as 455.
    if (/[a-z]/.test(w) && /[0-9@$!]/.test(w) && hit(w.replace(/[0-9@$!]/g, (c) => LEET[c] ?? c), adult)) return true;
  }
  return false;
}
