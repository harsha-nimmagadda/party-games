/**
 * The in-match screen shared by every game: top bar (back, title, status, chat, sound, rules), player strip (scales
 * to 16 players in star rooms and 100 in big rooms: compact chips, horizontal scroll), the game's own play area,
 * the pass-the-phone curtain (pass & play with hidden info) and the results sheet. Keeps the screen awake.
 * It talks to a MatchSource: a local MatchRunner (pass & play / vs computer / host) or a guest's stream of views.
 */
import type { GameDef, GameUI, Outcome, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../games/types';
import { avatar } from '../party/avatar';
import { burstConfetti, clearConfetti } from '../party/confetti';
import { seatColor, teamColor, teamName } from '../party/colors';
import { setJoinElapsed } from '../party/countdown';
import { WakeLock } from '../party/wakelock';
import type { ChatPanel } from '../ui/chat';
import { openModal, type ModalHandle } from '../ui/dialog';
import { h } from '../ui/dom';
import { sfx } from './sfx';
import { soundButton } from './soundBox';
import { setActiveGame } from './theme';

export interface MatchSource {
  /** `{ pub, priv }` from `seat`'s perspective (null = public only). Guests only ever have their own seat's priv. */
  view(seat: Seat | null): PartyView<unknown, unknown>;
  submit(seat: Seat, action: unknown): void;
  /** Set by the screen; the source calls it after every change. */
  onChange: (() => void) | null;
  /** Optional: seats that left (greyed out in the strip). */
  gone?(): ReadonlySet<Seat>;
  /** Optional: how many people pressed "Next" on this reveal, how many are needed, and whether I did (if known). */
  nextVotes?(): { have: number; need: number; mine?: boolean } | null;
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
  /** Rejoined mid-phase: how long the running timer has already been going. */
  elapsedMs?: number;
}

const END_MS = 2500;
const BANNER_MS = 1500;

export class MatchScreen {
  readonly el: HTMLElement;
  private ui: GameUI<unknown, unknown>;
  private stage: HTMLElement;
  private stageWrap: HTMLElement;
  private voteEl: HTMLElement;
  private resultsBtn: HTMLButtonElement;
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
  private wasMyTurn = false;
  private turnShown = false;
  private lastPhase: unknown;
  private bannerTimer: ReturnType<typeof setTimeout> | null = null;
  private lingerTimer: ReturnType<typeof setTimeout> | null = null;
  private lingerDone = false;
  private pressedNext = false;
  private baseTitle = document.title;
  private onVisibility = () => {
    if (!document.hidden) document.title = this.baseTitle;
  };
  private stripSig = '';
  private destroyed = false;
  private wake = new WakeLock();
  private keyHandler = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && this.opts.chat && !document.activeElement?.matches('input, textarea, select, button, a, summary, [role="slider"]')) {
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
    const mute = soundButton('icon-btn');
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
    this.voteEl = h('div', { class: 'vote-note', attrs: { hidden: '', 'aria-live': 'polite' } });
    this.resultsBtn = h('button', { class: 'btn primary results-btn', text: 'Results', attrs: { type: 'button', hidden: '' }, on: { click: () => this.openResults() } });
    this.el = h(
      'div',
      { class: `screen match game-${game.id}` },
      h('header', { class: 'mbar' }, back, h('div', { class: 'mbar-title' }, h('h2', { text: game.name }), this.statusEl), h('div', { class: 'mbar-btns' }, chatBtn, mute, help)),
      opts.banner ? h('div', { class: 'banner', text: opts.banner }) : null,
      this.stripEl,
      (this.stageWrap = h('div', { class: 'stage-wrap' }, this.stage, this.curtain)),
      this.voteEl,
      this.resultsBtn,
      opts.chat ? opts.chat.el : null,
    );
    opts.root.replaceChildren(this.el);
    setActiveGame(game.id);
    setJoinElapsed(opts.elapsedMs ?? 0);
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
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.wake.acquire();
    sfx.play('start');
    this.refresh();
    setJoinElapsed(0);
  }

  private get passMode(): boolean {
    return this.opts.localSeats.length > 1;
  }

  private act(a: unknown, seat?: Seat): void {
    if (this.destroyed || this.wasOver) return;
    const s = seat ?? this.viewer;
    if (s === null || !this.opts.localSeats.includes(s)) return;
    if ((a as { t?: unknown } | null)?.t === 'next') this.pressedNext = true;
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
    if (this.lingering(sum, viewer, curtainFor, over)) return;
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
    const mine = !over && viewer !== null && sum.toAct.includes(viewer);
    // Announce the moment a turn becomes mine, and only when it is mine rather than everybody's. Being the last one
    // still voting is not a new turn: that needs a new phase, or that I could not act before.
    const phase = (source.view(null).pub as { phase?: unknown } | null)?.phase;
    const special = mine && !this.passMode && !sum.quiet && (sum.toAct.length === 1 || !!sum.turnText);
    if (!special) {
      this.clearTurnAlert();
      this.turnShown = false;
    } else if (!this.turnShown && (!this.wasMyTurn || phase !== this.lastPhase)) {
      this.announceTurn(viewer!, sum.turnText);
      this.turnShown = true;
    }
    this.wasMyTurn = mine;
    this.lastPhase = phase;
    this.renderVotes(over);

    if (over && !this.wasOver) this.finish(sum);
    if (!over && this.wasOver) {
      // Rematch started.
      this.closeResults();
      this.revealedFor = null;
    }
    this.wasOver = over;
  }

  /**
   * Pass & play hand-over: keep the player who just acted on their own view for `lingerMs` (input off), so they see
   * what happened, then let the curtain or the shared screen come up. True while holding.
   */
  private lingering(sum: ViewSummary, viewer: Seat | null, curtainFor: Seat | null, over: boolean): boolean {
    const cur = this.viewer;
    const moved = this.passMode && this.opts.game.hiddenInfo && !over && cur !== null && this.revealedFor === cur && (curtainFor ?? viewer) !== cur;
    if (!moved || !sum.lingerMs || this.lingerDone) {
      if (this.lingerTimer) clearTimeout(this.lingerTimer);
      this.lingerTimer = null;
      return false;
    }
    this.lingerTimer ??= setTimeout(() => {
      this.lingerTimer = null;
      this.lingerDone = true;
      this.refresh();
      this.lingerDone = false;
    }, sum.lingerMs);
    this.ui.update(this.opts.source.view(cur), cur, false);
    this.renderStrip(sum, cur);
    return true;
  }

  /** "Your turn!" banner, sound, vibration, and a tab-title alert when the page is in the background. */
  private announceTurn(seat: Seat, text?: string): void {
    const banner = h('div', { class: 'turn-banner', text: text ?? 'Your turn!', attrs: { role: 'status' } });
    banner.style.setProperty('--ink', seatColor(seat));
    this.clearTurnAlert();
    this.stageWrap.append(banner);
    this.bannerTimer = setTimeout(() => banner.remove(), BANNER_MS);
    sfx.play('turn');
    try {
      // Browsers refuse (and complain) before the first tap on the page.
      if (navigator.userActivation?.hasBeenActive ?? true) navigator.vibrate?.([70, 50, 70]);
    } catch {
      /* not supported */
    }
    if (document.hidden) document.title = `● Your turn · ${this.baseTitle}`;
  }

  /** Already moved (or not my turn any more): nothing may keep covering the screen. */
  private clearTurnAlert(): void {
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = null;
    this.stageWrap.querySelector('.turn-banner')?.remove();
    document.title = this.baseTitle;
  }

  /** "2 of 3 want to go on": one player alone cannot skip a reveal for the others. */
  private renderVotes(over: boolean): void {
    const v = over ? null : (this.opts.source.nextVotes?.() ?? null);
    if (!v || v.have === 0) this.pressedNext = false;
    this.voteEl.hidden = !v || v.have === 0;
    if (!v || v.have === 0) return;
    const left = Math.max(1, v.need - v.have);
    const text = (v.mine ?? this.pressedNext) ? `You're ready. Waiting for ${left} more…` : `${v.have} ready to go on, ${left} more needed`;
    if (this.voteEl.textContent !== text) this.voteEl.textContent = text;
  }

  private showCurtain(seat: Seat): void {
    clearConfetti();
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
      h('div', { class: 'curtain-card' }, avatar(p.name, seat, 'xl'), h('p', { class: 'curtain-big' }, 'Pass the phone to ', name), h('p', { class: 'dim', text: this.opts.game.curtainNote ?? 'Everyone else: no peeking!' }), btn),
    );
    setTimeout(() => btn.focus(), 30);
  }

  private renderStrip(sum: ViewSummary, viewer: Seat | null): void {
    const { players, localSeats } = this.opts;
    const gone = this.opts.source.gone?.() ?? goneFrom(this.opts.source.view(null).pub);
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
        chip.style.setProperty('--ink', team !== undefined ? this.team(team).color : seatColor(p.seat));
        return chip;
      }),
    );
    // One scrolling row on phones: bring whoever is on turn into view.
    if (sum.toAct.length === 1) {
      const chip = this.stripEl.children[sum.toAct[0]!] as HTMLElement | undefined;
      if (chip) this.stripEl.scrollLeft = chip.offsetLeft - (this.stripEl.clientWidth - chip.offsetWidth) / 2;
    }
  }

  private finish(sum: ViewSummary): void {
    const outcome = sum.outcome!;
    const { localSeats } = this.opts;
    const iWon = outcome.winners.some((s) => localSeats.includes(s));
    const shared = this.passMode;
    sfx.play(outcome.winners.length === 0 ? 'turn' : iWon || shared ? 'win' : 'lose');
    if (outcome.winners.length > 0 && (iWon || shared)) burstConfetti(this.el);
    this.resultsTimer = setTimeout(() => this.openResults(), sum.endMs ?? END_MS);
  }

  private closeResults(): void {
    if (this.resultsTimer) clearTimeout(this.resultsTimer);
    this.resultsTimer = null;
    this.results?.close();
    this.results = null;
    this.resultsBtn.hidden = true;
  }

  private openResults(): void {
    if (this.destroyed || this.results) return;
    const pub = this.opts.source.view(null).pub;
    const sum = this.opts.game.engine.summary(pub);
    if (!sum.outcome) return;
    this.resultsBtn.hidden = true;
    clearConfetti();
    this.showResults(sum.outcome, sum, pub);
  }

  private team(t: number): { name: string; color: string } {
    return this.opts.game.teamStyle?.[t] ?? { name: `${teamName(t)} team`, color: teamColor(t) };
  }

  private titleFor(outcome: Outcome, teams?: number[]): string {
    const { players, localSeats } = this.opts;
    const w = outcome.winners;
    if (outcome.title) return outcome.title;
    if (w.length === 0) return 'Nobody wins this time';
    if (teams) {
      const won = [...new Set(w.map((s) => teams[s]!))];
      const wholeTeams = players.every((p) => won.includes(teams[p.seat]!) === w.includes(p.seat));
      if (wholeTeams && won.length === 1) return `${this.team(won[0]!).name} wins!`;
      if (wholeTeams) return "It's a tie!";
    }
    if (w.length === 1) return localSeats.length === 1 && localSeats[0] === w[0] ? 'You win!' : `${players[w[0]!]!.name} wins!`;
    if (w.length <= 3) return `${w.map((s) => players[s]?.name ?? '?').join(' & ')} share the win!`;
    return `${w.length} players share the win!`;
  }

  private panelFor(outcome: Outcome, sum: ViewSummary, pub: unknown): HTMLElement | null {
    const { game, players, localSeats } = this.opts;
    if (game.renderResults) {
      try {
        return game.renderResults({ pub, outcome, players, localSeats });
      } catch (e) {
        console.error(e);
      }
    }
    return sum.scores && !outcome.noRanking ? scoreboard(players, sum.scores, outcome.winners, localSeats, sum.teams, (t) => this.team(t)) : null;
  }

  private showResults(outcome: Outcome, sum: ViewSummary, pub: unknown): void {
    const board = this.panelFor(outcome, sum, pub);
    const buttons = this.opts.resultButtons();
    this.results = openModal({
      title: this.titleFor(outcome, sum.teams),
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
              this.closeResults();
              b.onClick();
            },
          },
        }),
      ),
      onClose: () => {
        // Closed to look at the final screen: keep a way back to the buttons.
        this.results = null;
        this.resultsBtn.hidden = this.destroyed || !this.wasOver;
      },
    });
  }

  showRules(): void {
    const g = this.opts.game;
    openModal({ title: `How to play ${g.name}`, body: [g.renderHelp?.() ?? null, h('ul', { class: 'rules' }, ...g.rules.map((r) => h('li', { text: r })))].filter((x) => x !== null), transient: true });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.lingerTimer) clearTimeout(this.lingerTimer);
    this.closeResults();
    this.clearTurnAlert();
    clearConfetti();
    document.removeEventListener('visibilitychange', this.onVisibility);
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

