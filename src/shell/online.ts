/**
 * An online room, host or guest: lobby (game picker, seats, settings, chat + voice) and the match itself.
 * Host-authoritative: the host runs the MatchRunner, guests send actions and receive their own redacted view.
 */
import { GAMES, getGame } from '../games/registry';
import type { GameDef, PartyView, PlayerInfo, Seat } from '../games/types';
import { BOT_LEVELS, createVoice, shareLink, type BotLevel, type GuestSession, type HostSession, type Lobby, type LobbySlot, type MatchStart, type SlotId, type Voice } from '../net';
import { seatColor } from '../party/colors';
import { ChatPanel } from '../ui/chat';
import { closeAllModals, confirmDialog } from '../ui/dialog';
import { h } from '../ui/dom';
import { clearToasts, toast } from '../ui/toast';
import type { App } from './app';
import { MatchScreen, type MatchSource } from './matchScreen';
import { MatchRunner } from './runner';
import { sfx } from './sfx';

/** Filled slots in slot order = seats 0..n-1. */
export function seatPlan(l: Lobby): LobbySlot[] {
  return l.slots.filter((s) => s.kind !== 'empty');
}

export function canStart(l: Lobby, game: GameDef | undefined): { ok: boolean; why: string } {
  if (!game) return { ok: false, why: 'Unknown game' };
  const filled = seatPlan(l);
  if (filled.length < game.minPlayers) return { ok: false, why: `Needs at least ${game.minPlayers} players: share the invite link${game.engine.bot ? ' or add a bot' : ''}` };
  if (!game.engine.bot && filled.some((s) => s.kind === 'bot')) return { ok: false, why: `${game.name} has no computer players: remove the bots` };
  if (filled.length > game.maxPlayers) return { ok: false, why: `${game.name} is for at most ${game.maxPlayers} players: remove someone` };
  if (filled.some((s) => s.kind === 'guest' && !s.ready)) return { ok: false, why: 'Waiting for everyone to be ready…' };
  return { ok: true, why: '' };
}

export class OnlineRoom {
  private readonly session: HostSession | GuestSession;
  private voice: Voice | null = null;
  readonly chat: ChatPanel;
  private match: MatchScreen | null = null;
  private runner: MatchRunner | null = null;
  /** Host: slot -> seat for the running match. */
  private seatOfSlot = new Map<SlotId, Seat>();
  /** Guest: latest view + source for the running match. */
  private guestSource: (MatchSource & { latest: PartyView<unknown, unknown> }) | null = null;
  private lobbyEl: HTMLElement | null = null;
  private disposed = false;

  constructor(
    private app: App,
    private host: HostSession | null,
    private guest: GuestSession | null,
  ) {
    this.session = (host ?? guest)!;
    try {
      this.voice = createVoice(this.session);
    } catch {
      this.voice = null;
    }
    this.chat = new ChatPanel(() => this.myId, (t) => this.session.sendChat(t), this.voice);
    this.session.onChat = (line) => this.chat.addLine(line);
    this.session.onLobby = () => this.renderLobby();
    if (host) {
      host.onAction = (slot, a) => {
        const seat = this.seatOfSlot.get(slot);
        if (seat !== undefined) this.runner?.submit(seat, a);
      };
      host.onGuestLeft = (slot) => {
        const seat = this.seatOfSlot.get(slot);
        if (seat === undefined || !this.runner || this.runner.over) return;
        const name = this.runner.players[seat]?.name ?? 'A player';
        const how = this.runner.leave(seat);
        toast(how === 'bot' ? `${name} disconnected: a bot takes over` : `${name} disconnected`, { color: seatColor(seat) });
      };
    }
    if (guest) {
      guest.onMatchStart = (start) => this.guestStart(start);
      guest.onView = (v) => {
        const src = this.guestSource;
        const game = getGame(this.lobby.game);
        if (!src || !game) return;
        const view = game.engine.parseView(v);
        if (view === null) return;
        src.latest = view;
        src.onChange?.();
      };
      guest.onReturnToLobby = () => this.showLobby();
      guest.onClosed = (reason) => {
        if (this.disposed) return;
        this.app.home();
        void this.app.alert('Disconnected', reason);
      };
    }
  }

