/** The special edition: the winner's printed headlines on a front page, then everybody once, ties sharing a place. */
import { avatar } from '../../party/kit';
import { h } from '../../ui/dom';
import type { ResultsCtx } from '../types';
import type { FBPub } from './engine';
import { cardText, headline } from './page';

export function renderResults({ pub, outcome, players, localSeats }: ResultsCtx<FBPub>): HTMLElement {
  const me = localSeats.length === 1 ? localSeats[0]! : null;
  const name = (s: number) => players[s]?.name ?? '?';
  // Every winner's latest headline first, then older ones while there is room.
  const all = pub.wins ?? [];
  const latest = all.filter((w, i) => all.findIndex((x) => x.seat === w.seat) === i);
  const wins = [...latest, ...all.filter((w) => !latest.includes(w))].slice(0, 3);
  const many = outcome.winners.length > 1;
  const story = (w: (typeof wins)[number], lead: boolean) =>
    h('li', { class: lead ? 'lead' : '' }, headline(w.prompt, w.cards.map(cardText)), many ? h('small', { text: `by ${name(w.seat)}` }) : null);
  const rank = (s: number) => 1 + pub.scores.filter((v, i) => v > pub.scores[s]! && !pub.gone[i]).length;
  const rows = players
    .map((p) => p.seat)
    .sort((a, b) => Number(pub.gone[a]) - Number(pub.gone[b]) || pub.scores[b]! - pub.scores[a]! || a - b);
  return h(
    'section',
    { class: 'fb-final', attrs: { 'aria-label': 'Results' } },
    h(
      'div',
      { class: 'fb-page fb-special' },
      h('div', { class: 'fb-mast' }, h('b', { text: 'The Daily Blank' }), h('span', { class: 'fb-dateline' }, h('span', { text: 'Special edition' }), h('span', { text: pub.round === 1 ? '1 round' : `${pub.round} rounds` }))),
      outcome.winners.length
        ? h('p', { class: 'fb-special-by' }, ...outcome.winners.slice(0, 3).map((s) => avatar(name(s), s, 'sm')), h('b', { text: many ? 'Printed by the winners' : `Every front page by ${name(outcome.winners[0]!)}` }))
        : h('p', { class: 'fb-special-by' }, h('b', { text: 'Nothing was printed today.' })),
      wins.length ? h('ol', { class: 'fb-wins' }, ...wins.map((w, i) => story(w, i === 0))) : null,
    ),
    h(
      'ol',
      { class: 'fb-table' },
      ...rows.map((s) => {
        const gone = pub.gone[s]!;
        return h(
          'li',
          { class: `fb-row${outcome.winners.includes(s) ? ' won' : ''}${s === me ? ' me' : ''}` },
          h('span', { class: 'fb-rank', text: gone ? '\u2013' : String(rank(s)) }),
          avatar(name(s), s, 'sm'),
          h('span', { class: 'fb-row-name', text: s === me ? `${name(s)} (you)` : name(s) }),
          gone ? h('small', { text: 'left' }) : null,
          h('span', { class: 'fb-pts' }, h('b', { text: String(pub.scores[s]) }), pub.scores[s] === 1 ? ' point' : ' points'),
        );
      }),
    ),
  );
}
