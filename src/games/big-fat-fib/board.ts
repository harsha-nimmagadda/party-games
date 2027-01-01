/** After the reveal: what I earned and why, the scores, and the whole catalogue (every label, who wrote it, who fell for it). */
import { h } from '../../ui/dom';
import type { PlayerInfo, Seat } from '../types';
import { nameList, plural } from '../_reveal/reveal';
import { face, print } from './art';
import { BORROWED_PTS, FOOL_PTS, ranking, times, TRUTH_PTS, type BFPub } from './engine';

/** See `ranking`. `delta` adds what the last round brought; at the end only the named winners get the brass row. */
export function standings(players: PlayerInfo[], scores: number[], opts: { delta?: number[] | null; gone: boolean[]; me: Seat | null; winners?: Seat[] }): HTMLElement {
  return h(
    'ol',
    { class: 'bf-scores' },
    ...ranking(scores, opts.gone).map(({ seat: s, rank }) => {
      const first = opts.winners ? opts.winners.includes(s) : rank === 1 && scores[s]! > 0;
      const d = opts.delta?.[s] ?? 0;
      const name = players[s]?.name ?? '?';
      return h(
        'li',
        { class: `bf-score${first ? ' first' : ''}${s === opts.me ? ' me' : ''}${opts.gone[s] ? ' left' : ''}` },
        h('b', { class: 'bf-rank', text: rank === null ? '–' : String(rank) }),
        face(name, s),
        h('span', { class: 'bf-score-name', text: name }),
        s === opts.me || opts.gone[s] ? h('span', { class: 'bf-score-tag', text: opts.gone[s] ? '(left)' : '(you)' }) : null,
        opts.delta ? h('span', { class: `bf-score-d${d ? '' : ' none'}`, text: d ? `+${d}` : '0' }) : null,
        h('b', { class: 'bf-score-n', text: String(scores[s] ?? 0) }),
      );
    }),
  );
}

export class Board {
  readonly el: HTMLElement;
  private sum = h('p', { class: 'bf-mysum' });
  private tabs: [HTMLButtonElement, HTMLButtonElement];
  private scores = h('div', { class: 'bf-pane' });
  private list = h('div', { class: 'bf-pane' });
  private likes = new Map<number, HTMLButtonElement>();
  private key = '';

  constructor(
    private players: PlayerInfo[],
    private onLike: (a: number) => void,
  ) {
    const tab = (i: 0 | 1, text: string) => h('button', { class: 'bf-tab', text, attrs: { type: 'button', role: 'tab' }, on: { click: () => this.show(i) } });
    this.tabs = [tab(0, 'Scores'), tab(1, 'All labels')];
    this.el = h('div', { class: 'bf-board' }, this.sum, h('div', { class: 'bf-tabs', attrs: { role: 'tablist' } }, ...this.tabs), h('div', { class: 'bf-panes' }, this.scores, this.list));
    this.show(0);
  }

  private show(i: 0 | 1): void {
    this.el.dataset.tab = String(i);
    this.tabs.forEach((t, k) => t.setAttribute('aria-selected', String(k === i)));
  }

  update(key: string, pub: BFPub, me: Seat | null): void {
    if (key !== this.key) {
      this.key = key;
      this.show(0);
      this.sum.textContent = this.mine(pub, me);
      this.scores.replaceChildren(standings(this.players, pub.scores, { delta: pub.delta, gone: pub.gone, me }));
      this.likes.clear();
      this.list.replaceChildren(h('ul', { class: 'bf-list' }, ...pub.reveals.map((r) => this.row(pub, r, me))));
    }
    for (const r of pub.reveals) {
      const b = this.likes.get(r.a);
      if (!b) continue;
      const on = me !== null && r.likes.includes(me);
      const own = me === null || r.authors.includes(me);
      b.textContent = r.likes.length || own ? `${on ? '♥' : '♡'} ${r.likes.length}` : '♡ Like';
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', `${on ? 'You like' : 'Like'} this fib, ${plural(r.likes.length, 'like')}`);
      b.disabled = own || on;
    }
  }

  private mine(pub: BFPub, me: Seat | null): string {
    if (me === null) return 'The round in numbers';
    const x = times(pub.round, pub.rounds);
    const parts: string[] = [];
    if (pub.reveals.some((r) => r.truth && r.pickers.includes(me))) parts.push(`+${TRUTH_PTS * x} for the truth`);
    const own = pub.reveals.find((r) => r.authors.includes(me));
    if (own && own.pickers.length) parts.push(`+${own.pickers.length * x * (own.half.includes(me) ? BORROWED_PTS : FOOL_PTS)} for fooling ${own.pickers.length === 1 ? (this.players[own.pickers[0]!]?.name ?? '?') : `${own.pickers.length} players`}`);
    return parts.length ? `You: ${nameList(parts)}` : 'No points for you in this round.';
  }

  private row(pub: BFPub, r: BFPub['reveals'][number], me: Seat | null): HTMLElement {
    const names = (seats: Seat[], tag: (s: Seat) => string = () => '') => nameList(seats.map((s) => (s === me ? 'you' : (this.players[s]?.name ?? '?')) + tag(s)));
    const n = r.pickers.length;
    const by = r.truth ? 'The museum\'s own label' : `By ${names(r.authors, (s) => (r.half.includes(s) ? ' (borrowed)' : ''))}`;
    const who = r.truth ? (n ? `Found by ${names(r.pickers)}` : 'Nobody found it') : n ? `Fooled ${names(r.pickers)}` : 'Fooled nobody';
    let like: HTMLButtonElement | null = null;
    if (!r.truth) {
      like = h('button', { class: 'bf-like', attrs: { type: 'button' }, on: { click: () => this.onLike(r.a) } });
      this.likes.set(r.a, like);
    }
    return h('li', { class: `bf-row ${r.truth ? 't' : 'f'}` }, print(r.truth), h('b', { class: 'bf-row-t', text: pub.answers[r.a] ?? '' }), h('span', { class: 'bf-row-s' }, h('span', { text: by }), h('span', { text: who })), like);
  }
}