  get myId(): SlotId {
    return this.guest ? this.guest.myId : 0;
  }

  get lobby(): Lobby {
    return this.session.lobby;
  }

  private get game(): GameDef | undefined {
    return getGame(this.lobby.game);
  }

  // ---- lobby ------------------------------------------------------------------------------

  showLobby(): void {
    closeAllModals();
    clearToasts();
    this.endMatch();
    this.chat.setMode('lobby');
    this.lobbyEl = h('div', { class: 'screen lobby' });
    this.app.root.replaceChildren(this.lobbyEl);
    this.renderLobby();
  }

  private endMatch(): void {
    this.match?.destroy();
    this.match = null;
    this.runner?.stop();
    this.runner = null;
    this.guestSource = null;
    this.seatOfSlot.clear();
  }

  private renderLobby(): void {
    const el = this.lobbyEl;
    if (!el || this.match) return;
    const l = this.lobby;
    const game = this.game;
    const code = l.code;
    const link = shareLink(code, location);
    const copyBtn = h('button', { class: 'btn small', text: '📋 Copy invite link', attrs: { type: 'button' } });
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(link);
        copyBtn.textContent = '✓ Copied';
      } catch {
        window.prompt('Copy this invite link:', link);
      }
      setTimeout(() => (copyBtn.textContent = '📋 Copy invite link'), 1800);
    });
    const leave = h('button', { class: 'btn small', text: 'Leave', attrs: { type: 'button' }, on: { click: () => void this.leave() } });

    // Game picker (host) / game name (guest).
    let gameEl: HTMLElement;
    if (this.host) {
      const host = this.host;
      const sel = h('select', { class: 'game-select', attrs: { 'aria-label': 'Game' } }, ...GAMES.filter((g) => g.maxPlayers >= 2).map((g) => h('option', { text: `${g.name} (${g.minPlayers}–${g.maxPlayers})`, attrs: { value: g.id } })));
      sel.value = l.game;
      sel.addEventListener('change', () => {
        const g = getGame(sel.value);
        if (g) host.setGame(g.id, this.app.settingsFor(g) as Record<string, unknown>);
      });
      gameEl = h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Game' }), sel);
    } else {
      gameEl = h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Game (host picks)' }), h('div', { class: 'game-name', text: game?.name ?? l.game }));
    }

    // Settings.
    const settingsEl = h('div', { class: 'lobby-settings' });
    if (game) {
      settingsEl.append(
        game.settings.form(
          () => game.settings.parse(this.lobby.settings),
          (s) => {
            if (!this.host) return;
            this.host.setSettings(s as Record<string, unknown>);
            this.app.prefs.settings[game.id] = s;
            this.app.save();
          },
          !this.host,
        ),
      );
    }

    // Seats: show up to the game's max, plus any filled slots beyond it.
    const max = game?.maxPlayers ?? l.slots.length;
    const seats = seatPlan(l);
    const shown = l.slots.filter((s, i) => s.kind !== 'empty' || i < max);
    const slotsEl = h('div', { class: 'slots' }, ...shown.map((s) => this.slotCard(s, seats.indexOf(s))));

    const ok = canStart(l, game);
    let actions: HTMLElement;
    if (this.host) {
      const start = h('button', { class: 'btn big primary', text: 'Start match', attrs: { type: 'button' }, on: { click: () => this.hostStart() } });
      start.disabled = !ok.ok;
      actions = h('div', { class: 'lobby-actions' }, ok.why ? h('p', { class: 'hint', text: ok.why }) : null, start);
    } else {
      const me = l.slots[this.myId];
      const ready = !!me?.ready;
      const btn = h('button', {
        class: `btn big ${ready ? '' : 'primary'}`,
        text: ready ? 'Not ready' : "I'm ready",
        attrs: { type: 'button', 'aria-pressed': String(ready) },
        on: { click: () => this.guest!.setReady(!ready) },
      });
      actions = h('div', { class: 'lobby-actions' }, h('p', { class: 'hint', text: ready ? 'Waiting for the host to start…' : 'Press ready when you are set.' }), btn);
    }

    el.replaceChildren(
      h(
        'header',
        { class: 'lobby-head' },
        h('div', { class: 'room' }, h('span', { class: 'field-label', text: 'Room code' }), h('div', { class: 'room-code', text: code, attrs: { 'aria-label': `Room code ${code.split('').join(' ')}` } })),
        h('div', { class: 'room-btns' }, copyBtn, leave),
      ),
      h('div', { class: 'lobby-grid' }, h('section', { class: 'panel' }, gameEl, h('h3', { class: 'sub', text: 'Settings' }), settingsEl, h('h3', { class: 'sub', text: 'Players' }), slotsEl), this.chat.el),
      actions,
    );
  }

  private slotCard(s: LobbySlot, seat: number): HTMLElement {
    const card = h('div', { class: `slot ${s.kind}${s.id === this.myId ? ' me' : ''}` });
    card.style.setProperty('--ink', seat >= 0 ? seatColor(seat) : '#999');
    const badges: (HTMLElement | null)[] = [];
    if (s.kind === 'host') badges.push(h('span', { class: 'tag', text: 'Host' }));
    if (s.kind === 'bot') badges.push(h('span', { class: 'tag', text: `Bot · ${s.botLevel ?? 'normal'}` }));
    if (s.kind === 'guest') badges.push(h('span', { class: `tag ${s.ready ? 'ok' : 'wait'}`, text: s.ready ? 'Ready' : 'Not ready' }));
    if (s.rtt !== undefined) badges.push(h('span', { class: 'tag dim', text: `${s.rtt} ms` }));
    if (s.voiceId) badges.push(h('span', { class: 'tag voice', text: '🎤', attrs: { title: 'In voice chat' } }));
    const title = s.kind === 'empty' ? 'Open seat' : s.name + (s.id === this.myId ? ' (you)' : '');
    card.append(h('i', { class: 'ink-dot' }), h('div', { class: 'slot-body' }, h('div', { class: 'slot-name', text: title }), h('div', { class: 'slot-tags' }, ...badges)));

    const host = this.host;
    if (host && s.id !== 0) {
      const ctl = h('div', { class: 'slot-ctl' });
      if (s.kind === 'empty') {
        if (this.game?.engine.bot) ctl.append(h('button', { class: 'btn tiny', text: '+ Bot', attrs: { type: 'button' }, on: { click: () => host.setSlot(s.id, 'bot', 'normal') } }));
      } else if (s.kind === 'bot') {
        const sel = h('select', { class: 'tiny-select', attrs: { 'aria-label': 'Bot level' } }, ...BOT_LEVELS.map((lvl) => h('option', { text: lvl, attrs: { value: lvl } })));
        sel.value = s.botLevel ?? 'normal';
        sel.addEventListener('change', () => host.setSlot(s.id, 'bot', sel.value as BotLevel));
        ctl.append(sel, h('button', { class: 'btn tiny', text: 'Remove', attrs: { type: 'button' }, on: { click: () => host.setSlot(s.id, 'empty') } }));
      } else if (s.kind === 'guest') {
        ctl.append(
          h('button', {
            class: 'btn tiny danger',
            text: 'Kick',
            attrs: { type: 'button' },
            on: {
              click: () =>
                void confirmDialog({ title: `Remove ${s.name}?`, ok: 'Remove', cancel: 'Cancel', danger: true }).then((y) => {
                  if (y) host.kick(s.id);
                }),
            },
          }),
        );
      }
      card.append(ctl);
    } else if (s.kind === 'empty') {
      card.append(h('div', { class: 'slot-ctl dim', text: 'Waiting…' }));
    }
    return card;
  }

  // ---- match: host --------------------------------------------------------------------------

  /** Rematch with whoever is still here; if that no longer makes a valid match (a guest left), say so and go to the lobby. */
  private rematch(): void {
    const host = this.host!;
    const ok = canStart(host.lobby, this.game);
    if (!ok.ok) {
      host.returnToLobby();
      this.showLobby();
      toast(`Rematch not possible: ${ok.why}`);
      return;
    }
    this.hostStart();
  }

  private hostStart(): void {
    const host = this.host!;
    const game = this.game;
    if (!game || !canStart(host.lobby, game).ok) return;
    this.endMatch();
    const slots = seatPlan(host.lobby);
    const players: PlayerInfo[] = slots.map((s, i) => ({
      seat: i,
      name: s.name || `Player ${i + 1}`,
      kind: s.kind === 'bot' ? 'bot' : 'human',
      botLevel: s.kind === 'bot' ? (s.botLevel ?? 'normal') : undefined,
    }));
    slots.forEach((s, i) => this.seatOfSlot.set(s.id, i));
    const settings = game.settings.parse(host.lobby.settings);
    const runner = new MatchRunner(game, players, settings);
    this.runner = runner;
    // Each guest gets the shared public part plus only its own private part.
    const broadcast = () => host.sendViews((slot) => {
      const seat = this.seatOfSlot.get(slot);
      return seat === undefined ? undefined : runner.view(seat);
    });
    host.startMatch((slot): MatchStart | null => {
      const seat = this.seatOfSlot.get(slot);
      if (seat === undefined) return null;
      return {
        game: game.id,
        settings: settings as Record<string, unknown>,
        seat,
        players: players.map((p) => ({ seat: p.seat, name: p.name, kind: p.kind })),
        view: runner.view(seat),
        match: 0,
      };
    });
    const source: MatchSource = {
      view: (seat) => runner.view(seat),
      submit: (seat, a) => {
        if (!runner.submit(seat, a)) sfx.play('error');
      },
      onChange: null,
      gone: () => runner.gone,
    };
    runner.onChange = () => {
      broadcast();
      source.onChange?.();
    };
    this.lobbyEl = null;
    this.match = new MatchScreen({
      root: this.app.root,
      game,
      players,
      settings,
      localSeats: [0],
      mode: 'online',
      source,
      chat: this.chat,
      onBack: () => void this.leaveMatch(),
      resultButtons: () => [
        { label: 'Back to lobby', onClick: () => (host.returnToLobby(), this.showLobby()) },
        { label: 'Rematch', primary: true, onClick: () => this.rematch() },
      ],
    });
  }

  // ---- match: guest -------------------------------------------------------------------------

  private guestStart(start: MatchStart): void {
    const game = getGame(start.game);
    if (!game) return;
    const view = game.engine.parseView(start.view);
    if (view === null) return;
    this.endMatch();
    closeAllModals();
    const players: PlayerInfo[] = start.players.map((p) => ({ ...p }));
    const src: MatchSource & { latest: PartyView<unknown, unknown> } = {
      latest: view,
      // Guests only hold their own view: public-only requests get it without the private part.
      view: (seat) => (seat === null ? { pub: src.latest.pub, priv: null } : src.latest),
      submit: (_seat, a) => this.guest!.sendAction(a),
      onChange: null,
    };
    this.guestSource = src;
    this.lobbyEl = null;
    this.match = new MatchScreen({
      root: this.app.root,
      game,
      players,
      settings: start.settings,
      localSeats: [start.seat],
      mode: 'online',
      source: src,
      chat: this.chat,
      onBack: () => void this.leaveMatch(),
      resultButtons: () => [{ label: 'Leave room', onClick: () => void this.leave() }],
      resultNote: 'Waiting for the host: rematch or back to the lobby…',
    });
  }

  private async leaveMatch(): Promise<void> {
    if (this.host && this.runner?.over) {
      this.host.returnToLobby();
      this.showLobby();
      return;
    }
    await this.leave();
  }

  async leave(): Promise<void> {
    const yes = await confirmDialog({
      title: this.host ? 'Close the room?' : 'Leave the room?',
      text: this.host ? 'Everyone in the room will be disconnected.' : undefined,
      ok: this.host ? 'Close room' : 'Leave',
      cancel: 'Stay',
      danger: true,
    });
    if (yes) this.app.home();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.endMatch();
    this.voice?.dispose();
    this.chat.dispose();
    const s = this.session;
    s.onChat = null;
    s.onLobby = null;
    if (this.host) {
      this.host.onAction = this.host.onGuestLeft = null;
      this.host.close();
    }
    if (this.guest) {
      const g = this.guest;
      g.onMatchStart = g.onView = g.onReturnToLobby = g.onClosed = null;
      g.leave();
    }
  }
}
