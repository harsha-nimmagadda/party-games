/** The end of a round: the board clatters to the place, the tickets turn over, then the story and the points. */
import { avatar } from '../../party/avatar';
import { h } from '../../ui/dom';
import type { PlayerInfo, Seat } from '../types';
import type { RoundResult, UCPub } from './engine';
import { FlapLine } from './flaps';
import { play } from './sounds';
import { headline, placeName, plural, reason, story } from './words';

const SPIN = 9;

export class RoundShow {
  readonly top: HTMLElement;
  readonly body: HTMLElement;
  /** Everything has been shown. */
  done = false;
  private flaps = new FlapLine();
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(r: RoundResult, pub: UCPub, players: PlayerInfo[], me: Seat | null, onDone: () => void) {
    const name = (s: Seat): string => players[s]?.name ?? '?';
    // The suspect first (even when they were innocent), then the spies.
    const turned = [...new Set([...(r.who === null ? [] : [r.who]), ...r.spies])];
    const tickets = h(
      'div',
      { class: `uc-turned n${turned.length}` },
      ...turned.map((s) => {
        const spy = r.spies.includes(s);
        return h('div', { class: 'uc-turn' }, h('div', { class: 'uc-turn-front' }, avatar(name(s), s, 'sm'), h('b', { text: name(s) })), h('div', { class: `uc-turn-back${spy ? ' spy' : ''}` }, h('b', { text: name(s) }), h('em', { text: spy ? 'Spy' : 'Not a spy' })));
      }),
    );
    this.flaps.set('');
    this.top = h('section', { class: 'uc-round', attrs: { 'aria-live': 'polite' } }, h('p', { class: 'uc-kicker', text: 'The place was' }), this.flaps.el, tickets, h('div', { class: 'uc-story' }, h('h3', { text: headline(r, name) }), h('p', { text: story(r, name) })));
    this.body = h('section', { class: 'uc-after' }, h('p', { class: 'uc-reason', text: reason(r) }), pointsList(r, pub, players, me), ballots(r, name));
    const at = (ms: number, run: () => void): void => void this.timers.push(setTimeout(run, ms));
    at(150, () => {
      play('flaps');
      this.flaps.spin(placeName(r.loc), SPIN);
    });
    const landed = 150 + this.flaps.spinMs(SPIN);
    at(landed + 300, () => {
      tickets.classList.add('turned');
      play('stamp');
    });
    at(landed + 1100, () => {
      this.top.classList.add('told');
      this.body.classList.add('told');
      this.done = true;
      onDone();
    });
  }

  destroy(): void {
    this.timers.forEach(clearTimeout);
    this.flaps.stop();
  }
}

/** Points of this round and the total so far, best total first; equal totals share a place. */
function pointsList(r: RoundResult, pub: UCPub, players: PlayerInfo[], me: Seat | null): HTMLElement {
  const order = players.map((p) => p.seat).sort((a, b) => pub.scores[b]! - pub.scores[a]! || a - b);
  return h(
    'ol',
    { class: 'uc-points' },
    ...order.map((s) => {
      const d = r.delta[s]!;
      const p = players[s]!;
      return h(
        'li',
        { class: `${s === me ? 'me ' : ''}${pub.gone[s] ? 'gone' : ''}`.trim() },
        h('span', { class: 'uc-place-no', text: String(1 + pub.scores.filter((v) => v > pub.scores[s]!).length) }),
        avatar(p.name, s, 'sm'),
        h('b', { text: p.name + (pub.gone[s] ? ' (left)' : '') }),
        d ? h('i', { class: 'uc-plus', text: `+${d}`, attrs: { 'aria-label': `${plural(d, 'point')} this round` } }) : null,
        h('strong', { text: String(pub.scores[s]), attrs: { 'aria-label': `${plural(pub.scores[s]!, 'point')} in all` } }),
      );
    }),
  );
}

/** Who voted for what. Votes are secret until now. */
function ballots(r: RoundResult, name: (s: Seat) => string): HTMLElement | null {
  const rows: [string, string][] = [];
  if (r.vote) {
    rows.push(['Yes', r.vote.yes.map(name).join(', ')]);
    if (r.vote.no.length) rows.push(['No', r.vote.no.map(name).join(', ')]);
  } else if (r.picks) {
    const by = new Map<Seat, string[]>();
    r.picks.forEach((t, v) => t >= 0 && by.set(t, [...(by.get(t) ?? []), name(v)]));
    for (const [t, vs] of [...by].sort((a, b) => b[1].length - a[1].length)) rows.push([name(t), `chosen by ${vs.join(', ')}`]);
  }
  if (!rows.length) return null;
  return h('div', { class: 'uc-ballots' }, h('h4', { text: 'The votes' }), h('dl', {}, ...rows.flatMap(([a, b]) => [h('dt', { text: a }), h('dd', { text: b })])));
}
