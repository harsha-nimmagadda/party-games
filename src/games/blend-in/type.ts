/** Letter sizes: big enough to read, small enough that the longest word fits on one line (words are never split). */

/** Advance widths (hundredths of an em) for DM Sans 600 and Syne 800, A-Z then a-z. */
const DM = [70, 63, 73, 70, 58, 55, 77, 70, 26, 53, 63, 55, 87, 72, 78, 60, 78, 62, 60, 59, 68, 70, 100, 65, 62, 57, 57, 65, 60, 65, 59, 36, 59, 61, 26, 27, 56, 25, 93, 60, 61, 65, 65, 40, 52, 42, 60, 55, 80, 55, 59, 48];
const SYNE = [116, 114, 132, 130, 114, 113, 134, 128, 42, 100, 122, 94, 158, 130, 133, 118, 133, 123, 106, 110, 129, 116, 188, 114, 107, 120, 106, 110, 99, 110, 99, 67, 97, 101, 36, 36, 94, 36, 165, 100, 102, 106, 110, 56, 84, 63, 100, 92, 146, 98, 93, 90];

const width = (w: string, t: number[], other: number): number => {
  let sum = 0;
  for (const ch of w.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) {
    const c = ch.charCodeAt(0);
    sum += c >= 65 && c <= 90 ? t[c - 65]! : c >= 97 && c <= 122 ? t[c - 97 + 26]! : ch === "'" ? 30 : other;
  }
  return sum / 100;
};

/** Sets --em to the width of the longest word: the stylesheet divides the room there is by it. */
export function fit<T extends HTMLElement>(el: T, text: string, face: 'dm' | 'syne' = 'dm'): T {
  const [t, other] = face === 'dm' ? ([DM, 72] as const) : ([SYNE, 115] as const);
  const longest = Math.max(1, ...text.split(/\s+|(?<=-)/).map((w) => width(w, t as number[], other)));
  el.style.setProperty('--em', longest.toFixed(2));
  return el;
}
