/** Choosing a player in two taps (choose, then confirm), and the row that shows who has voted. */
import { avatar } from '../../party/avatar';
import { h } from '../../ui/dom';
import type { PlayerInfo, Seat } from '../types';

export interface BallotState {
  /** Seats that can be chosen. */
  options: readonly Seat[];
  /** Small line under a name, e.g. "nominated by Kim". */
  sub?: (s: Seat) => string | undefined;
  /** The button before anyone is chosen, and after. */
  idle: string;
  confirm: (s: Seat) => string;
  onConfirm: (s: Seat) => void;
}

/**
 * Keep one instance and call update() as often as you like: a choice that is not confirmed yet survives, unless that player
 * can no longer be chosen. A new `key` starts afresh. Put `el` in the body and `button` in the footer.
 */
export class Ballot {
  readonly el = h('div', { class: 'sx-ballot', attrs: { role: 'group' } });
  readonly button = h('button', { class: 'btn big primary sx-confirm', attrs: { type: 'button' } });
  private key: string | null = null;
  private sig = '';
  private picked: Seat | null = null;
  private st: BallotState | null = null;

  constructor(private players: readonly PlayerInfo[]) {
    this.button.addEventListener('click', () => {
      const s = this.picked;
      if (s !== null) this.st?.onConfirm(s);
    });
  }

  update(key: string, label: string, st: BallotState): void {
    if (key !== this.key) {
      this.key = key;
      this.picked = null;
      this.sig = '';
    }
    this.st = st;
    if (this.picked !== null && !st.options.includes(this.picked)) this.picked = null;
    this.el.setAttribute('aria-label', label);
    const sig = JSON.stringify(st.options.map((s) => [s, st.sub?.(s)]));
    if (sig !== this.sig) {
      this.sig = sig;
      this.el.replaceChildren(...st.options.map((s) => this.option(s, st.sub?.(s))));
    }
    this.sync();
  }

  private option(s: Seat, sub?: string): HTMLElement {
    const name = this.players[s]?.name ?? '?';
    const b = h(
      'button',
      { class: 'sx-option', attrs: { type: 'button' }, on: { click: () => ((this.picked = s), this.sync()) } },
      avatar(name, s, 'sm'),
      h('span', { class: 'sx-option-text' }, h('b', { text: name }), sub ? h('small', { text: sub }) : null),
    );
    b.dataset.seat = String(s);
    return b;
  }

  private sync(): void {
    for (const b of this.el.children) {
      const on = (b as HTMLElement).dataset.seat === String(this.picked);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    this.button.disabled = this.picked === null;
    this.button.textContent = this.picked === null ? (this.st?.idle ?? '') : (this.st?.confirm(this.picked) ?? '');
  }
}

/** Who has voted and who has not: a tick and a word for it, never what they voted. */
export function voterChips(players: readonly PlayerInfo[], voters: readonly Seat[], done: (s: Seat) => boolean): HTMLElement {
  return h(
    'ul',
    { class: 'sx-voters' },
    ...voters.map((s) => {
      const ok = done(s);
      const name = players[s]?.name ?? '?';
      return h('li', { class: `sx-voter${ok ? ' done' : ''}` }, avatar(name, s, 'sm'), h('span', { text: name }), h('i', { text: ok ? '✓' : '…', attrs: { role: 'img', 'aria-label': ok ? 'has voted' : 'still to vote' } }));
    }),
  );
}
