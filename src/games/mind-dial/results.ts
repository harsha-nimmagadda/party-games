/** Results: the scoreboard (once, with shared ranks and average misses) or the co-op rating, and the best clue. */
import { avatar } from '../../party/avatar';
import { h } from '../../ui/dom';
import type { PlayerInfo, ResultsCtx, Seat } from '../types';
import { bestClue, points, ranksOf, rating, TEAMS, type MDLog, type MDPub } from './engine';
import { SPECTRA } from './spectra';

/** 104 tenths -> "10.4", 70 -> "7". */
export const tenths = (x: number): string => (x % 10 ? (x / 10).toFixed(1) : String(x / 10));

const LIMIT = 12;

/** A small printed scale: the station, and where the needles landed on average. */
function strip(e: MDLog): HTMLElement {
  const zone = h('i', { class: 'st' });
  const a = Math.max(0, e.target - 4.5);
  zone.style.left = `${a}%`;
  zone.style.width = `${Math.min(100, e.target + 4.5) - a}%`;
  const el = h('div', { class: 'md-strip', attrs: { 'aria-hidden': 'true' } }, zone);
  if (e.at >= 0) {
    const at = h('i', { class: 'at' });
    at.style.left = `${e.at}%`;
    el.append(at);
  }
  return el;
}

function clueCard(e: MDLog, players: PlayerInfo[], title: string, coop: boolean): HTMLElement {
  const [l, r] = SPECTRA[e.spec]!;
  const worth = coop ? points(e.pts / 10) : `${tenths(e.pts)} points on average`;
  return h(
    'section',
    { class: 'md-best' },
    h('div', { class: 'md-label', text: title }),
    h('div', { class: 'md-best-clue', text: `“${e.clue}”` }),
    h('div', { class: 'md-best-by', text: `by ${players[e.reader]?.name ?? '?'} · ${worth}` }),
    strip(e),
    h('div', { class: 'md-best-ends' }, h('span', { text: l }), h('span', { text: r })),
  );
}

const missText = (m: number): string => (m < 0 ? 'no guesses' : `${tenths(m)} off on average`);

function row(p: PlayerInfo, rank: number | null, miss: number, score: number | null, o: { won: boolean; me: boolean; i: number }): HTMLElement {
  const li = h(
    'li',
    { class: `md-row${o.won ? ' won' : ''}${o.me ? ' me' : ''}` },
    rank === null ? null : h('span', { class: 'md-rank', text: String(rank) }),
    avatar(p.name, p.seat, 'sm'),
    h('span', { class: 'md-row-name' }, h('b', { text: o.me ? `${p.name} (you)` : p.name }), h('small', { text: missText(miss) })),
    score === null ? null : h('span', { class: 'md-row-score', text: String(score) }),
  );
  li.style.setProperty('--d', `${Math.min(o.i, 12) * 60}ms`);
  return li;
}

export function renderResults({ pub, outcome, players, localSeats }: ResultsCtx<MDPub>): HTMLElement {
  const log = pub.log ?? [];
  const miss = pub.miss ?? [];
  const best = bestClue(log);
  const me = localSeats.length === 1 ? localSeats[0]! : -1;
  const side = h('div', { class: 'md-res-a' });
  const main = h('div', { class: 'md-res-b' });
  const out = h('div', { class: 'md-results' }, side, main);

  if (pub.coop) {
    const r = rating(pub.coop.score, pub.coop.max);
    const meter = h('div', { class: 'md-meter', attrs: { role: 'img', 'aria-label': `Signal ${r.level} of 5` } }, ...[1, 2, 3, 4, 5].map((i) => h('i', { class: i <= r.level ? 'on' : '' })));
    const misses = log.filter((e) => e.miss >= 0);
    const avg = misses.length ? Math.round(misses.reduce((a, e) => a + e.miss, 0) / misses.length) : -1;
    side.append(h('div', { class: 'md-rating' }, meter, h('div', {}, h('b', { text: `Signal ${r.level} of 5` }), h('span', { text: avg < 0 ? 'No guesses' : `Your needle was ${tenths(avg)} off on average` }))));
    if (best) side.append(clueCard(best, players, 'Best clue', true));
    main.append(
      h('div', { class: 'md-label', text: 'Every clue tonight' }),
      h(
        'ol',
        { class: 'md-log' },
        ...log.map((e) => h('li', {}, avatar(players[e.reader]?.name ?? '?', e.reader, 'sm'), h('span', { class: 'md-row-name' }, h('b', { text: `“${e.clue}”` }), h('small', { text: `${players[e.reader]?.name ?? '?'} · ${missText(e.miss).replace(' on average', '')}` })), h('span', { class: 'md-row-score', text: String(e.pts / 10) }))),
      ),
    );
    return out;
  }

  if (best) side.append(clueCard(best, players, 'Best clue', false));
  if (pub.team && pub.teamScores) {
    const ranks = ranksOf(pub.teamScores);
    const order = [0, 1].sort((a, b) => ranks[a]! - ranks[b]! || a - b);
    for (const t of order) {
      const seats = players.filter((p) => pub.team![p.seat] === t);
      const head = h('div', { class: 'md-team-head' }, h('span', { class: 'md-rank', text: String(ranks[t]) }), h('b', { text: TEAMS[t]!.name }), h('span', { class: 'md-row-score', text: String(pub.teamScores[t]) }));
      const box = h('section', { class: 'md-team-box' }, head, h('ol', { class: 'md-list' }, ...seats.map((p, i) => row(p, null, miss[p.seat] ?? -1, null, { won: false, me: p.seat === me, i }))));
      box.style.setProperty('--team', TEAMS[t]!.color);
      main.append(box);
    }
    return out;
  }
  const ranks = ranksOf(pub.scores);
  const order = players.map((p) => p.seat).sort((a, b) => ranks[a]! - ranks[b]! || a - b);
  const shown = order.length > LIMIT + 4 ? order.slice(0, LIMIT) : order;
  const mk = (s: Seat, i: number) => row(players[s]!, ranks[s]!, miss[s] ?? -1, pub.scores[s] ?? 0, { won: outcome.winners.includes(s), me: s === me, i });
  const list = h('ol', { class: 'md-list' }, ...shown.map(mk));
  if (shown.length < order.length) {
    if (me >= 0 && !shown.includes(me)) list.append(mk(me, LIMIT));
    const left = order.length - list.childElementCount;
    list.append(h('li', { class: 'md-more', text: `and ${left} more` }));
  }
  main.append(list);
  return out;
}
