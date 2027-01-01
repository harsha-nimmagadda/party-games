/** Sentences about rounds and votes, shared by the match and the results. No DOM. */
import type { Seat } from '../types';
import { MIN_LIVE, topicAt, type BIPub, type How, type PastRound, type RoundResult } from './engine';

type Name = (s: Seat) => string;

export const points = (n: number): string => `${n} point${n === 1 ? '' : 's'}`;
export const votes = (n: number): string => `${n} vote${n === 1 ? '' : 's'}`;
/** "Kim", "Kim and Sam", "Kim, Sam and Zoe". */
export const list = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
export const wordOf = (topic: number, cell: number): string => topicAt(topic).words[cell] ?? '?';

export function headline(r: RoundResult, name: Name): string {
  if (r.void) return 'Round cancelled';
  const here = r.blenders.filter((_, i) => r.how[i] !== 'left');
  const how = r.how.filter((x) => x !== 'left');
  if (here.length === 0) return 'The Blender left';
  if (here.length === 1) {
    const n = name(here[0]!);
    return how[0] === 'free' ? `${n} got away` : how[0] === 'guessed' ? `${n} named the word` : `${n} was caught`;
  }
  if (r.townWins) return 'Both Blenders were caught';
  if (how.every((x) => x === 'free')) return 'Both Blenders got away';
  return how.includes('free') ? 'One Blender got away' : 'A Blender named the word';
}

/** One Blender's round. `two`: there was another one, so "a Blender". */
function line(r: RoundResult, i: number, topic: number, gone: boolean[], name: Name): string {
  const b = r.blenders[i]!;
  const g = r.guesses[i]!;
  const two = r.blenders.length > 1;
  const who = two ? name(b) : `${name(b)} was the Blender and`;
  switch (r.how[i]!) {
    case 'free':
      return `${who} ${two ? 'was not noticed' : 'nobody noticed'}: ${points(2)}.`;
    case 'guessed':
      return `${name(b)} was caught, but named the word: ${points(1)}.`;
    case 'left':
      return `${name(b)} was a Blender and left the game.`;
    case 'lost':
      return `${two ? `${who} was caught and` : who} ${g >= 0 ? `guessed "${wordOf(topic, g)}"` : gone[b] ? 'left before guessing' : 'did not guess in time'}.`;
  }
}

/** What happened, in one or two short sentences. */
export function story(r: RoundResult, pub: Pick<BIPub, 'topic' | 'gone' | 'end'>, name: Name): string {
  if (r.void) {
    const left = r.blenders.filter((b) => pub.gone[b]);
    const who = left.length === r.blenders.length ? `${list(left.map(name))} ${left.length === 1 ? 'was the Blender' : 'were the Blenders'} and left.` : '';
    return `${who} ${pub.end || pub.gone.filter((g) => !g).length < MIN_LIVE ? 'Nobody scores.' : 'Nobody scores, and this round is played again.'}`.trim();
  }
  const lines = r.blenders.map((_, i) => line(r, i, pub.topic, pub.gone, name));
  const innocent = r.accused.filter((a) => !r.blenders.includes(a));
  if (r.how.includes('free')) lines.push(innocent.length ? `The vote went to ${list(innocent.map(name))}.` : r.accused.length ? '' : 'Nobody was accused.');
  if (r.townWins) lines.push(`Everyone else gets ${points(2)}.`);
  return lines.filter(Boolean).join(' ');
}

export type Ending = 'caught' | 'named' | 'away' | 'left';
/** How a round ended, for the painted wall: the best any Blender managed. */
export function ending(how: readonly How[]): Ending {
  return how.includes('free') ? 'away' : how.includes('guessed') ? 'named' : how.includes('lost') ? 'caught' : 'left';
}
export const ENDING: Record<Ending, { mark: string; text: string }> = {
  caught: { mark: '✓', text: 'Caught' },
  named: { mark: '=', text: 'Guessed it' },
  away: { mark: '→', text: 'Got away' },
  left: { mark: '–', text: 'Left the game' },
};
export const pastWord = (r: PastRound): string => wordOf(r.topic, r.secret);

/** Places: ties share one; players who left come last and have none. */
export function ranking(scores: readonly number[], gone: readonly boolean[]): { seat: Seat; place: number | null }[] {
  const here = scores.map((_, i) => i).filter((i) => !gone[i]);
  const away = scores.map((_, i) => i).filter((i) => gone[i]);
  here.sort((a, b) => scores[b]! - scores[a]! || a - b);
  return [...here.map((seat) => ({ seat, place: 1 + here.filter((o) => scores[o]! > scores[seat]!).length })), ...away.map((seat) => ({ seat, place: null }))];
}
