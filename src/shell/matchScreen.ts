/**
 * The in-match screen shared by every game: top bar (back, title, status, chat, sound, rules), player strip (scales
 * to 16 players in star rooms and 100 in big rooms: compact chips, horizontal scroll), the game's own play area,
 * the pass-the-phone curtain (pass & play with hidden info) and the results sheet. Keeps the screen awake.
 * It talks to a MatchSource: a local MatchRunner (pass & play / vs computer / host) or a guest's stream of views.
 */
import type { GameDef, GameUI, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../games/types';
import { avatar } from '../party/avatar';
import { burstConfetti } from '../party/confetti';
import { seatColor, teamColor } from '../party/colors';
import { WakeLock } from '../party/wakelock';
import type { ChatPanel } from '../ui/chat';
import { openModal, type ModalHandle } from '../ui/dialog';
import { h } from '../ui/dom';
import { sfx } from './sfx';

export interface MatchSource {
  /** `{ pub, priv }` from `seat`'s perspective (null = public only). Guests only ever have their own seat's priv. */
  view(seat: Seat | null): PartyView<unknown, unknown>;
  submit(seat: Seat, action: unknown): void;
  /** Set by the screen; the source calls it after every change. */
  onChange: (() => void) | null;
  /** Optional: seats that left (greyed out in the strip). */
  gone?(): ReadonlySet<Seat>;
}

export interface ResultButton {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

export interface MatchScreenOpts {
  root: HTMLElement;
  game: GameDef;
  players: PlayerInfo[];
  settings: unknown;
  /** Seats on this device: [mySeat] online, [] for a big-room spectator, all humans for pass & play. */
  localSeats: Seat[];
  mode: PlayMode;
  source: MatchSource;
  chat?: ChatPanel;
  /** Extra line under the title (e.g. "Spectating until the next match"). */
  banner?: string;
  onBack: () => void;
  resultButtons: () => ResultButton[];
  resultNote?: string;
}

export class MatchScreen {
  readonly el: HTMLElement;
  private ui: GameUI<unknown, unknown>;
  private stage: HTMLElement;
  private curtain: HTMLElement;
  private statusEl: HTMLElement;
  private stripEl: HTMLElement;
  private chatBadge: HTMLElement | null = null;
  private viewer: Seat | null = null;
  /** Pass & play: the seat whose eyes are on the screen right now (curtain lifted for them). */
  private revealedFor: Seat | null = null;
  private results: ModalHandle | null = null;
  private resultsTimer: ReturnType<typeof setTimeout> | null = null;
  private wasOver = false;
  private lastToAct: string | null = null;
  private stripSig = '';
  private destroyed = false;
  private wake = new WakeLock();
  private keyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && this.opts.chat && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
      e.preventDefault();
      this.opts.chat.focus();
    }
  };

  constructor(private opts: MatchScreenOpts) {
    const { game } = opts;
    this.statusEl = h('div', { class: 'mbar-status', attrs: { 'aria-live': 'polite' } });
    this.stripEl = h('div', { class: 'strip', attrs: { role: 'list', 'aria-label': 'Players' } });
    const back = h('button', { class: 'icon-btn', text: '←', attrs: { type: 'button', 'aria-label': 'Leave match', title: 'Leave' }, on: { click: () => opts.onBack() } });
    const help = h('button', { class: 'icon-btn', text: '?', attrs: { type: 'button', 'aria-label': 'How to play', title: 'How to play' }, on: { click: () => this.showRules() } });
    const mute = h('button', { class: 'icon-btn', attrs: { type: 'button', 'aria-label': 'Sound' } });
    const syncMute = () => (mute.textContent = sfx.muted ? '🔇' : '🔊');
    syncMute();
    mute.addEventListener('click', () => {
      sfx.setMuted(!sfx.muted);
      syncMute();
    });
    let chatBtn: HTMLElement | null = null;
    if (opts.chat) {
      const chat = opts.chat;
      this.chatBadge = h('span', { class: 'badge-count', attrs: { hidden: '' } });
      chatBtn = h('button', { class: 'icon-btn', text: '💬', attrs: { type: 'button', 'aria-label': 'Chat' }, on: { click: () => chat.setOpen(!chat.open) } }, this.chatBadge);
      chat.onUnread = (n) => {
        if (!this.chatBadge) return;
        this.chatBadge.hidden = n === 0;
        this.chatBadge.textContent = String(n);
      };
      chat.setMode('game');
    }
    this.stage = h('div', { class: 'stage' });
    this.curtain = h('div', { class: 'curtain', attrs: { hidden: '' } });
    this.el = h(
      'div',
      { class: `screen match game-${game.id}` },
      h('header', { class: 'mbar' }, back, h('div', { class: 'mbar-title' }, h('h2', { text: game.name }), this.statusEl), h('div', { class: 'mbar-btns' }, chatBtn, mute, help)),
      opts.banner ? h('div', { class: 'banner', text: opts.banner }) : null,
      this.stripEl,
      h('div', { class: 'stage-wrap' }, this.stage, this.curtain),
      opts.chat ? opts.chat.el : null,
    );
    opts.root.replaceChildren(this.el);
    this.ui = game.createUI({
      mount: this.stage,
      players: opts.players,
      settings: game.settings.parse(opts.settings),
      localSeats: opts.localSeats,
      mode: opts.mode,
      act: (a, seat) => this.act(a, seat),
      sound: (n) => sfx.play(n),
    });
    opts.source.onChange = () => this.refresh();
    window.addEventListener('keydown', this.keyHandler);
    void this.wake.acquire();
    sfx.play('start');
    this.refresh();
  }

  private get passMode(): boolean {
    return this.opts.localSeats.length > 1;
  }

  private act(a: unknown, seat?: Seat): void {
    if (this.destroyed || this.wasOver) return;
    const s = seat ?? this.viewer;
    if (s === null || !this.opts.localSeats.includes(s)) return;
    this.opts.source.submit(s, a);
  }

  /** Re-render after a state change (or after the curtain is lifted). */
  refresh(): void {
    if (this.destroyed) return;
    const { game, localSeats, source } = this.opts;
    const sum = game.engine.summary(source.view(null).pub);
    const over = sum.outcome !== null;

    // Whose eyes are on the device.
    let viewer: Seat | null;
    let curtainFor: Seat | null = null;
    if (!this.passMode) viewer = localSeats[0] ?? null;
    else if (over) viewer = null;
    else {
      const pt = sum.passTo ?? null;
      if (pt === null || !localSeats.includes(pt)) {
        viewer = null;
        this.revealedFor = null;
      } else if (game.hiddenInfo && this.revealedFor !== pt) {
        viewer = null;
        curtainFor = pt;
      } else viewer = pt;
    }
    this.viewer = viewer;

    if (curtainFor !== null) this.showCurtain(curtainFor);
    else {
      this.curtain.hidden = true;
      this.stage.hidden = false;
      const canAct = !over && viewer !== null && sum.toAct.includes(viewer);
      this.ui.update(source.view(viewer), viewer, canAct);
    }

    this.renderStrip(sum, viewer);
    this.statusEl.textContent = sum.status ?? (over ? 'Game over' : '');
    const toActKey = sum.toAct.join(',');
    const mine = viewer !== null && sum.toAct.includes(viewer);
    if (!over && this.lastToAct !== null && toActKey !== this.lastToAct && mine && !this.passMode) sfx.play('turn');
    this.lastToAct = toActKey;

    if (over && !this.wasOver) this.finish(sum);
    if (!over && this.wasOver) {
      // Rematch started.
      this.results?.close();
      this.results = null;
      if (this.resultsTimer) clearTimeout(this.resultsTimer);
      this.revealedFor = null;
    }
    this.wasOver = over;
  }

  private showCurtain(seat: Seat): void {
    const p = this.opts.players[seat]!;
    this.stage.hidden = true;
    this.curtain.hidden = false;
    const btn = h('button', {
      class: 'btn big primary',
      text: `I'm ${p.name}: show me`,
      attrs: { type: 'button' },
      on: {
        click: () => {
          this.revealedFor = seat;
          sfx.play('click');
          this.refresh();
        },
      },
    });
    const name = h('b', { text: p.name });
    name.style.color = seatColor(seat);
    this.curtain.replaceChildren(
      h('div', { class: 'curtain-card' }, avatar(p.name, seat, 'xl'), h('p', { class: 'curtain-big' }, 'Pass the phone to ', name), h('p', { class: 'dim', text: 'Everyone else: no peeking!' }), btn),
    );
    setTimeout(() => btn.focus(), 30);
  }

  private renderStrip(sum: ViewSummary, viewer: Seat | null): void {
    const { players, localSeats } = this.opts;
    const gone = this.opts.source.gone?.() ?? new Set<Seat>();
    const sig = JSON.stringify([sum.toAct, sum.scores, sum.teams, sum.outcome?.winners, viewer, [...gone], players.map((p) => p.kind)]);
    if (sig === this.stripSig) return;
    this.stripSig = sig;
    this.stripEl.classList.toggle('many', players.length > 8);
    this.stripEl.replaceChildren(
      ...players.map((p) => {
        const active = sum.toAct.includes(p.seat) && !sum.outcome;
        const won = sum.outcome?.winners.includes(p.seat);
        const me = localSeats.length === 1 && localSeats[0] === p.seat;
        const team = sum.teams?.[p.seat];
        const chip = h(
          'div',
          { class: `chip${active ? ' active' : ''}${won ? ' won' : ''}${me || p.seat === viewer ? ' me' : ''}${gone.has(p.seat) ? ' gone' : ''}`, attrs: { role: 'listitem' } },
          avatar(p.name, p.seat, 'sm'),
          h('span', { class: 'chip-name', text: (me ? 'You' : p.name) + (p.kind === 'bot' ? ' 🤖' : '') }),
          sum.scores && sum.scores[p.seat] !== undefined ? h('span', { class: 'chip-score', text: String(sum.scores[p.seat]) }) : null,
        );
        chip.style.setProperty('--ink', team !== undefined ? teamColor(team) : seatColor(p.seat));
        return chip;
      }),
    );
  }

  private finish(sum: ViewSummary): void {
    const outcome = sum.outcome!;
    const { localSeats } = this.opts;
    const iWon = outcome.winners.some((s) => localSeats.includes(s));
    const shared = this.passMode;
    sfx.play(outcome.winners.length === 0 ? 'turn' : iWon || shared ? 'win' : 'lose');
    if (iWon || shared) burstConfetti(this.el);
    this.resultsTimer = setTimeout(() => this.showResults(outcome, sum.scores), 1400);
  }

  private showResults(outcome: Outcome, scores?: (number | string)[]): void {
    if (this.destroyed) return;
    const { players, localSeats } = this.opts;
    let title: string;
    if (outcome.winners.length === 0) title = 'Nobody wins this time';
    else if (outcome.winners.length > 3) title = localSeats.length === 1 && outcome.winners.includes(localSeats[0]!) ? 'Your side wins!' : `${outcome.winners.length} winners!`;
    else if (outcome.winners.length > 1) title = `${outcome.winners.map((s) => players[s]?.name ?? '?').join(' & ')} win!`;
    else {
      const w = players[outcome.winners[0]!]!;
      title = localSeats.length === 1 && localSeats[0] === w.seat ? 'You win!' : `${w.name} wins!`;
    }
    const board = scores ? scoreboard(players, scores, outcome.winners, localSeats) : null;
    const buttons = this.opts.resultButtons();
    this.results = openModal({
      title,
      variant: 'small results',
      dismissible: true,
      body: [outcome.text ? h('p', { class: 'result-text', text: outcome.text }) : null, board, this.opts.resultNote ? h('p', { class: 'dim', text: this.opts.resultNote }) : null],
      footer: buttons.map((b) =>
        h('button', {
          class: `btn ${b.primary ? 'primary' : ''}`,
          text: b.label,
          attrs: { type: 'button' },
          on: {
            click: () => {
              this.results?.close();
              this.results = null;
              b.onClick();
            },
          },
        }),
      ),
      onClose: () => (this.results = null),
    });
  }

  showRules(): void {
    const g = this.opts.game;
    openModal({ title: `How to play ${g.name}`, body: [h('ul', { class: 'rules' }, ...g.rules.map((r) => h('li', { text: r })))], transient: true });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.resultsTimer) clearTimeout(this.resultsTimer);
    this.results?.close();
    this.wake.release();
    this.opts.source.onChange = null;
    window.removeEventListener('keydown', this.keyHandler);
    if (this.opts.chat) this.opts.chat.onUnread = null;
    try {
      this.ui.destroy();
    } catch (e) {
      console.error(e);
    }
    this.el.remove();
  }
}

