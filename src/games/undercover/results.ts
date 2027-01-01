/** Results: the final table once (ties share a place), then the log of the night, round by round. */
import { avatar } from '../../party/avatar';
import { h } from '../../ui/dom';
import type { ResultsCtx, Seat } from '../types';
import type { UCPub } from './engine';
import { headline, placeName, story, wonBy } from './words';

export function renderResults({ pub, players, localSeats }: ResultsCtx<UCPub>): HTMLElement {
  const me = localSeats.length === 1 ? localSeats[0]! : -1;
  const name = (s: Seat): string => players[s]?.name ?? '?';
  const rank = (s: Seat): number => 1 + pub.scores.filter((v) => v > pub.scores[s]!).length;
  const order = players.map((p) => p.seat).sort((a, b) => rank(a) - rank(b) || a - b);
  const spyRounds = (s: Seat): number => pub.hist.filter((r) => r.spies.includes(s)).length;
  const sub = (s: Seat): string => [pub.gone[s] ? 'left early' : '', spyRounds(s) ? `spy ${spyRounds(s) === 1 ? 'once' : spyRounds(s) === 2 ? 'twice' : `${spyRounds(s)} times`}` : ''].filter(Boolean).join(', ');
  return h(
    'div',
    { class: 'uc-results' },
    h(
      'ol',
      { class: `uc-table${players.length > 12 ? ' many' : ''}` },
      ...order.map((s) =>
        h(
          'li',
          { class: `${rank(s) === 1 && pub.scores[s]! > 0 ? 'top ' : ''}${s === me ? 'me' : ''}`.trim() },
          h('span', { class: 'uc-place-no', text: String(rank(s)) }),
          avatar(name(s), s, 'sm'),
          h('span', { class: 'uc-table-name' }, h('b', { text: name(s) }), sub(s) ? h('small', { text: sub(s) }) : null),
          h('strong', { text: String(pub.scores[s]) }),
        ),
      ),
    ),
    pub.hist.length ? h('h4', { text: 'Who fooled whom' }) : null,
    h(
      'ol',
      { class: 'uc-log' },
      ...pub.hist.map((r, i) => {
        const w = wonBy(r);
        return h(
          'li',
          {},
          h('div', { class: 'uc-log-head' }, h('span', { text: `Round ${i + 1}` }), h('b', { text: placeName(r.loc) }), h('em', { class: w, text: w === 'spies' ? (r.spies.length === 1 ? 'Spy escaped' : 'Spies escaped') : w === 'others' ? 'Spy caught' : 'No points' })),
          h('p', {}, h('b', { text: `${headline(r, name).replace(/[.!]$/, '')}. ` }), story(r, name)),
        );
      }),
    ),
  );
}
