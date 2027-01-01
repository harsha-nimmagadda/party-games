/** The awards: the best fib of the night on a brass plaque, the curator's award for the sharpest eye, and everybody's score once. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { longestWord, nameList, plural } from '../_reveal/reveal';
import { bell, factNodes } from './art';
import { standings } from './board';
import type { BFPub } from './engine';

export function renderResults({ pub, players, localSeats }: ResultsCtx<BFPub>): HTMLElement {
  const me = localSeats.length === 1 ? localSeats[0]! : null;
  const names = (seats: number[]) => nameList(seats.map((s) => (players[s]?.name ?? '?') + (s === me ? ' (you)' : '')));
  const best = pub.ended?.best ?? null;
  const eye = pub.ended?.eye ?? null;
  const top = h('div', { class: 'bf-award' }, h('small', { text: 'Best fib of the night' }));
  if (best) {
    const text = h('b', { class: 'bf-award-fib', text: best.text });
    text.style.setProperty('--long', String(longestWord(best.text)));
    text.style.setProperty('--len', String(Array.from(best.text).length));
    top.append(h('p', { class: 'bf-award-fact' }, ...factNodes(best.prompt, null)), text, h('p', { class: 'bf-award-by', text: `By ${names(best.authors)}` }), h('p', { class: 'bf-award-n', text: best.of === 1 ? 'The only other player fell for it' : `${best.fooled} of ${plural(best.of, 'player')} fell for it` }));
  } else top.append(h('p', { class: 'bf-award-fact', text: 'Nobody fell for a home-made fib. What an honest evening.' }));
  const curator = h(
    'div',
    { class: 'bf-curator' },
    bell(),
    h('p', null, h('small', { text: 'Curator\'s award for the sharpest eye' }), h('b', { text: eye ? names(eye.seats) : 'Nobody' }), h('span', { text: eye ? `Found ${eye.found} of ${plural(eye.of, 'truth')}` : 'Not a single truth was found' })),
  );
  return h('section', { class: 'bf-results', attrs: { 'aria-label': 'Results' } }, pub.ended?.rounds ? h('div', { class: 'bf-awards' }, top, curator) : null, standings(players, pub.scores, { gone: pub.gone, me, winners: pub.ended?.winners ?? [] }));
}