/** Ranked list of players by score (numbers high to low; strings keep seat order). */
function scoreboard(players: PlayerInfo[], scores: (number | string)[], winners: Seat[], local: Seat[]): HTMLElement {
  const order = players.map((p) => p.seat);
  if (scores.every((s) => typeof s === 'number')) order.sort((a, b) => (scores[b] as number) - (scores[a] as number) || a - b);
  const top = order.slice(0, 30);
  return h(
    'ol',
    { class: 'scoreboard' },
    ...top.map((seat, i) => {
      const p = players[seat]!;
      const row = h(
        'li',
        { class: `sb-row${winners.includes(seat) ? ' won' : ''}${local.length === 1 && local[0] === seat ? ' me' : ''}` },
        h('span', { class: 'sb-rank', text: String(i + 1) }),
        avatar(p.name, seat, 'sm'),
        h('span', { class: 'sb-name', text: p.name }),
        h('span', { class: 'sb-score', text: String(scores[seat] ?? '') }),
      );
      row.style.setProperty('--d', `${Math.min(i, 12) * 60}ms`);
      return row;
    }),
    players.length > top.length ? h('li', { class: 'sb-more dim', text: `+ ${players.length - top.length} more` }) : null,
  );
}

/** Adapts a MatchRunner to a MatchSource. */
export function runnerSource(r: import('./runner').MatchRunner): MatchSource {
  const src: MatchSource = {
    view: (seat) => r.view(seat),
    submit: (seat, a) => {
      if (!r.submit(seat, a)) sfx.play('error');
    },
    onChange: null,
    gone: () => r.gone,
  };
  const prev = r.onChange;
  r.onChange = () => {
    prev?.();
    src.onChange?.();
  };
  return src;
}
