/**
 * "No numbers!" for clues. The host uses it to refuse a clue, the clue box uses it to say why before sending.
 *
 *  - Always refused: digits in any script or style (93, ９３, ½, ⑨), %, 💯, number words from two up (nine, ninety-three,
 *    ninetieth, "n i n e"), zero, hundred, percent, and Roman numerals in capitals (XCIII).
 *  - Refused only when nothing else is said ("the sixties", "about half", "a third", "one"): with real words around them
 *    these are everyday language ("sixties music", "half asleep", "seventh heaven", "no one").
 *  - Only whole words count: someone, often, tent, weight, canine, first date and second-hand are all fine.
 */
const set = (s: string): Set<string> => new Set(s.split(/\s+/).filter(Boolean));

const TENS = 'twenty|thirty|fou?rty|fifty|sixty|seventy|eighty|nine?ty';
const UNITS = 'one|two|three|four|five|six|seven|eight|nine';
const TEENS = 'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nine?teen';
const HARD = new RegExp(
  '^(?:' +
    [
      'zero|two|three|four|five|six|seven|eight|nine|hundred|hundredth|percent|percents|pct',
      TEENS,
      `(?:${TENS})(?:${UNITS}|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)?`,
      '(?:eleven|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)th|twelfth',
      '(?:twent|thirt|fort|fift|sixt|sevent|eight|ninet)ieth',
      `(?:${TEENS}|${TENS})ish`,
    ].join('|') +
    ')$',
);
/** Fine inside a real clue, but a number in disguise on their own. */
const SOFT = new RegExp(
  '^(?:(?:twent|thirt|fort|fift|sixt|sevent|eight|ninet)ies|twos|threes|fours|fives|sixes|sevens|eights|nines|tens|' +
    'half|halves|halfway|midway|quarters?|thirds?|fourths?|fifths?|sixths?|sevenths?|eighths?|ninths?|tenths?|dozens?|hundreds|thousands?|millions?|billions?)$',
);
const FILLER = set(`a an the of in on at to by it its is s my your our or and mid middle early late high low higher lower upper just only about around
  roughly almost nearly near maybe like over under above below past somewhere there up down way through along from point mark dial scale side left right
  exactly precisely approximately approx circa than more less bit little very`);

const ROMAN = /^(?=[CLXVI]{3,}$)(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;

/** Why this clue is not allowed (a sentence for the player), or null when it is fine. */
export function clueProblem(text: string): string | null {
  const plain = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  if (/[%‰٪]|💯|🔟/u.test(plain)) return 'No percentages. Name a thing, a place or a feeling instead.';
  if (/\p{N}/u.test(text) || /\p{N}/u.test(plain)) return 'No numbers in a clue. Name a thing, a place or a feeling instead.';
  const words = plain.split(/[^A-Za-z]+/).filter(Boolean);
  const roman = words.find((w) => w !== 'XXX' && ROMAN.test(w));
  if (roman) return `“${roman}” is a number. Name a thing, a place or a feeling instead.`;

  const low = words.map((w) => w.toLowerCase());
  // "n i n e" and "n-i-n-e": read runs of single letters as one word.
  let run = '';
  for (const w of [...low, '']) {
    if (w.length === 1) run += w;
    else {
      if (run.length >= 3) low.push(run);
      run = '';
    }
  }
  const hard = low.find((w, i) => HARD.test(w) || (w === 'per' && low[i + 1] === 'cent'));
  if (hard) return /^p/.test(hard) ? 'No percentages. Name a thing, a place or a feeling instead.' : `“${hard}” is a number. Name a thing, a place or a feeling instead.`;
  if (low.length === 1 && low[0] === 'one') return '“one” is a number. Name a thing, a place or a feeling instead.';
  const soft = low.find((w) => SOFT.test(w));
  const rest = plain.replace(/[A-Za-z]/g, '');
  if (soft && !/\p{L}/u.test(rest) && low.every((w) => SOFT.test(w) || FILLER.has(w) || w === 'one')) return `“${soft}” on its own works like a number. Say a bit more, or try another clue.`;
  return null;
}
