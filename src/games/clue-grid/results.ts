/** Results: why it ended, the finished chart of every round, and each clue with what it dug up. */
import { h } from '../../ui/dom';
import type { ResultsCtx, Seat } from '../types';
import { fitSize, nice, sym, symOf } from './art';
import { CREWS, type CGPub, type Clue, type PastRound, type RoundResult } from './engine';

export const numText = (n: number | null): string => (n === null ? '∞' : String(n));

/** Why a round ended, with the name of whoever dug the last tile. */
export function roundReason(r: RoundResult, name: (s: Seat) => string, log: readonly Clue[], key: readonly number[]): string {
  const win = CREWS[r.winner];
  const lose = CREWS[r.winner === 0 ? 1 : 0];
  if (r.how === 'trap') return `${r.by === null ? `The ${lose.name}` : name(r.by)} dug up the whirlpool.`;
  if (r.how === 'forfeit') return `The ${lose.name} has too few players left.`;
  // The last tile can also be dug by the other crew, by mistake.
  const last = log[log.length - 1];
  const gift = last && last.team !== r.winner && last.dug.length > 0 && key[last.dug[last.dug.length - 1]!] === r.winner;
  if (gift) return `${r.by === null ? `The ${lose.name}` : name(r.by)} dug up the last treasure of the ${win.name}.`;
  return `The ${win.name} found all its treasure.`;
}

/** Clue rows: "Harbour 3" and the tiles it dug up, in order. */
export function clueList(log: readonly Clue[], words: readonly string[], kinds: readonly number[], name: (s: Seat) => string): HTMLElement {
  if (!log.length) return h('p', { class: 'cg-none', text: 'No clues yet.' });
  return h(
    'ol',
    { class: 'cg-clues' },
    ...log.map((c) =>
      h(
        'li',
        { class: `cg-row t${c.team}` },
        h('span', { class: 'cg-row-head' }, sym(symOf(c.team)), h('b', { class: 'cg-row-word', text: c.word }), h('b', { class: 'cg-row-num', text: numText(c.num) }), h('small', { text: name(c.by) })),
        h('span', { class: 'cg-row-dug' }, ...(c.dug.length ? c.dug.map((i) => h('span', { class: `cg-bit r${kinds[i]}` }, sym(symOf(kinds[i]!)), nice(words[i]!))) : [h('small', { text: 'nothing dug' })])),
      ),
    ),
  );
}

/** A finished chart: dug tiles are filled in, the rest only tinted; the last dig is marked. */
export function miniChart(r: PastRound): HTMLElement {
  const lastClue = r.log[r.log.length - 1];
  const last = r.result.how === 'forfeit' ? -1 : (lastClue?.dug[lastClue.dug.length - 1] ?? -1);
  return h(
    'div',
    { class: 'cg-mini', attrs: { role: 'img', 'aria-label': `Finished chart: ${r.words.map((w, i) => `${nice(w)} ${KIND[r.key[i]!]}`).join(', ')}` } },
    ...r.words.map((w, i) => {
      const dug = r.dug.includes(i);
      const word = h('b', { text: nice(w) });
      word.style.fontSize = `${Math.max(11, fitSize(nice(w), 56, 14))}px`;
      return h('span', { class: `cg-mt ${dug ? 'r' : 'k'}${r.key[i]}${i === last ? ' last' : ''}` }, sym(symOf(r.key[i]!)), word);
    }),
  );
}

export const KIND = ['Coral treasure', 'Tide treasure', 'empty sand', 'whirlpool'];

export function renderResults(ctx: ResultsCtx<CGPub>): HTMLElement {
  const { pub, players } = ctx;
  const name = (s: Seat) => players[s]?.name ?? 'Someone';
  const rounds = pub.past;
  const view = h('div', { class: 'cg-res-round' });
  const tabs = h('div', { class: 'cg-tabs', attrs: { role: 'tablist', 'aria-label': 'Rounds' } });
  const show = (n: number) => {
    const r = rounds[n]!;
    Array.from(tabs.children).forEach((t, i) => t.setAttribute('aria-selected', String(i === n)));
    view.replaceChildren(
      h('p', { class: `cg-why t${r.result.winner}` }, sym(symOf(r.result.how === 'trap' ? 3 : r.result.winner)), h('span', null, h('b', { text: `${CREWS[r.result.winner].name} won${rounds.length > 1 ? ` round ${n + 1}` : ''}. ` }), roundReason(r.result, name, r.log, r.key))),
      h('div', { class: 'cg-res-cols' }, h('div', null, miniChart(r), h('p', { class: 'cg-cap', text: 'Pale tiles were never dug up. The gold ring marks the last dig.' })), clueList(r.log, r.words, r.key, name)),
    );
  };
  rounds.forEach((r, i) =>
    tabs.append(h('button', { class: `cg-tab t${r.result.winner}`, attrs: { type: 'button', role: 'tab', 'aria-label': `Round ${i + 1}, won by the ${CREWS[r.result.winner].name}` }, on: { click: () => show(i) } }, `Round ${i + 1}`, sym(symOf(r.result.winner)))),
  );
  if (rounds.length) show(rounds.length - 1);
  const crew = (t: 0 | 1) =>
    h(
      'li',
      { class: `cg-crewline t${t}` },
      sym(symOf(t)),
      h('span', null, h('b', { text: CREWS[t].name }), h('small', { text: players.filter((p) => pub.team[p.seat] === t).slice(0, 16).map((p) => p.name).join(', ') })),
      h('b', { class: 'cg-crew-score', text: pub.rounds > 1 ? `${pub.wins[t]} ${pub.wins[t] === 1 ? 'round' : 'rounds'}` : pub.left[t] ? `${pub.left[t]} left` : 'all found' }),
    );
  return h('div', { class: 'cg-results' }, h('ul', { class: 'cg-crewlines' }, crew(0), crew(1)), rounds.length > 1 ? tabs : null, view);
}
