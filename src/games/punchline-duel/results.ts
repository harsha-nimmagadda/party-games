/** The gig poster: the line of the night on top, then the bill (everybody once, best first, ties share a place). */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { longestWord } from '../_reveal/reveal';
import { face } from './art';
import type { PDPub } from './engine';
import { audienceLine, standings } from './finale';
import { PROMPTS } from './prompts';

export function renderResults({ pub, players, localSeats }: ResultsCtx<PDPub>): HTMLElement {
  const me = localSeats.length === 1 ? localSeats[0]! : null;
  const best = pub.ended?.best ?? null;
  const top = h('div', { class: 'pd-poster-top' }, h('small', { text: 'Open mic night presents' }), h('b', { class: 'pd-poster-title', text: 'Line of the night' }));
  if (best) {
    const line = h('q', { class: 'pd-poster-line', text: best.text });
    line.style.setProperty('--long', String(longestWord(best.text)));
    line.style.setProperty('--len', String(Array.from(best.text).length));
    const name = players[best.author]?.name ?? '?';
    top.append(
      h('p', { class: 'pd-poster-prompt', text: PROMPTS[best.prompt] ?? '' }),
      line,
      h('p', { class: 'pd-poster-by' }, face(name, best.author), h('span', { text: best.author === me ? `${name} (you)` : name }), h('b', { text: `${best.votes} of ${best.of === 1 ? '1 vote' : `${best.of} votes`} (${Math.round((100 * best.votes) / best.of)}%)` })),
    );
  } else top.append(h('p', { class: 'pd-poster-prompt', text: 'No votes tonight, so the best line stays a secret.' }));
  return h('section', { class: 'pd-poster', attrs: { 'aria-label': 'Results' } }, top, h('div', { class: 'pd-poster-bill' }, standings(players, pub.scores, pub.c, pub.ended?.left ?? pub.gone, me), audienceLine(players, pub.c, 'With thanks to')));
}
