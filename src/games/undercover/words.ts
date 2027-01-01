/** Sentences about a round. Everything here is public: only call it with a finished round or the public view. */
import { shortList } from '../_secret/count';
import type { RoundResult } from './engine';
import { LOCATIONS } from './locations';

export const plural = (k: number, one: string, many = `${one}s`): string => `${k} ${k === 1 ? one : many}`;
export const clockText = (ms: number): string => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const placeName = (loc: number): string => LOCATIONS[loc]?.name ?? '?';

type Names = (s: number) => string;

/** "Kim was the spy" / "Kim and Sam were the spies". */
export const spiesWere = (r: RoundResult, name: Names): string => `${shortList(r.spies.map(name))} ${r.spies.length === 1 ? 'was the spy' : 'were the spies'}`;

/** Did the spies come out on top, the others, or nobody? */
export const wonBy = (r: RoundResult): 'spies' | 'others' | 'nobody' =>
  r.kind === 'caught' || r.kind === 'spyMissed' || r.kind === 'finalCaught' ? 'others' : r.kind === 'spiesLeft' || r.kind === 'tooFew' ? 'nobody' : 'spies';

export function headline(r: RoundResult, name: Names): string {
  const who = r.who === null ? '' : name(r.who);
  switch (r.kind) {
    case 'caught':
    case 'finalCaught':
      return `${who} was ${r.spies.length === 1 ? 'the' : 'a'} spy!`;
    case 'wrongAccuse':
      return `${who} had a real ticket`;
    case 'finalMissed':
      return who ? `${who} had a real ticket` : 'The spy got away';
    case 'spyGuessed':
      return 'The spy knew the place!';
    case 'spyMissed':
      return 'The spy guessed wrong';
    case 'spiesLeft':
      return 'The spy left the game';
    case 'tooFew':
      return 'Too few players left';
  }
}

/** One or two sentences: what happened, and who fooled whom. */
export function story(r: RoundResult, name: Names): string {
  const who = r.who === null ? '' : name(r.who);
  const fooled = `${spiesWere(r, name)} and fooled you all.`;
  const v = r.vote;
  const voted = v ? `${name(v.by)} accused ${who}, and ${v.yes.length} of ${v.yes.length + v.no.length} voted yes.` : '';
  switch (r.kind) {
    case 'caught':
      return voted;
    case 'wrongAccuse':
      return `${voted} ${fooled}`;
    case 'finalCaught':
      return `${who} got the most votes when the clock ran out.`;
    case 'finalMissed':
      if (who) return `${who} got the most votes when the clock ran out. ${fooled}`;
      return `${r.picks?.some((p) => p >= 0) ? 'The last vote was a tie.' : 'Nobody voted.'} ${fooled}`;
    case 'spyGuessed':
      return `${who} had a blank ticket, but worked out the place.`;
    case 'spyMissed':
      return `${who} had a blank ticket and said "${placeName(r.guess ?? 0)}".`;
    case 'spiesLeft':
      return `${spiesWere(r, name)}. Nobody scores in this round.`;
    case 'tooFew':
      return `${spiesWere(r, name)}. This round does not count.`;
  }
}

/** Why there are points, in one line. */
export function reason(r: RoundResult): string {
  switch (r.kind) {
    case 'caught':
      return 'Spy caught: 1 point for everyone else, 2 for the accuser.';
    case 'finalCaught':
    case 'spyMissed':
      return 'Spy caught: 1 point for everyone else.';
    case 'spyGuessed':
      return r.spies.length === 1 ? 'Right place: 4 points for the spy.' : 'Right place: 4 points for that spy, 2 for the others.';
    case 'wrongAccuse':
    case 'finalMissed':
      return r.spies.length === 1 ? 'Not caught: 2 points for the spy.' : 'Not caught: 2 points for each spy.';
    default:
      return 'No points this time.';
  }
}

/** Table order and places. Only players who are still here have a place (ties share it); those who left come last. */
export function ranking(scores: readonly number[], gone: readonly boolean[]): { seat: number; place: number | null }[] {
  const place = (s: number): number | null => (gone[s] ? null : 1 + scores.filter((v, i) => !gone[i] && v > scores[s]!).length);
  return scores
    .map((_, seat) => ({ seat, place: place(seat) }))
    .sort((a, b) => Number(a.place === null) - Number(b.place === null) || scores[b.seat]! - scores[a.seat]! || a.seat - b.seat);
}