/** Score list, best first. Ties share a rank; teams get one row each; text scores (no numbers) are not ranked. */
function scoreboard(players: PlayerInfo[], scores: (number | string)[], winners: Seat[], local: Seat[], teams: number[] | undefined, style: (t: number) => { name: string; color: string }): HTMLElement {
  const ranked = scores.every((s) => typeof s === 'number');
  const me = local.length === 1 ? local[0]! : -1;
  const list = h('ol', { class: 'scoreboard' });
  const row = (i: number, rank: number, opts: { won: boolean; mine: boolean; icon: HTMLElement; name: string; sub?: string; score: string }) => {
    const li = h(
      'li',
      { class: `sb-row${opts.won ? ' won' : ''}${opts.mine ? ' me' : ''}` },
      ranked ? h('span', { class: 'sb-rank', text: String(rank) }) : null,
      opts.icon,
      h('span', { class: 'sb-name' }, opts.name, opts.sub ? h('small', { text: opts.sub }) : null),
      h('span', { class: 'sb-score', text: opts.score }),
    );
    li.style.setProperty('--d', `${Math.min(i, 12) * 60}ms`);
    list.append(li);
  };
  if (teams && ranked) {
    const ids = [...new Set(teams)].map((t) => ({ t, seats: players.filter((p) => teams[p.seat] === t).map((p) => p.seat) }));
    const val = (g: { seats: Seat[] }) => scores[g.seats[0]!] as number;
    ids.sort((a, b) => val(b) - val(a) || a.t - b.t);
    ids.forEach((g, i) => {
      const dot = h('i', { class: 'ink-dot' });
      dot.style.background = style(g.t).color;
      row(i, 1 + ids.filter((o) => val(o) > val(g)).length, { won: g.seats.some((s) => winners.includes(s)), mine: g.seats.includes(me), icon: dot, name: style(g.t).name, sub: g.seats.map((s) => players[s]!.name).join(', '), score: String(val(g)) });
    });
    return list;
  }
  const order = players.map((p) => p.seat);
  if (ranked) order.sort((a, b) => (scores[b] as number) - (scores[a] as number) || a - b);
  order.slice(0, 30).forEach((seat, i) => {
    const p = players[seat]!;
    const rank = ranked ? 1 + order.filter((o) => (scores[o] as number) > (scores[seat] as number)).length : 0;
    row(i, rank, { won: winners.includes(seat), mine: seat === me, icon: avatar(p.name, seat, 'sm'), name: p.name, score: String(scores[seat] ?? '') });
  });
  if (players.length > 30) list.append(h('li', { class: 'sb-more dim', text: `+ ${players.length - 30} more` }));
  return list;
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
    nextVotes: () => runnerVotes(r),
  };
  const prev = r.onChange;
  r.onChange = () => {
    prev?.();
    src.onChange?.();
  };
  return src;
}

/** Host / local: the runner's "Next" presses in the shape the screen wants. */
export function runnerVotes(r: import('./runner').MatchRunner, seat?: Seat): { have: number; need: number; mine?: boolean } | null {
  const v = r.nextVotes();
  return v ? { have: v.seats.length, need: v.need, ...(seat !== undefined ? { mine: v.seats.includes(seat) } : {}) } : null;
}

/** Guests are not told separately who left: every game's public view says so, as `gone` (flags per seat, or a "0100" string). */
export function goneFrom(pub: unknown): Set<Seat> {
  const g = (pub as { gone?: unknown } | null)?.gone;
  const out = new Set<Seat>();
  if (typeof g === 'string') [...g].forEach((c, i) => c === '1' && out.add(i));
  else if (Array.isArray(g)) g.forEach((v, i) => v === true && out.add(i));
  return out;
}
