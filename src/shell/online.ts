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
import { copyButton, patch, SettingsFold } from './lobbyUi';
import { MatchScreen, runnerVotes, type MatchSource } from './matchScreen';
import { clearRejoin, saveRejoin } from './rejoin';
import { MatchRunner } from './runner';
import { sfx } from './sfx';
import { setActiveGame } from './theme';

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

/** "Next" presses as they travel beside a view: [have, need, mine]. */
type Nx = { have: number; need: number; mine: boolean } | null;

function parseNx(v: unknown): Nx {
  const nx = (v as { nx?: unknown } | null)?.nx;
  return Array.isArray(nx) && Number.isInteger(nx[0]) && Number.isInteger(nx[1]) ? { have: nx[0] as number, need: nx[1] as number, mine: nx[2] === true } : null;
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
  private guestSource: (MatchSource & { latest: PartyView<unknown, unknown>; nx: Nx }) | null = null;
  private lobbyEl: HTMLElement | null = null;
  private parts: { game: HTMLElement; fold: SettingsFold; count: HTMLElement; slots: HTMLElement; actions: HTMLElement } | null = null;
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
    if (host) {
      const say = (slot: SlotId, text: string) => {
        const seat = this.seatOfSlot.get(slot);
        if (seat !== undefined && this.runner) toast(`${this.runner.players[seat]?.name ?? 'A player'} ${text}`, { color: seatColor(seat) });
      };
      host.onGuestAway = (slot) => say(slot, 'lost the connection. Keeping their seat…');
      host.onGuestBack = (slot) => say(slot, 'is back');
    }
    if (guest) {
      this.remember();
      guest.onMatchStart = (start) => this.guestStart(start);
      guest.onView = (v) => {
        const src = this.guestSource;
        const game = getGame(this.lobby.game);
        if (!src || !game) return;
        const view = game.engine.parseView(v);
        if (view === null) return;
        src.latest = view;
        src.nx = parseNx(v);
        src.onChange?.();
      };
      guest.onReturnToLobby = () => this.showLobby();
      guest.onClosed = (reason) => {
        if (this.disposed) return;
        // The link dropped (rather than the host closing the room or removing us): offer the way back at once.
        const lost = reason.startsWith('Connection') || reason.startsWith('Lost');
        if (!lost) clearRejoin();
        this.app.home();
        if (lost) void this.app.offerRejoin(reason);
        else void this.app.alert('Disconnected', reason);
      };
    }
  }

  private remember(): void {
    const g = this.guest;
    if (g?.token) saveRejoin({ code: g.code, token: g.token, game: getGame(g.lobby.game)?.name ?? '' });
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
    this.buildLobby(this.lobbyEl);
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

  /** The lobby is built once and then patched, so typing in chat, open menus and scroll survive every update. */
  private buildLobby(el: HTMLElement): void {
    const code = this.lobby.code;
    const parts = {
      game: h('div', { class: 'lobby-game' }),
      fold: new SettingsFold(),
      count: h('h3', { class: 'sub' }),
      slots: h('div', { class: 'slots' }),
      actions: h('div', { class: 'lobby-actions' }),
    };
    this.parts = parts;
    el.replaceChildren(
      h(
        'header',
        { class: 'lobby-head' },
        h('div', { class: 'room' }, h('span', { class: 'field-label', text: 'Room code' }), h('div', { class: 'room-code', text: code, attrs: { 'aria-label': `Room code ${code.split('').join(' ')}` } })),
        h('div', { class: 'room-btns' }, copyButton(shareLink(code, location)), h('button', { class: 'btn small', text: 'Leave', attrs: { type: 'button' }, on: { click: () => void this.leave() } })),
      ),
      h('div', { class: 'lobby-grid' }, h('section', { class: 'panel' }, parts.game, parts.count, parts.slots, parts.fold.el), this.chat.el),
      parts.actions,
    );
  }

  private renderLobby(): void {
    const parts = this.parts;
    if (!this.lobbyEl || !parts || this.match) return;
    const l = this.lobby;
    const game = this.game;
    setActiveGame(l.game);

    // Game picker (host, created once and then only re-synced) / game name (guest).
    if (this.host) {
      const host = this.host;
      patch(parts.game, 'pick', () => {
        const sel = h('select', { class: 'game-select', attrs: { 'aria-label': 'Game' } }, ...GAMES.map((g) => h('option', { text: `${g.name} (${g.minPlayers}–${g.maxPlayers})`, attrs: { value: g.id } })));
        sel.addEventListener('change', () => {
          const g = getGame(sel.value);
          if (g) host.setGame(g.id, this.app.settingsFor(g) as Record<string, unknown>);
        });
        return [h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Game' }), sel)];
      });
      const sel = parts.game.querySelector('select')!;
      if (sel.value !== l.game) sel.value = l.game;
    } else {
      patch(parts.game, l.game, () => [h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Game (host picks)' }), h('div', { class: 'game-name', text: game?.name ?? l.game }))]);
    }

    parts.fold.render(game, l.settings, (g) =>
      g.settings.form(
        () => g.settings.parse(this.lobby.settings),
        (s) => {
          if (!this.host) return;
          this.host.setSettings(s as Record<string, unknown>);
          this.app.prefs.settings[g.id] = s;
          this.app.save();
        },
        !this.host,
      ),
    );

    // Players: whoever is here, then one card for all the open seats. Ping times are patched in place.
    const max = game?.maxPlayers ?? l.slots.length;
    const seats = seatPlan(l);
    const free = Math.max(0, max - seats.length);
    parts.count.textContent = `Players · ${seats.length} of ${max}`;
    patch(parts.slots, JSON.stringify([l.game, free > 0, seats.map(({ rtt: _rtt, ...rest }) => rest)]), () => [...seats.map((s, i) => this.slotCard(s, i)), free > 0 ? this.openSeats(l) : null]);
    for (const s of seats) {
      const tag = parts.slots.querySelector<HTMLElement>(`[data-rtt-slot="${s.id}"]`);
      const txt = s.rtt !== undefined ? `${s.rtt} ms` : '';
      if (tag && tag.textContent !== txt) tag.textContent = txt;
    }

    const ok = canStart(l, game);
    const ready = !!l.slots[this.myId]?.ready;
    patch(parts.actions, JSON.stringify([ok, ready]), () => {
      if (this.host) {
        const start = h('button', { class: 'btn big primary', text: 'Start match', attrs: { type: 'button' }, on: { click: () => this.hostStart() } });
        start.disabled = !ok.ok;
        return [ok.why ? h('p', { class: 'hint', text: ok.why }) : null, start];
      }
      return [
        h('p', { class: 'hint', text: ready ? 'Waiting for the host to start…' : 'Press ready when you are set.' }),
        h('button', {
          class: `btn big ${ready ? '' : 'primary'}`,
          text: ready ? 'Not ready' : "I'm ready",
          attrs: { type: 'button', 'aria-pressed': String(ready) },
          on: { click: () => this.guest!.setReady(!ready) },
        }),
      ];
    });
  }

  private openSeats(l: Lobby): HTMLElement {
    const card = h('div', { class: 'slot empty' }, h('i', { class: 'ink-dot' }), h('div', { class: 'slot-body' }, h('div', { class: 'slot-name', text: 'Open seats' }), h('div', { class: 'slot-ctl dim', text: 'Share the invite link' })));
    card.style.setProperty('--ink', '#999');
    const host = this.host;
    const id = l.slots.find((s) => s.kind === 'empty')?.id;
    if (host && id !== undefined && this.game?.engine.bot) card.append(h('div', { class: 'slot-ctl' }, h('button', { class: 'btn tiny', text: '+ Bot', attrs: { type: 'button' }, on: { click: () => host.setSlot(id, 'bot', 'normal') } })));
    return card;
  }

  private slotCard(s: LobbySlot, seat: number): HTMLElement {
    const card = h('div', { class: `slot ${s.kind}${s.id === this.myId ? ' me' : ''}` });
    card.style.setProperty('--ink', seat >= 0 ? seatColor(seat) : '#999');
    const badges: (HTMLElement | null)[] = [];
    if (s.kind === 'host') badges.push(h('span', { class: 'tag', text: 'Host' }));
    if (s.kind === 'bot') badges.push(h('span', { class: 'tag', text: `Bot · ${s.botLevel ?? 'normal'}` }));
    if (s.kind === 'guest') badges.push(h('span', { class: `tag ${s.ready ? 'ok' : 'wait'}`, text: s.ready ? 'Ready' : 'Not ready' }));
    if (s.kind === 'guest') badges.push(h('span', { class: 'tag dim', attrs: { 'data-rtt-slot': String(s.id) } }));
    if (s.voiceId) badges.push(h('span', { class: 'tag voice', text: '🎤', attrs: { title: 'In voice chat' } }));
    const title = s.name + (s.id === this.myId ? ' (you)' : '');
    card.append(h('i', { class: 'ink-dot' }), h('div', { class: 'slot-body' }, h('div', { class: 'slot-name', text: title }), h('div', { class: 'slot-tags' }, ...badges)));

    const host = this.host;
    if (host && s.id !== 0) {
      const ctl = h('div', { class: 'slot-ctl' });
      if (s.kind === 'bot') {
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
    }
    return card;
  }

  // ---- match: host --------------------------------------------------------------------------

  /** Rematch with whoever is still here; if that no longer makes a valid match (a guest left), say so and go to the lobby. */
  private rematch(): void {
    const host = this.host!;
    host.releaseAway();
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
    const runner = new MatchRunner(game, players, settings, { majorityNext: true });
    this.runner = runner;
    // Each guest gets the shared public part plus only its own private part.
    const broadcast = () => host.sendViews((slot) => {
      const seat = this.seatOfSlot.get(slot);
      return seat === undefined ? undefined : withVotes(seat);
    });
    /** A seat's view plus the state of the "Next" button (public: only counts and the seat's own press). */
    const withVotes = (seat: Seat) => {
      const v = runnerVotes(runner, seat);
      return v ? { ...runner.view(seat), nx: [v.have, v.need, v.mine] } : runner.view(seat);
    };
    host.startMatch((slot): MatchStart | null => {
      const seat = this.seatOfSlot.get(slot);
      if (seat === undefined) return null;
      return {
        game: game.id,
        settings: settings as Record<string, unknown>,
        seat,
        players: players.map((p) => ({ seat: p.seat, name: p.name, kind: p.kind })),
        view: withVotes(seat),
        match: 0,
        elapsedMs: runner.timerElapsed,
      };
    });
    const source: MatchSource = {
      view: (seat) => runner.view(seat),
      submit: (seat, a) => {
        if (!runner.submit(seat, a)) sfx.play('error');
      },
      onChange: null,
      gone: () => runner.gone,
      nextVotes: () => runnerVotes(runner, 0),
    };
    runner.onChange = () => {
      broadcast();
      source.onChange?.();
    };
    this.lobbyEl = this.parts = null;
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
    this.remember();
    const players: PlayerInfo[] = start.players.map((p) => ({ ...p }));
    const src: MatchSource & { latest: PartyView<unknown, unknown>; nx: Nx } = {
      latest: view,
      nx: parseNx(start.view),
      nextVotes: () => src.nx,
      // Guests only hold their own view: public-only requests get it without the private part.
      view: (seat) => (seat === null ? { pub: src.latest.pub, priv: null } : src.latest),
      submit: (_seat, a) => this.guest!.sendAction(a),
      onChange: null,
    };
    this.guestSource = src;
    this.lobbyEl = this.parts = null;
    this.match = new MatchScreen({
      root: this.app.root,
      game,
      players,
      elapsedMs: start.elapsedMs,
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
    if (!yes) return;
    clearRejoin();
    this.app.home();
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
      this.host.onAction = this.host.onGuestLeft = this.host.onGuestAway = this.host.onGuestBack = null;
      this.host.close();
    }
    if (this.guest) {
      const g = this.guest;
      g.onMatchStart = g.onView = g.onReturnToLobby = g.onClosed = null;
      g.leave();
    }
  }
}
