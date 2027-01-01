/**
 * The stage of a duel: two answers under two spotlights. Built once and updated, so the answers keep
 * their place from the vote to the reveal, and the strip under each answer has room for name, share and votes from the
 * start. Left is the star, right is the bolt.
 */
import { h } from '../../ui/dom';
import type { PlayerInfo, Seat } from '../types';
import { Credit, FitGroup, plural, Staging, VoteBar, voterRow } from '../_reveal/reveal';
import { face, mark, mic, points } from './art';
import { AUDIENCE_MAX, PLAY_MS, SWEEP_EXTRA_MS, type DuelRes, type PDPriv, type PDPub } from './engine';
import { laugh, play } from './sounds';

const SIDE_NAME = ['left', 'right'] as const;
export const duelKey = (pub: PDPub): string => `${pub.round}:${pub.prompt}`;

class Corner {
  readonly el: HTMLElement;
  readonly hit: HTMLButtonElement;
  readonly box = h('span', { class: 'pd-ans' });
  readonly text = h('span', { class: 'pd-ans-t' });
  private call = h('span', { class: 'pd-call' });
  private mine = h('span', { class: 'pd-mine', text: 'Your vote' });
  private credit = new Credit();
  private bar = new VoteBar();
  private pct = h('b', { class: 'pd-pct' });
  private pts = h('span', { class: 'pd-pts' });
  private votes = h('span', { class: 'pd-votes' });
  private info: HTMLElement;

  constructor(
    readonly side: 0 | 1,
    onVote: (side: 0 | 1) => void,
  ) {
    this.box.append(this.text);
    this.hit = h('button', { class: 'pd-hit', attrs: { type: 'button' }, on: { click: () => onVote(side) } });
    this.call.append(mark(side), h('span', { text: 'Funnier' }));
    this.info = h('div', { class: 'pd-info' }, this.credit.el, h('div', { class: 'pd-share' }, this.pct, this.pts), this.bar.el, this.votes);
    this.el = h(
      'div',
      { class: `pd-side s${side}` },
      h('i', { class: 'pd-cone', attrs: { 'aria-hidden': 'true' } }),
      h('div', { class: 'pd-paper' }, mark(side), this.box, this.mine),
      h('div', { class: 'pd-slot' }, this.call, this.info),
      this.hit,
    );
  }

  answer(a: string | null): void {
    this.text.textContent = a ?? 'Ran out of time';
    this.el.classList.toggle('none', a === null);
  }

  /** Back to an unlit corner without a name. */
  reset(): void {
    this.credit.hide();
    this.bar.set(0);
    this.pct.textContent = this.pts.textContent = '';
    this.votes.replaceChildren();
    this.el.classList.remove('lit', 'win', 'lose', 'told', 'named', 'mine', 'can');
  }

  lit(on = true): void {
    this.el.classList.toggle('lit', on);
  }

  setVote(can: boolean, mine: boolean, answer: string | null): void {
    this.hit.disabled = !can;
    this.hit.hidden = !can;
    this.hit.setAttribute('aria-label', `The ${SIDE_NAME[this.side]} answer is funnier: ${answer ?? ''}`);
    this.el.classList.toggle('can', can);
    this.el.classList.toggle('mine', mine);
  }

  tally(r: DuelRes, players: PlayerInfo[]): void {
    const n = r.cv[this.side] + r.av[this.side];
    this.pct.textContent = `${r.pct[this.side]}%`;
    this.bar.set(r.pct[this.side]);
    // A big audience weighs less per head: then the two counts stand side by side, or 11 to 11 would look like a tie.
    const crowd = r.av[0] + r.av[1] > AUDIENCE_MAX;
    this.votes.replaceChildren(
      h('span', { class: 'pd-count', text: plural(crowd ? r.cv[this.side] : n, 'vote') }),
      crowd ? h('span', { class: 'pd-crowd-n', text: `+${r.av[this.side]} audience` }) : voterRow(r.voters[this.side].slice(0, 5).map((s) => face(players[s]?.name ?? '?', s)), 5, n),
    );
    this.el.classList.add('told');
  }

  name(r: DuelRes, players: PlayerInfo[], gone: boolean[], me: Seat | null): void {
    const s = r.authors[this.side];
    const who = s === me ? 'You' : (players[s]?.name ?? '?');
    this.credit.show([{ name: gone[s] ? `${who} (left)` : who, tag: face(players[s]?.name ?? '?', s) }]);
    this.pts.textContent = `+${points(r.pts[this.side])}`;
    this.el.classList.add('named');
  }
}

export class DuelStage {
  readonly el: HTMLElement;
  /** The reveal has played here (or was skipped). */
  onPlayed: () => void = () => {};
  private corners: [Corner, Corner];
  private head = h('b', { class: 'pd-verdict-main' });
  private sub = h('span', { class: 'pd-verdict-sub' });
  private sign = h('span', { class: 'pd-sweep', text: 'SWEEP!' });
  private verdict: HTMLElement;
  private show = new Staging();
  private intro = new Staging();
  private fit: FitGroup;
  private shown = '';

  constructor(
    private players: PlayerInfo[],
    onVote: (side: 0 | 1) => void,
  ) {
    this.corners = [new Corner(0, onVote), new Corner(1, onVote)];
    this.verdict = h('div', { class: 'pd-verdict', attrs: { 'aria-live': 'polite' } }, this.head, this.sign, this.sub);
    const sides = h('div', { class: 'pd-sides' }, this.corners[0].el, mic(), this.corners[1].el);
    this.el = h('div', { class: 'pd-stage' }, this.verdict, sides);
    // Not with the very tap that cast the last vote.
    sides.addEventListener('click', () => this.show.running && this.show.age > 700 && this.show.skip());
    this.fit = new FitGroup(this.corners.map((c) => ({ box: c.box, text: c.text })), { min: 12, max: 34, spread: 1.4 });
  }

