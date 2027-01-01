/**
 * What counts as a clue: ONE word that is not on the chart and that nobody has used this round. Pure, no DOM.
 * It works from public information only (the 16 words and the clues so far) and treats all 16 words alike. It must never be
 * told the secret word: otherwise the Blender could find it by trying words until one is refused for another reason.
 */
export type ClueProblem = { why: 'chart'; word: string } | { why: 'repeat'; word: string } | { why: 'words' } | { why: 'letters' };

/** Letters and digits only: lower case, no accents, spaces or punctuation. */
const key = (x: string): string =>
  x
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

const IRREGULAR: Record<string, string> = { mice: 'mouse', geese: 'goose', teeth: 'tooth', feet: 'foot', children: 'child' };

/** The word itself and what it could be the plural of. */
function forms(k: string): string[] {
  const out = [k];
  if (IRREGULAR[k]) out.push(IRREGULAR[k]);
  if (k.length > 4 && k.endsWith('men')) out.push(`${k.slice(0, -3)}man`);
  if (k.length > 4 && k.endsWith('ies')) out.push(`${k.slice(0, -3)}y`);
  if (k.length > 4 && k.endsWith('ves')) out.push(`${k.slice(0, -3)}f`, `${k.slice(0, -3)}fe`);
  if (k.length > 3 && k.endsWith('es')) out.push(k.slice(0, -2));
  if (k.length > 2 && k.endsWith('s')) out.push(k.slice(0, -1));
  return out;
}
const same = (a: string, b: string): boolean => {
  const x = forms(a);
  return forms(b).some((f) => x.includes(f));
};

/**
 * Is chart word `w` inside clue `c`? From four letters on, anywhere ("raincoat" has "rain"). Three letters turn up in too many
 * ordinary words, so those only count as half of a longer word ("catfish", not "scatter").
 */
function inside(c: string, w: string): boolean {
  if (w.length >= 4) return c.includes(w);
  return w.length === 3 && c.length >= 6 && (c.startsWith(w) || c.endsWith(w));
}

const SMALL = new Set(['the', 'and', 'of', 'in', 'a']);

function onChart(text: string, chart: readonly string[]): string | null {
  const c = key(text);
  for (const w of chart) if (same(c, key(w))) return w;
  // "Dog" for "Hot Dog"
  for (const w of chart) if (/[\s-]/.test(w) && w.split(/[\s-]+/).some((p) => !SMALL.has(p.toLowerCase()) && key(p).length >= 3 && same(c, key(p)))) return w;
  for (const w of chart) {
    const k = key(w);
    // "Grapes" is in "grapefruit" too.
    if (inside(c, k) || (k.length > 4 && k.endsWith('s') && inside(c, k.slice(0, -1)))) return w;
  }
  return null;
}

/** Null = fine. Used by the phone before sending and again by the host. */
export function clueProblem(text: string, chart: readonly string[], said: readonly (string | null)[]): ClueProblem | null {
  const word = onChart(text, chart);
  if (word) return { why: 'chart', word };
  const old = said.find((s) => s !== null && /\p{L}|\p{N}/u.test(s) && same(key(s), key(text)));
  if (old) return { why: 'repeat', word: old };
  if (!/[\p{L}\p{N}]/u.test(text)) return { why: 'letters' };
  if (!/^[\p{L}\p{M}\p{N}'’.!?-]+$/u.test(text)) return { why: /[\s/,;:_+&|]/.test(text) ? 'words' : 'letters' };
  // "red.round.fruit" is not one word either; one hyphen ("sci-fi") or a stray full stop at the end is.
  if (/[.!?]./.test(text) || (text.match(/-/g)?.length ?? 0) > 2) return { why: 'words' };
  // Look-alike letters from another alphabet would slip past the chart.
  if (/\p{Script=Latin}/u.test(text) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(text)) return { why: 'letters' };
  return null;
}

export function problemText(p: ClueProblem): string {
  switch (p.why) {
    case 'chart':
      return `"${p.word}" is on the chart. A clue cannot be, or contain, any of the 16 words.`;
    case 'repeat':
      return `"${p.word}" was said already. Give a clue of your own.`;
    case 'words':
      return 'One word only, without spaces.';
    case 'letters':
      return 'Use letters or numbers from one alphabet.';
  }
}
