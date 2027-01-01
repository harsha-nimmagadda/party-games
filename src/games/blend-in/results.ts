/** Results: a painted wall with one stripe per round, then the final scores. */
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import { strokeColor, runs } from './art';
import { topicAt, type BIPub } from './engine';
import { scoreList } from './board';
import { fit } from './type';
import { ending, ENDING, list, pastWord } from './words';

export function renderResults({ pub, players, localSeats }: ResultsCtx<BIPub>): HTMLElement {
  const name = (s: number): string => players[s]?.name ?? '?';
  return h(
    'div',
    { class: 'bi-results' },
    pub.hist.length
      ? h(
          'ol',
          { class: 'bi-stripes', attrs: { 'aria-label': 'Round by round' } },
          ...pub.hist.map((r, i) => {
            const end = ending(r.how);
            const li = h(
              'li',
              { class: `bi-stripe ${end}` },
              end === 'caught' ? runs() : null,
              h('span', { class: 'bi-stripe-no', text: String(i + 1), attrs: { 'aria-label': `Round ${i + 1}` } }),
              h('span', { class: 'bi-stripe-word' }, h('small', { text: topicAt(r.topic).name }), fit(h('b', { text: pastWord(r) }), pastWord(r), 'syne')),
              h('span', { class: 'bi-stripe-who' }, h('b', { text: list(r.blenders.map(name)) }), h('em', { text: `${ENDING[end].mark} ${ENDING[end].text}` })),
            );
            li.style.setProperty('--c', strokeColor(i));
            li.style.setProperty('--d', `${i * 120}ms`);
            return li;
          }),
        )
      : null,
    scoreList(players, pub, { me: localSeats.length === 1 ? localSeats[0]! : null }),
  );
}
