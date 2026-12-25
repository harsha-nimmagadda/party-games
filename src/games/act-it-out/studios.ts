/** The teams of this game: four rival film studios, told apart by symbol, name and film tint. */
export interface Studio {
  name: string;
  color: string;
}

export const STUDIOS: readonly Studio[] = [
  { name: 'Moon Studio', color: '#9cc3dd' },
  { name: 'Star Studio', color: '#ecc873' },
  { name: 'Rose Studio', color: '#f0a29b' },
  { name: 'Clover Studio', color: '#a9cc93' },
];

export const studio = (t: number): Studio => STUDIOS[t] ?? STUDIOS[0]!;

/** "1 point", "2 points". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const points = (n: number): string => plural(n, 'point');

/** Rank per entry, 1 = best; ties share a rank (1, 1, 3). */
export const ranksOf = (scores: number[]): number[] => scores.map((v) => 1 + scores.filter((o) => o > v).length);

/** "Ana", "Ana and Tom", "Ana, Tom and Wei". */
export const list = (names: string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]!}`);
