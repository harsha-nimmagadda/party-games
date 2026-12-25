/** The end of class: a wall with the drawings of the match, and the final marks. */
import { avatar } from '../../party/avatar';
import { h } from '../../ui/dom';
import { InkView, unpackSmall } from '../_ink/ink';
import type { PlayerInfo, ResultsCtx, Seat } from '../types';
import { WALL_CHARS, type SRPub, type WallItem } from './engine';
import { LOOK } from './look';

export const strokesOf = (w: WallItem) => unpackSmall(w.d, WALL_CHARS) ?? [];
export const gotText = (got: number, of: number): string => (got === 0 ? 'Nobody got it' : got === of && of > 1 ? 'Everyone got it' : `${got} of ${of} got it`);

/** Best first; equal scores share a rank. */
export function standings(players: PlayerInfo[], scores: number[], o: { delta?: number[]; me?: Seat | null; gone?: boolean[]; limit?: number } = {}): HTMLElement {
  const order = players.map((p) => p.seat).sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0) || a - b);
  const limit = o.limit ?? 100;
  const shown = order.slice(0, limit);
  if (o.me !== undefined && o.me !== null && !shown.includes(o.me)) shown.push(o.me);
  const top = scores[order[0]!] ?? 0;
  return h(
    'ol',
    { class: 'sr-marks' },
    ...shown.map((seat, i) => {
      const sc = scores[seat] ?? 0;
      const d = o.delta?.[seat] ?? 0;
      const rank = 1 + order.filter((x) => (scores[x] ?? 0) > sc).length;
      const li = h(
        'li',
        { class: `sr-mark${sc === top && top > 0 ? ' top' : ''}${o.me === seat ? ' me' : ''}${o.gone?.[seat] ? ' gone' : ''}` },
        h('span', { class: 'sr-mark-rank', text: String(rank) }),
        avatar(players[seat]?.name ?? '?', seat, 'sm'),
        h('span', { class: 'sr-mark-name', text: players[seat]?.name ?? '?' }, o.gone?.[seat] ? h('small', { text: ' (left)' }) : null),
        o.delta ? h('span', { class: `sr-mark-delta${d ? '' : ' none'}`, text: d ? `+${d}` : '' }) : null,
        h('b', { class: 'sr-mark-score', text: String(sc) }),
      );
      li.style.setProperty('--k', String(Math.min(i, 12)));
      return li;
    }),
    order.length > shown.length ? h('li', { class: 'sr-more', text: `and ${order.length - shown.length} more` }) : null,
  );
}

export function renderResults(ctx: ResultsCtx<SRPub>): HTMLElement {
  const { pub, players } = ctx;
  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const name = (s: Seat) => players[s]?.name ?? '?';
  const marks = h('section', { class: 'sr-res-marks' }, h('h3', { text: 'Final marks' }), standings(players, pub.scores, { me, gone: pub.gone }));
  if (!pub.wall.length) return h('div', { class: 'sr-results' }, h('p', { class: 'sr-empty', text: 'No drawings to hang up this time.' }), marks);

  const view = new InkView(LOOK);
  const word = h('b');
  const by = h('span');
  const big = h('button', { class: 'sr-frame big', attrs: { type: 'button', title: 'Draw it again' } }, h('span', { class: 'sr-frame-paper' }, view.el), h('span', { class: 'sr-frame-label', attrs: { 'aria-live': 'polite' } }, word, by));
  const thumbs = pub.wall.map((w, i) => {
    const small = new InkView(LOOK);
    small.set(strokesOf(w), null, true);
    const b = h('button', { class: 'sr-frame', attrs: { type: 'button', 'aria-label': `${w.word} by ${name(w.s)}` }, on: { click: () => show(i, true) } }, h('span', { class: 'sr-frame-paper' }, small.el));
    return b;
  });
  const show = (i: number, again: boolean) => {
    const w = pub.wall[i]!;
    view.set(strokesOf(w), null, true);
    if (again) view.replay(1800);
    word.textContent = w.word;
    by.textContent = `by ${name(w.s)}. ${gotText(w.got, w.of)}.`;
    big.setAttribute('aria-label', `${w.word} by ${name(w.s)}. Draw it again`);
    big.onclick = () => view.replay(1800);
    thumbs.forEach((t, k) => {
      t.classList.toggle('on', k === i);
      t.setAttribute('aria-pressed', String(k === i));
    });
    const t = thumbs[i]!;
    const row = t.parentElement;
    if (row) row.scrollLeft = t.offsetLeft - (row.clientWidth - t.offsetWidth) / 2;
  };
  const row = h('div', { class: 'sr-thumbs' }, ...thumbs);
  show(bestOf(pub.wall), false);
  const n = pub.wall.length;
  const wall = h(
    'section',
    { class: 'sr-res-wall' },
    h('h3', { text: 'The wall' }),
    big,
    n > 1 ? row : null,
    h('p', { class: 'sr-wall-note', text: n < pub.drawn ? `The ${n} best guessed of ${pub.drawn} drawings.` : n > 1 ? 'Tap a drawing to see it again.' : 'Tap it to see it drawn again.' }),
  );
  return h('div', { class: 'sr-results' }, wall, marks);
}

/** The drawing most of the class got (the first one on a tie). */
export function bestOf(wall: WallItem[]): number {
  let best = 0;
  wall.forEach((w, i) => {
    if (w.got / Math.max(1, w.of) > wall[best]!.got / Math.max(1, wall[best]!.of)) best = i;
  });
  return best;
}
