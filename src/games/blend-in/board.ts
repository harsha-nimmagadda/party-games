/** The pieces of the table: the chart of 16 words, the wall of clues, the count and the scores. */
import { avatar } from '../../party/avatar';
import { h } from '../../ui/dom';
import type { PlayerInfo, Seat } from '../types';
import { brushArt, drops, SHADES, strokeColor } from './art';
import { SAID, topicAt, type BIPub } from './engine';
import { fit } from './type';
import { ranking, votes } from './words';

/**
 * The 16 words as paint cards. Colours follow the place on the chart only. `pick` makes them buttons (the last guess);
 * `secret` and `wrong` are only known, and only passed, once the round is over.
 */
export function chart(topic: number, o: { pick?: (cell: number) => void; picked?: number | null; secret?: number; wrong?: number[]; deal?: boolean } = {}): HTMLElement {
  return h(
    'div',
    { class: `bi-chart${o.deal ? ' deal' : ''}`, attrs: { role: 'group', 'aria-label': `The chart: ${topicAt(topic).name}` } },
    ...topicAt(topic).words.map((w, i) => {
      const inner = [h('i', { attrs: { 'aria-hidden': 'true' } }), fit(h('span', { text: w }), w)];
      const cls = `bi-card${o.secret === i ? ' secret' : ''}${o.wrong?.includes(i) ? ' wrong' : ''}${o.picked === i ? ' on' : ''}${w.split(' ').length > 2 ? ' three' : ''}${w.split(/[\s-]/).some((x) => x.length > 12) ? ' long' : ''}`;
      const el = o.pick ? h('button', { class: cls, attrs: { type: 'button', 'aria-pressed': String(o.picked === i) }, on: { click: () => o.pick!(i) } }, ...inner) : h('div', { class: cls }, ...inner);
      el.style.setProperty('--c', SHADES[Math.floor(i / 4)]![i % 4]!);
      el.style.setProperty('--d', `${i * 28}ms`);
      return el;
    }),
  );
}

/** What stands beside a name: the clue, or why there is none. */
export function clueOf(pub: BIPub, seat: Seat): { text: string; kind: 'clue' | 'none' | 'now' | 'wait' } {
  const i = pub.order.indexOf(seat);
  const c = pub.clues[i];
  if (c === SAID) return { text: 'said it ✓', kind: 'none' };
  if (c) return { text: c, kind: 'clue' };
  if (pub.gone[seat]) return { text: 'left the game', kind: 'none' };
  if (c === '') return { text: 'no clue', kind: 'none' };
  return pub.phase === 'clues' && pub.turn === i ? { text: pub.spoken ? 'speaking…' : 'choosing…', kind: 'now' } : { text: 'not yet', kind: 'wait' };
}

/** Everyone in turn order, each with their stroke of paint. `fresh`: the seat whose stroke is being painted now. */
export function wall(pub: BIPub, players: PlayerInfo[], o: { me: Seat | null; fresh?: Seat | null }): HTMLElement {
  return h(
    'ol',
    { class: `bi-wall${pub.order.length > 12 ? ' many' : ''}`, attrs: { 'aria-label': 'Clues' } },
    ...pub.order.map((seat, i) => {
      const c = clueOf(pub, seat);
      const name = players[seat]?.name ?? '?';
      const li = h(
        'li',
        { class: `${c.kind}${seat === o.fresh ? ' fresh' : ''}${pub.gone[seat] ? ' gone' : ''}` },
        h('span', { class: 'bi-who' }, avatar(name, seat, 'sm'), h('b', { text: seat === o.me ? `${name} (you)` : name })),
        h('span', { class: 'bi-clue' }, c.kind === 'now' ? brushArt() : null, fit(h('span', { text: c.text }), c.text)),
      );
      li.style.setProperty('--c', strokeColor(i));
      return li;
    }),
  );
}

/** The votes, dripping onto the suspects. Counts only: who voted for whom comes with the result. */
export function countList(pub: BIPub, players: PlayerInfo[]): HTMLElement {
  const v = pub.verdict!;
  const tied = v.kind === 'tie' ? (pub.revote?.cands ?? []) : [];
  const sure = [...pub.accused, ...(v.kind === 'tie' ? (pub.revote?.secured ?? []) : [])];
  const rows = players.map((p) => p.seat).filter((s) => v.counts[s]! > 0 || sure.includes(s));
  rows.sort((a, b) => v.counts[b]! - v.counts[a]! || a - b);
  return h(
    'ol',
    { class: 'bi-count' },
    ...rows.map((s) => {
      const tag = sure.includes(s) ? 'Accused' : tied.includes(s) ? 'Tied' : '';
      const li = h('li', { class: tag.toLowerCase() }, avatar(players[s]?.name ?? '?', s, 'sm'), h('b', { text: players[s]?.name ?? '?' }), tag ? h('em', { text: tag }) : null, drops(v.counts[s]!), h('strong', { text: votes(v.counts[s]!) }));
      li.style.setProperty('--c', strokeColor(Math.max(0, pub.order.indexOf(s))));
      return li;
    }),
  );
}

export function scoreList(players: PlayerInfo[], pub: Pick<BIPub, 'scores' | 'gone'>, o: { delta?: number[]; me: Seat | null }): HTMLElement {
  return h(
    'ol',
    { class: `bi-scores${players.length > 8 ? ' many' : ''}`, attrs: { 'aria-label': 'Scores' } },
    ...ranking(pub.scores, pub.gone).map(({ seat, place }) => {
      const name = players[seat]?.name ?? '?';
      const d = o.delta?.[seat] ?? 0;
      return h(
        'li',
        { class: `${place === 1 && pub.scores[seat]! > 0 ? 'top' : ''}${seat === o.me ? ' me' : ''}${place === null ? ' gone' : ''}`.trim() },
        h('span', { class: 'bi-place', text: place === null ? '–' : String(place) }),
        avatar(name, seat, 'sm'),
        h('span', { class: 'bi-score-name' }, h('b', { text: name }), place === null ? h('small', { text: 'left the game' }) : null),
        d > 0 ? h('em', { text: `+${d}` }) : null,
        h('strong', { text: String(pub.scores[seat]) }),
      );
    }),
  );
}
