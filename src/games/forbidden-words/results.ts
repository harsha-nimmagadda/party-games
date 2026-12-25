/** The case file: both scores once, then what every describer cleared, skipped and got buzzed on. */
import { h } from '../../ui/dom';
import type { PlayerInfo, ResultsCtx } from '../types';
import { RES_MARK, RES_WORD, teamLabel, teamMark } from './art';
import { CARDS } from './cards';
import { unpackCard, type FWPub, type HistRow, type Res } from './engine';
import { TEAMS } from './teams';

const points = (n: number): string => `${n} point${Math.abs(n) === 1 ? '' : 's'}`;

function scores(pub: FWPub): HTMLElement {
  return h(
    'div',
    { class: 'fw-final' },
    ...[0, 1].map((t) => {
      const won = pub.winner === t;
      const el = h('div', { class: `fw-final-t${won ? ' won' : ''}` }, teamLabel(t), h('b', { text: String(pub.scores[t]) }), h('small', { text: won ? 'Winner' : pub.winner === 2 ? 'Level' : pub.scores[t] === 1 ? 'point' : 'points' }));
      el.style.setProperty('--tc', TEAMS[t]!.color);
      return el;
    }),
  );
}

/** One page per describer (and team, if they were moved), in order of appearance. */
function pages(hist: HistRow[]): { d: number; t: number; p: number; c: [number, Res][] }[] {
  const out = new Map<string, { d: number; t: number; p: number; c: [number, Res][] }>();
  for (const r of hist) {
    const key = `${r.d}:${r.t}`;
    const page = out.get(key) ?? { d: r.d, t: r.t, p: 0, c: [] };
    page.p += r.p;
    page.c.push(...r.c.map(unpackCard));
    out.set(key, page);
  }
  return [...out.values()].sort((a, b) => b.p - a.p);
}

export function caseFile(pub: FWPub, players: PlayerInfo[]): HTMLElement {
  const list = pages(pub.hist ?? []);
  if (list.length === 0) return h('p', { class: 'fw-note', text: 'No files were opened.' });
  return h(
    'div',
    { class: 'fw-case' },
    ...list.map((pg) =>
      h(
        'section',
        { class: 'fw-page' },
        h('h3', null, teamMark(pg.t), h('span', { class: 'fw-page-n', text: players[pg.d]?.name ?? '?' }), h('b', { text: points(pg.p) })),
        ...([0, 2, 1, 3, 4] as Res[]).map((r) => {
          const words = pg.c.filter((c) => c[1] === r);
          if (words.length === 0) return null;
          return h('p', { class: `fw-page-r r${r}` }, h('strong', null, h('i', { text: RES_MARK[r], attrs: { 'aria-hidden': 'true' } }), `${RES_WORD[r]} ${words.length}`), h('span', { text: words.map((c) => CARDS[c[0]]?.w ?? '?').join(', ') }));
        }),
      ),
    ),
  );
}

export function renderResults({ pub, players }: ResultsCtx<FWPub>): HTMLElement {
  return h('div', { class: 'fw-results' }, scores(pub), h('h3', { class: 'fw-h', text: 'The case file' }), caseFile(pub, players));
}
