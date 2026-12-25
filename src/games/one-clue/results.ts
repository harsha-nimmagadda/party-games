/** Results: the lit garden, one lantern per card won, and how every word went. */
import { h } from '../../ui/dom';
import type { PlayerInfo, ResultsCtx } from '../types';
import { garden, lantern } from './art';
import type { HistRow, OCPub } from './engine';

export function howItWent(x: HistRow, players: PlayerInfo[]): string {
  const who = x.s === null ? '' : (players[x.s]?.name ?? '?');
  switch (x.r) {
    case 'w':
      return `Lit by ${who}`;
    case 'l':
      return `Missed: ${who} said "${x.g ?? ''}"`;
    case 'p':
      return `Passed by ${who}`;
    case 'b':
      return 'Lost with the wrong guess before it';
  }
}

export function wordList(history: HistRow[], players: PlayerInfo[]): HTMLElement {
  return h(
    'ol',
    { class: 'oc-words' },
    ...history.map((x) => h('li', { class: `oc-wordrow ${x.r}` }, lantern(x.r), h('span', { class: 'oc-wordtext' }, h('b', { text: x.w }), h('small', { text: howItWent(x, players) })))),
  );
}

export function renderResults(ctx: ResultsCtx<OCPub>): HTMLElement {
  const { pub, players } = ctx;
  return h('div', { class: 'oc-results' }, garden(pub.history, pub.cards), pub.history.length ? h('h3', { class: 'oc-results-h', text: 'Your words' }) : null, wordList(pub.history, players));
}
