/**
 * Closing credits: everybody once, best first (ties share a rank), with their best scene. The list rolls like the end of
 * a film and then stands still; "Skip" stops it at once. It never rolls with reduced motion.
 */
import { h } from '../../ui/dom';
import type { PlayerInfo, ResultsCtx, Seat } from '../types';
import { face, studioTag } from './art';
import { winners, type APub, type Scene } from './engine';
import { plural, ranksOf, studio } from './studios';

export const seconds = (ms: number): string => plural(Math.max(1, Math.round(ms / 1000)), 'second');

function sceneLine(sc: Scene | null, players: PlayerInfo[], teams: boolean): (HTMLElement | string)[] {
  if (!sc) return ['No turn on stage'];
  const how = !sc.ok ? 'nobody guessed it' : sc.by >= 0 ? `${players[sc.by]?.name ?? '?'} got it in ${seconds(sc.ms)}` : `${teams ? 'guessed' : 'somebody got it'} in ${seconds(sc.ms)}`;
  return [h('q', { text: sc.w }), ` ${how}`];
}

export function renderResults({ pub, players, localSeats }: ResultsCtx<APub>): HTMLElement {
  const teams = pub.mode === 'teams';
  const me = localSeats.length === 1 ? localSeats[0]! : -1;
  const won = winners(pub);
  const row = (seat: Seat, rank: number | null, score: number | null) =>
    h(
      'li',
      { class: `aio-credit${rank !== null && won.includes(seat) ? ' won' : ''}${seat === me ? ' me' : ''}` },
      rank === null ? null : h('span', { class: 'aio-rank', text: pub.early[seat] ? '-' : String(rank) }),
      face(seat),
      h('span', { class: 'aio-credit-text' }, h('b', { text: `${players[seat]?.name ?? '?'}${seat === me ? ' (you)' : ''}${pub.early[seat] ? ' (left early)' : ''}` }), h('small', {}, ...sceneLine(pub.best?.[seat] ?? null, players, teams))),
      score === null ? null : h('span', { class: 'aio-credit-score', text: String(score), attrs: { 'aria-label': plural(score, 'point') } }),
    );

  const list = h('ol', { class: 'aio-credits' });
  if (teams) {
    const ranks = ranksOf(pub.teamScores);
    const order = pub.teamScores.map((_, t) => t).sort((a, b) => ranks[a]! - ranks[b]! || a - b);
    for (const t of order) {
      const box = h(
        'li',
        { class: `aio-credit-team${won.includes(t) ? ' won' : ''}` },
        h('div', { class: 'aio-credit-head' }, h('span', { class: 'aio-rank', text: String(ranks[t]) }), studioTag(t), h('span', { class: 'aio-credit-score', text: String(pub.teamScores[t]), attrs: { 'aria-label': plural(pub.teamScores[t]!, 'point') } })),
        h('ol', { class: 'aio-credits' }, ...players.filter((p) => pub.teamOf[p.seat] === t).map((p) => row(p.seat, null, null))),
      );
      box.style.setProperty('--team', studio(t).color);
      list.append(box);
    }
  } else {
    // People who left before the end stand below the others and take no rank.
    const ranks = ranksOf(pub.scores.map((v, i) => (pub.early[i] ? -1 : v)));
    const order = players.map((p) => p.seat).sort((a, b) => ranks[a]! - ranks[b]! || a - b);
    list.append(...order.map((s) => row(s, ranks[s]!, pub.scores[s]!)));
  }

  const roll = h('div', { class: 'aio-roll' }, list);
  const root = h('section', { class: 'aio-results', attrs: { 'aria-label': 'Closing credits' } }, h('div', { class: 'aio-results-head' }, h('h3', { text: 'Cast and best scenes' })), roll);
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || players.length < 2) return root;

  const skip = h('button', { class: 'btn small', text: 'Skip credits', attrs: { type: 'button' } });
  root.querySelector('.aio-results-head')!.append(skip);
  root.classList.add('rolling');
  const secs = Math.min(18, 5 + players.length * 1.1);
  root.style.setProperty('--roll', `${secs}s`);
  const stop = () => {
    root.classList.remove('rolling');
    skip.remove();
  };
  skip.addEventListener('click', stop);
  roll.addEventListener('click', stop);
  list.addEventListener('animationend', (e) => e.target === list && stop());
  return root;
}