  private say(main: string, sub = ''): void {
    if (this.head.textContent !== main) this.head.textContent = main;
    if (this.sub.textContent !== sub) this.sub.textContent = sub;
  }

  private answers(pub: PDPub): boolean {
    const key = duelKey(pub);
    if (key === this.shown) return false;
    this.shown = key;
    this.show.stop();
    this.intro.stop();
    this.verdict.classList.remove('swept');
    for (const c of this.corners) {
      c.reset();
      c.answer(pub.answers?.[c.side] ?? null);
    }
    this.fit.fit();
    return true;
  }

  vote(pub: PDPub, priv: PDPriv | null, me: Seat | null, sent: number): void {
    const fresh = this.answers(pub);
    const mineKnown = priv?.k === 'v' && priv.p === pub.prompt ? priv : null;
    const voted = mineKnown && mineKnown.v > 0 ? mineKnown.v - 1 : sent;
    const author = mineKnown?.a === 1;
    const update = () => {
      const open = !this.intro.running;
      const can = open && me !== null && !!mineKnown && !author && voted < 0;
      for (const c of this.corners) c.setVote(can, voted === c.side, pub.answers?.[c.side] ?? null);
      const count = pub.voted > 0 ? `${plural(pub.voted, 'vote')} in so far` : 'No votes yet';
      if (!open) this.say('Lights down…');
      else if (author) this.say('One of these is yours', `Keep a straight face! ${count}.`);
      else if (voted >= 0) this.say('Your vote is in', `${count}. Waiting for the rest.`);
      else if (me === null) this.say('The room is voting', `${count}.`);
      else if (!mineKnown) this.say('One moment…');
      else this.say('Which one is funnier?', me >= pub.c ? `You are the audience. All your votes together count as up to ${AUDIENCE_MAX}.` : `Tap it. ${count}.`);
    };
    if (fresh) {
      play('lights');
      this.intro.play(
        duelKey(pub),
        this.corners.map((c, i) => ({ at: 500 + i * 900, run: (instant: boolean) => (c.lit(), instant || play('lit')) })).concat({ at: 2000, run: () => undefined }),
        () => this.redo?.(),
      );
    }
    this.redo = update;
    update();
  }
  private redo: (() => void) | null = null;

  reveal(pub: PDPub, me: Seat | null): void {
    const r = pub.res;
    if (!r) return;
    this.answers(pub);
    const key = `show:${duelKey(pub)}`;
    if (key === this.played) return;
    this.played = key;
    this.redo = null;
    this.intro.stop();
    const votes = r.cv[0] + r.cv[1] + r.av[0] + r.av[1];
    const win = r.pts[0] === r.pts[1] ? -1 : r.pts[0] > r.pts[1] ? 0 : 1;
    for (const c of this.corners) {
      c.setVote(false, me !== null && r.voters[c.side].includes(me), null);
      c.lit(false);
    }
    const credit = () => {
      for (const c of this.corners) {
        c.name(r, this.players, pub.gone, me);
        c.lit(win < 0 || win === c.side);
        c.el.classList.toggle('win', win === c.side);
        c.el.classList.toggle('lose', win >= 0 && win !== c.side);
      }
    };
    if (r.solo) {
      const s = win === 1 ? 1 : 0;
      const a = r.authors[s];
      this.say('A solo spot', 'The other answer did not make it in time.');
      this.show.play(
        key,
        [
          { at: 300, run: (q) => (this.corners[s].lit(), q || play('lit')) },
          { at: 1200, run: (q) => (credit(), this.say(a === me ? 'The stage is yours' : `The stage belongs to ${this.players[a]?.name ?? '?'}`, 'No rival: three quarters of the points.'), q || laugh(0.45)) },
        ],
        () => this.onPlayed(),
      );
      return;
    }
    const tally = (c: Corner) => (instant: boolean) => {
      c.lit();
      c.tally(r, this.players);
      if (!instant && votes > 0) laugh((r.cv[c.side] + r.av[c.side]) / votes, c.side ? 0.35 : -0.35);
    };
    const end = () => {
      credit();
      if (votes === 0) this.say('A quiet room', 'Nobody voted, so the points are split.');
      else if (win < 0) this.say('A tie!', 'The points are split.');
      else {
        const s = r.authors[win as 0 | 1];
        const sub = r.house ? `Only ${plural(votes, 'vote')}, so the house adds one to each side.` : r.av[0] + r.av[1] > AUDIENCE_MAX ? `The audience counts as ${AUDIENCE_MAX} votes together.` : '';
        this.say(s === me ? 'You win this one!' : `${this.players[s]?.name ?? '?'} wins this one!`, sub);
      }
    };
    this.say('The votes are in…');
    this.show.play(
      key,
      [
        { at: 600, run: tally(this.corners[0]) },
        { at: 2100, run: tally(this.corners[1]) },
        { at: 3700, run: (q) => (end(), q || votes === 0 || play('rimshot')) },
        ...(r.sweep ? [{ at: 4500, run: (q: boolean) => (this.verdict.classList.add('swept'), this.say(this.head.textContent ?? '', `Every single vote: +${points(pub.round === 2 ? 500 : 250)} on top.`), q || play('neon')) }] : []),
      ],
      () => this.onPlayed(),
    );
  }
  private played = '';

  destroy(): void {
    this.show.stop();
    this.intro.stop();
    this.fit.destroy();
  }
}

/** When "Next" opens: a little after the host allows it, so that a press is never refused. */
export const nextAfter = (r: DuelRes, soloMs: number): number => (r.solo ? soloMs : PLAY_MS + (r.sweep ? SWEEP_EXTRA_MS : 0)) + 250;
