/** The end: the best doodle in a frame, the gold stars, and every book to leaf through again. */
import { h } from '../../ui/dom';
import type { PlayerInfo, ResultsCtx, Seat } from '../types';
import { star } from './art';
import { answers, FlipBook, Names, page, starTag } from './book';
import type { DTPub } from './engine';
import { bestCopy } from './memory';

/** Most stars first; equal numbers share a rank. */
function standings(players: PlayerInfo[], scores: number[], names: Names, gone: boolean[]): HTMLElement {
  const order = players.map((p) => p.seat).sort((a, b) => scores[b]! - scores[a]! || a - b);
  const top = scores[order[0]!]!;
  return h(
    'ol',
    { class: 'dt-marks' },
    ...order.map((s: Seat) =>
      h(
        'li',
        { class: `dt-mark${scores[s] === top ? ' top' : ''}${s === names.me ? ' me' : ''}` },
        h('span', { class: 'dt-mark-rank', text: String(1 + order.filter((o) => scores[o]! > scores[s]!).length) }),
        names.face(s),
        h('span', { class: 'dt-mark-name', text: names.of(s) }, gone[s] ? h('small', { text: ' (left)' }) : null),
        h('b', { class: 'dt-mark-n', attrs: { 'aria-label': `${scores[s]} star${scores[s] === 1 ? '' : 's'}` } }, star(), String(scores[s])),
      ),
    ),
  );
}

export function renderResults(ctx: ResultsCtx<DTPub>): HTMLElement {
  const { pub, players } = ctx;
  const names = new Names(players, ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null);
  const books = pub.books ?? [];
  if (!books.length) return h('div', { class: 'dt-results' });
  const flip = new FlipBook(pub.id, books, names);
  const reading = h('section', { class: 'dt-res-books' }, h('h3', { text: 'Read the books again' }), flip.el);
  const frames = pub.best.map((b) => {
    const at = books.findIndex((k) => k.owner === b.book);
    const e = books[at]!.e;
    const p = page(bestCopy(pub.id, b.book, b.entry, e[b.entry]!));
    p.el.append(starTag(b.stars));
    return h(
      'button',
      { class: 'dt-frame', attrs: { type: 'button', title: 'Open this book' }, on: { click: () => (flip.open(at, b.entry), reading.scrollIntoView({ block: 'nearest', behavior: 'smooth' })) } },
      h('span', { class: 'dt-frame-mat' }, p.el),
      h('span', { class: 'dt-frame-label' }, h('q', { text: answers(e, b.entry)?.v ?? '' }), ` by ${names.of(e[b.entry]!.by)}`),
    );
  });
  const stars = pub.scores.some((v) => v > 0);
  const best = frames.length ? h('section', { class: 'dt-res-best' }, h('h3', { text: frames.length > 1 ? 'Best doodles' : 'Best doodle' }), h('div', { class: `dt-frames n${frames.length}` }, ...frames)) : null;
  const marks = stars ? h('section', { class: 'dt-res-marks' }, h('h3', { text: 'Gold stars' }), standings(players, pub.scores, names, pub.gone)) : null;
  return h('div', { class: `dt-results${stars ? '' : ' plain'}` }, stars ? h('div', { class: 'dt-res-side' }, best, marks) : null, reading);
}
