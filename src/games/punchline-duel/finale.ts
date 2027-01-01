/** The final: everybody's answer to one prompt. Picking favourites, then the countdown from the last place to the first. */
import { h } from '../../ui/dom';
import type { PlayerInfo, Seat } from '../types';
import { nameList, plural, Staging, VoteBar } from '../_reveal/reveal';
import { face, points, ranksOf } from './art';
import { FINAL_VOTE_PTS, maxPicks, type PDPub } from './engine';
import { laugh, play } from './sounds';

const LETTERS = 'ABCDEFGHIJ';

/** Tap to pick, tap again to take it back. Rows are built once, so focus and scroll stay. */
export class PickList {
  readonly el = h('div', { class: 'pd-picks', attrs: { role: 'group', 'aria-label': 'Answers' } });
  picks: number[] = [];
  onChange: () => void = () => {};
  private rows: HTMLButtonElement[] = [];
  private key = '';

  update(answers: (string | null)[], own: number, locked: number[] | null, open: boolean): void {
    const key = JSON.stringify(answers);
    if (key !== this.key) {
      this.key = key;
      this.picks = [];
      this.rows = answers.map((a, i) =>
        h('button', { class: 'pd-pick', attrs: { type: 'button' }, on: { click: () => this.tap(i) } }, h('span', { class: 'pd-letter', text: LETTERS[i]!, attrs: { 'aria-hidden': 'true' } }), h('span', { class: 'pd-pick-t', text: a ?? '' }), h('span', { class: 'pd-pick-s' })),
      );
      this.el.replaceChildren(...this.rows);
    }
    if (locked) this.picks = locked;
    const max = maxPicks(answers.length);
    this.rows.forEach((b, i) => {
      const on = this.picks.includes(i);
      b.classList.toggle('on', on);
      b.classList.toggle('own', i === own);
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !open || !!locked || i === own || (!on && max > 1 && this.picks.length >= max);
      b.lastElementChild!.textContent = i === own ? 'yours' : on ? '✓' : '';
    });
    this.max = max;
  }
  private max = 1;

  private tap(i: number): void {
    if (this.picks.includes(i)) this.picks = this.picks.filter((x) => x !== i);
    else if (this.max === 1) this.picks = [i];
    else if (this.picks.length < this.max) this.picks = [...this.picks, i];
    else return;
    play('tap');
    this.onChange();
  }
}

/** Last place first; each better answer goes on top of the list, so the newest is always in view. */
export class Countdown10 {
  readonly el = h('ol', { class: 'pd-chart', attrs: { 'aria-label': 'The answers, best first' } });
  onPlayed: () => void = () => {};
  private show = new Staging();

  constructor(private players: PlayerInfo[]) {
    this.el.addEventListener('click', () => this.show.running && this.show.age > 700 && this.show.skip());
  }

  play(pub: PDPub, me: Seat | null): void {
    const f = pub.fres!;
    const total = f.pts.reduce((a, b) => a + b, 0);
    const ranks = ranksOf(f.pts);
    const top = Math.max(1, ...f.pts);
    const order = f.pts.map((_, i) => i).sort((a, b) => f.pts[a]! - f.pts[b]! || a - b);
    const quiet = f.cv.every((v) => v === 0) && f.av.every((v) => v === 0);
    // A big audience weighs less per head, so its picks are counted apart.
    const crowd = f.pts.some((v, i) => !quiet && v !== (f.cv[i]! + f.av[i]!) * FINAL_VOTE_PTS);
    const row = (i: number) => {
      const s = f.author[i]!;
      const name = this.players[s]?.name ?? '?';
      const n = f.cv[i]! + f.av[i]!;
      const bar = new VoteBar();
      const li = h(
        'li',
        { class: `pd-line${ranks[i] === 1 && !quiet ? ' first' : ''}${s === me ? ' me' : ''}` },
        h('span', { class: 'pd-rank', text: quiet ? '·' : String(ranks[i]) }),
        h('span', { class: 'pd-line-t', text: pub.answers?.[i] ?? '' }),
        h('span', { class: 'pd-line-pts', text: `+${points(f.pts[i]!)}` }),
        h('span', { class: 'pd-line-by' }, face(name, s), h('span', { class: 'pd-line-name', text: s === me ? 'You' : pub.gone[s] ? `${name} (left)` : name }), bar.el, h('span', { text: crowd ? `${f.cv[i]} + ${f.av[i]} audience` : plural(n, 'vote') })),
      );
      bar.set((100 * f.pts[i]!) / top);
      return li;
    };
    this.show.play(
      `final:${pub.timer?.n ?? 0}`,
      order.map((i, k) => ({
        at: 900 + k * 900,
        run: (instant: boolean) => {
          if (k === 0) this.el.replaceChildren();
          this.el.prepend(row(i));
          if (instant) return;
          if (k === order.length - 1) play('rimshot');
          if (total > 0) laugh((f.cv[i]! + f.av[i]!) / Math.max(1, ...f.cv.map((v, j) => v + f.av[j]!)));
        },
      })),
      () => this.onPlayed(),
    );
  }

  destroy(): void {
    this.show.stop();
  }
}

/** Everybody once, best first. Ties share a rank; whoever left early stands below without one. */
export function standings(players: PlayerInfo[], scores: readonly number[], c: number, left: readonly boolean[], me: Seat | null): HTMLElement {
  const ranks = ranksOf(Array.from({ length: c }, (_, i) => (left[i] ? -1 : scores[i]!)));
  const order = players.filter((p) => p.seat < c).sort((a, b) => Number(left[a.seat]) - Number(left[b.seat]) || ranks[a.seat]! - ranks[b.seat]! || a.seat - b.seat);
  return h(
    'ol',
    { class: 'pd-scores' },
    ...order.map((p) =>
      h(
        'li',
        { class: `pd-score${ranks[p.seat] === 1 && scores[p.seat]! > 0 && !left[p.seat] ? ' first' : ''}${p.seat === me ? ' me' : ''}${left[p.seat] ? ' left' : ''}` },
        h('span', { class: 'pd-rank', text: left[p.seat] ? '·' : String(ranks[p.seat]) }),
        face(p.name, p.seat),
        h('span', { class: 'pd-score-name', text: p.name }),
        p.seat === me || left[p.seat] ? h('span', { class: 'pd-score-tag', text: left[p.seat] ? 'left' : 'you' }) : null,
        h('b', { class: 'pd-score-n', text: points(scores[p.seat]!) }),
      ),
    ),
  );
}

export function audienceLine(players: PlayerInfo[], c: number, text: string): HTMLElement | null {
  const crowd = players.slice(c).map((p) => p.name);
  return crowd.length ? h('p', { class: 'pd-crowd', text: `${text} ${crowd.length <= 6 ? nameList(crowd) : `${crowd.length} people in the audience`}` }) : null;
}
