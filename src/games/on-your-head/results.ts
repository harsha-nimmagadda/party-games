/** Results: a medal stand for the best three places (ties share one), then everybody's score and cards. */
import { h } from '../../ui/dom';
import { avatar } from '../../party/avatar';
import type { ResultsCtx, Seat } from '../types';
import { mark, medal, medalName } from './art';
import { cardText } from './decks';
import type { OYPub } from './engine';
import { places, plural } from './words';

const SHOWN = 4;

export function renderResults({ pub, players, localSeats }: ResultsCtx<OYPub>): HTMLElement {
  const me = localSeats.length === 1 ? localSeats[0]! : -1;
  const rank = places(pub.scores.map((v, i) => (pub.gone[i] ? null : v)));
  const order = players.map((p) => p.seat).sort((a, b) => (rank[a] ?? 99) - (rank[b] ?? 99) || a - b);
  const label = (s: Seat): string => players[s]?.name ?? '?';
  const top = Math.max(0, ...pub.scores.filter((_, i) => !pub.gone[i]));

  const on = (place: number): Seat[] => order.filter((s) => rank[s] === place && pub.scores[s]! > 0);
  const step = (place: number): HTMLElement | null => {
    const seats = on(place);
    if (!seats.length) return null;
    const names = seats.length > SHOWN ? seats.slice(0, SHOWN - 1) : seats;
    return h(
      'li',
      { class: `oyh-step p${place}` },
      h('div', { class: 'oyh-step-who' }, ...names.map((s) => h('span', {}, seats.length > 1 ? null : avatar(players[s]!.name, s, 'sm'), h('b', { text: label(s) }))), names.length < seats.length ? h('small', { text: `and ${seats.length - names.length} more` }) : null),
      h('div', { class: 'oyh-step-block', attrs: { role: 'img', 'aria-label': `${medalName(place)} medal` } }, medal(place)),
    );
  };
  const steps = [2, 1, 3].map(step).filter((x) => x !== null);

  const cards = (s: Seat): HTMLElement => {
    const list = pub.hist?.[s] ?? [];
    if (!list.length) return h('p', { class: 'oyh-line', text: 'No cards.' });
    return h('ul', { class: 'oyh-cards' }, ...list.map((v) => h('li', { class: v % 2 ? 'got' : 'pass' }, mark(v % 2 ? 'got' : 'pass'), h('span', { text: cardText(Math.floor(v / 2)) }), h('i', { class: 'oyh-sr', text: v % 2 ? ', got it' : ', passed' }))));
  };
  const row = (s: Seat): HTMLElement =>
    h(
      'li',
      {},
      h(
        'details',
        { class: `oyh-player-cards${s === me ? ' me' : ''}` },
        h('summary', {}, h('span', { class: 'oyh-rank', text: rank[s] === null || top === 0 ? '-' : String(rank[s]) }), h('span', { class: 'oyh-who' }, h('b', { text: label(s) }), pub.gone[s] || s === me ? h('small', { text: s === me ? 'you' : 'left early' }) : null), h('span', { class: 'oyh-points', text: plural(pub.scores[s]!, 'point') })),
        cards(s),
      ),
    );
  const list = h('ol', { class: 'oyh-board' }, ...order.map(row));
  // Your own cards are open; on a shared phone the winner's are.
  const open = me >= 0 ? order.indexOf(me) : 0;
  const det = list.children[open]?.querySelector('details');
  if (det && players.length <= 6) det.open = true;

  return h('section', { class: 'oyh-results' }, steps.length ? h('ol', { class: `oyh-stand n${steps.length}`, attrs: { 'aria-label': 'Medals' } }, ...steps) : null, h('p', { class: 'oyh-line', text: 'Tap a name to see the cards.' }), list);
}
