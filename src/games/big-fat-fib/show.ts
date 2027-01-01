/**
 * The reveal on stage. The host opens it step by step; within a step every phone plays its own little show: the dome
 * lifts, those who believed the label pop up behind it, the stamp hovers, lands, and only then the author's name appears.
 * First, all together, the fibs nobody fell for; then the others one by one; the truth last. The row below always tells
 * which labels have had their stamp.
 */
import { h } from '../../ui/dom';
import type { PlayerInfo, Seat } from '../types';
import { Credit, FitGroup, nameList, plural, Staging } from '../_reveal/reveal';
import { bell, face, print } from './art';
import { BORROWED_PTS, FOOL_PTS, times, TRUTH_PTS, type BFPub, type RevealItem } from './engine';
import { Exhibit } from './exhibit';
import { letter, soft } from './gallery';
import { play } from './sounds';

export class Show {
  readonly el: HTMLElement;
  /** The true answer has just been stamped: the plaque may be filled. */
  onTruth: () => void = () => {};
  private head = h('p', { class: 'bf-head', attrs: { 'aria-live': 'polite' } });
  private ex = new Exhibit();
  private who = h('p', { class: 'bf-who' });
  private credit = new Credit();
  private one: HTMLElement;
  private duds = h('div', { class: 'bf-duds' });
  private shelf = h('div', { class: 'bf-shelf', attrs: { role: 'list', 'aria-label': 'Labels so far' } });
  private steps = new Staging();
  private dudFit: FitGroup | null = null;

  constructor(private players: PlayerInfo[]) {
    this.one = h('div', { class: 'bf-one' }, this.ex.el, h('div', { class: 'bf-info' }, this.who, this.credit.el));
    this.el = h('div', { class: 'bf-show' }, this.head, this.one, this.duds, this.shelf, bell());
  }

  private name(s: Seat, me: Seat | null): string {
    return s === me ? 'you' : (this.players[s]?.name ?? '?');
  }

  /** "you, Kim and Ana": the reader first. */
  private names(seats: Seat[], me: Seat | null, extra: (s: Seat) => string = () => ''): string {
    return nameList([...seats].sort((a, b) => Number(b === me) - Number(a === me)).map((s) => this.name(s, me) + extra(s)));
  }

  /** What an author earned: "Zoe +1000" or "Sam +250, borrowed". */
  private earned(r: RevealItem, pub: BFPub): (s: Seat) => string {
    const x = times(pub.round, pub.rounds) * r.pickers.length;
    return (s) => (r.half.includes(s) ? `${x ? ` +${x * BORROWED_PTS}` : ''} (borrowed)` : x ? ` +${x * FOOL_PTS}` : '');
  }

  update(round: string, pub: BFPub, me: Seat | null): void {
    const items = pub.reveals.slice(pub.reveals.length - pub.step.size);
    const key = `${round}:${pub.reveals.length}`;
    if (!items.length) return;
    const truth = items[0]!.truth;
    const isDuds = !truth && items.every((r) => r.pickers.length === 0);
    if (this.el.dataset.key === key) return;
    this.el.dataset.key = key;
    this.el.classList.remove('ring');
    this.one.hidden = isDuds;
    this.duds.hidden = !isDuds;
    this.shelf.hidden = isDuds;
    // The newest one gets its stamp on the shelf when it lands on stage.
    this.drawShelf(pub, pub.reveals.length - items.length, items[0]!.a);
    if (isDuds) this.playDuds(key, pub, items, me);
    else this.playOne(key, pub, items[0]!, me);
  }

  private playDuds(key: string, pub: BFPub, items: RevealItem[], me: Seat | null): void {
    const fit: { box: HTMLElement; text: HTMLElement }[] = [];
    this.dudFit?.destroy();
    const cells = items.map((r, i) => {
      const text = h('span', { class: 'bf-case-t', text: soft(pub.answers[r.a] ?? '') });
      const box = h('span', { class: 'bf-case-box' }, text);
      fit.push({ box, text });
      const el = h('div', { class: 'bf-dud' }, box, h('span', { class: 'bf-dud-foot' }, print(false), h('span', { class: 'bf-dud-by', text: this.names(r.authors, me).replace(/^you/, 'You') })));
      el.style.setProperty('--i', String(i));
      return el;
    });
    this.duds.replaceChildren(...cells);
    this.duds.dataset.n = String(items.length);
    this.duds.classList.remove('stamped');
    this.head.textContent = items.length === 1 ? 'Nobody believed this one…' : `Nobody believed these ${items.length}…`;
    this.dudFit = new FitGroup(fit, { min: 11, max: 26, spread: 1.35 });
    this.steps.play(key, [
      { at: 900, run: (q) => (this.duds.classList.add('stamped'), (this.head.textContent = items.length === 1 ? 'A fib that fooled nobody' : 'Fibs that fooled nobody'), q || play('stamp')) },
    ]);
  }

