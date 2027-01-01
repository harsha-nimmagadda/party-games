/** Results: who everybody was and what became of them, then the story night by night. */
import { h } from '../../ui/dom';
import { shortList } from '../_secret/count';
import type { ResultsCtx, Seat } from '../types';
import { roleMark } from './art';
import { WOLF, type WWPub } from './engine';
import { bestNose, fate, plural, ROLE_INFO, story, voteGroups } from './words';

export function renderResults({ pub, players, localSeats }: ResultsCtx<WWPub>): HTMLElement {
  const me = localSeats.length === 1 ? localSeats[0]! : -1;
  const name = (s: Seat): string => (players[s]?.name ?? '?').replace(/\s+/g, '\u00a0');
  const side = (wolves: boolean): HTMLElement => {
    const won = (pub.winner === 'wolves') === wolves;
    const seats = players
      .map((p) => p.seat)
      .filter((s) => (pub.roles[s] === WOLF) === wolves)
      .sort((a, b) => Number(pub.gone[a]) - Number(pub.gone[b]) || Number(pub.roles[b]! > 0) - Number(pub.roles[a]! > 0) || a - b);
    return h(
      'section',
      { class: `ww-side${won ? ' won' : ''}` },
      h('h4', {}, wolves ? 'The pack' : 'The village', won ? h('em', { text: 'won' }) : null),
      h(
        'ul',
        {},
        ...seats.map((s) =>
          h('li', { class: s === me ? 'me' : '' }, roleMark(pub.roles[s]!), h('span', {}, h('b', { text: name(s) }), h('small', { text: `${ROLE_INFO[pub.roles[s]!]!.name}, ${fate(pub, s, name)}${s === me ? ' (you)' : ''}` }))),
        ),
      ),
    );
  };
  const nose = bestNose(pub);
  return h(
    'div',
    { class: 'ww-results' },
    side(pub.winner === 'wolves'),
    side(pub.winner !== 'wolves'),
    nose ? h('p', { class: 'ww-nose', text: `Best nose among the villagers: ${shortList(nose.seats.map(name))}, who suspected a werewolf in ${nose.hit} of ${plural(nose.all, 'night', 'nights')}.` }) : null,
    pub.log?.length ? h('h4', { text: 'The story' }) : null,
    h(
      'ol',
      { class: 'ww-story' },
      ...story(pub, name).map((c) =>
        h(
          'li',
          { class: c.night ? 'night' : 'day' },
          h('h5', { text: c.title }),
          ...c.lines.map((t) => h('p', { text: t })),
          c.votes ? h('p', { class: 'ww-who' }, ...voteGroups(c.votes, () => false).flatMap((g, i) => [i ? '; ' : '', h('b', { text: g.target < 0 ? 'Nobody' : name(g.target) }), ` from ${shortList(g.voters.map(name), 99)}`]), '.') : null,
        ),
      ),
    ),
  );
}