  private playOne(key: string, pub: BFPub, r: RevealItem, me: Seat | null): void {
    const at = (f: number) => Math.round(pub.step.ms * f);
    const n = r.pickers.length;
    const mine = me !== null && r.pickers.includes(me);
    const own = me !== null && r.authors.includes(me);
    this.ex.set(pub.answers[r.a] ?? '', letter(r.a));
    // In the page at once, so that nothing moves later; the stylesheet shows it after the stamp (`told`).
    this.one.classList.remove('told');
    this.tell(pub, r, me);
    this.head.textContent = r.truth ? 'One label is left…' : 'And this one…';
    this.steps.play(key, [
      { at: at(0.07), run: (q) => (this.ex.lift(), q || play('lift')) },
      {
        at: at(0.18),
        run: (q) => {
          this.ex.pop(r.pickers.map((s) => face(this.players[s]?.name ?? '?', s)));
          this.head.textContent = n === 0 ? 'Nobody picked this one…' : n === 1 ? (mine ? 'Only you believed it…' : `${this.name(r.pickers[0]!, me)} believed it…`) : `${n} players believed it…`;
          if (!q && n) play('pop');
        },
      },
      { at: at(0.34), run: () => this.ex.hover() },
      {
        at: at(0.47),
        run: (q) => {
          this.ex.stamp(r.truth);
          this.drawShelf(pub, pub.reveals.length, r.a);
          this.head.textContent = r.truth ? (mine ? 'True! You found it.' : n ? 'True!' : 'True! And nobody saw it.') : mine ? 'A fib! It got you.' : own ? 'Your fib worked!' : 'A fib!';
          if (!q) play('stamp');
          if (r.truth) {
            this.onTruth();
            if (!q && n) {
              this.el.classList.add('ring');
              play('bell');
            }
          }
        },
      },
      {
        at: at(0.58),
        run: () => this.one.classList.add('told'),
      },
    ]);
  }

  private tell(pub: BFPub, r: RevealItem, me: Seat | null): void {
    const n = r.pickers.length;
    if (r.truth) {
      this.who.textContent = n ? `Found by ${this.names(r.pickers, me)}` : 'No points for the truth this time.';
      this.credit.show([{ name: n ? `+${TRUTH_PTS * times(pub.round, pub.rounds)} points${n > 1 ? ' each' : ''}` : '' }]);
      return;
    }
    this.who.textContent = `Fooled: ${this.names(r.pickers, me)}`;
    const authors = [...r.authors].sort((a, b) => Number(b === me) - Number(a === me));
    const extra = this.earned(r, pub);
    this.credit.show(authors.map((s) => ({ name: this.name(s, me) + extra(s), tag: authors.length < 3 ? face(this.players[s]?.name ?? '?', s) : null })), 'Fib by ');
  }

  private drawShelf(pub: BFPub, done: number, now: number): void {
    const open = new Map(pub.reveals.slice(0, done).map((r) => [r.a, r]));
    this.shelf.replaceChildren(
      ...pub.answers.map((_, a) => {
        const r = open.get(a);
        const el = h('span', { class: `bf-mini${r ? (r.truth ? ' t' : ' f') : ''}${a === now ? ' now' : ''}`, attrs: { role: 'listitem', 'aria-label': `Label ${letter(a)}: ${r ? (r.truth ? 'true' : 'fib') + `, ${plural(r.pickers.length, 'pick')}` : 'not stamped yet'}` } }, h('b', { text: letter(a) }), h('i', { text: r ? (r.truth ? 'TRUE' : 'FIB') : '?' }));
        return el;
      }),
    );
  }

  /** The stage is empty: nothing may happen on it any more. */
  stop(): void {
    this.steps.stop();
  }

  destroy(): void {
    this.stop();
    this.dudFit?.destroy();
    this.ex.destroy();
  }
}
