/**
 * Big rooms (up to 100 players over the gossip mesh in src/mesh), game-agnostic:
 * create/join screen, lobby (roster, game picker limited to games with bigRoomMax, settings, chat), matches,
 * spectating for people who join mid-match, play again. Invite link: `#big=<roomId>` (+ `&k=<password>`).
 * The match itself runs in BigHostLink / BigGuestLink (./link.ts); private views are sealed per player (./seal.ts).
 */
import { GAMES, getGame } from '../../games/registry';
import type { GameDef, PartyView, PlayerInfo, Seat } from '../../games/types';
import { hostMesh, joinMesh } from '../../mesh';
import type { MeshChat, MeshHost, MeshPlayer, MeshStats } from '../../mesh/api';
import { avatar } from '../../party/avatar';
import { ChatPanel } from '../../ui/chat';
import { closeAllModals, confirmDialog } from '../../ui/dialog';
import { h } from '../../ui/dom';
import { toggle } from '../../ui/widgets';
import { clearToasts, toast } from '../../ui/toast';
import type { App } from '../app';
import { MatchScreen, type MatchSource } from '../matchScreen';
import { displayName } from '../prefs';
import { sfx } from '../sfx';
import { BigGuestLink, BigHostLink, type BigSeat } from './link';
import {
  cleanName,
  makeInvite,
  parseBigState,
  parseInvite,
  parseJoin,
  PRESENCE_MS,
  PRESENCE_TTL_MS,
  uniqueNames,
  type BigLobby,
  type BigMatch,
  type Invite,
  type LobbyPlayer,
} from './proto';
import { createSealKeys, type SealKeys } from './seal';

/** Games that can be played in a big room. */
export const BIG_GAMES = (): GameDef[] => GAMES.filter((g) => !!g.bigRoomMax);

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : 'Could not open the mesh');

// ---- create / join screen ------------------------------------------------------------------------

export function bigRoomScreen(app: App, game?: GameDef, preset?: Invite): HTMLElement {
  const p = app.prefs;
  // First-time visitors arriving by invite get a generated name so they join in one tap.
  if (preset && !p.name.trim()) {
    p.name = `Guest${100 + Math.floor(Math.random() * 900)}`;
    app.save();
  }
  const games = BIG_GAMES();
  let includePw = false;
  const status = h('p', { class: 'hint', attrs: { role: 'status' } });
  const sel = h('select', { class: 'game-select', attrs: { 'aria-label': 'Game' } }, ...games.map((g) => h('option', { text: `${g.name} (up to ${g.bigRoomMax})`, attrs: { value: g.id } })));
  if (game && game.bigRoomMax) sel.value = game.id;
  const pwNew = h('input', { class: 'name-input', attrs: { type: 'text', maxlength: '40', placeholder: 'Optional password (private room)', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Room password' } });
  const create = h('button', { class: 'btn big primary', text: 'Create big room', attrs: { type: 'button' } });
  create.disabled = games.length === 0;
  create.addEventListener('click', () => {
    const g = getGame(sel.value);
    if (!g) return;
    create.disabled = true;
    status.textContent = 'Opening the mesh…';
    const pw = pwNew.value.trim();
    Promise.all([hostMesh(displayName(p), pw ? { password: pw } : {}), createSealKeys()])
      .then(([mesh, keys]) => {
        const room = new BigRoom(app, mesh, null, keys, displayName(p), pw || null, includePw && !!pw, g);
        app.setRoom(room);
        room.showLobby();
      })
      .catch((e: unknown) => {
        create.disabled = false;
        status.textContent = errMsg(e);
      });
  });
  const link = h('input', { class: 'name-input', attrs: { type: 'text', placeholder: 'Paste invite link or room id', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Invite link or room id' } });
  link.value = preset ? `#big=${preset.room}` : '';
  const pwJoin = h('input', { class: 'name-input', attrs: { type: 'text', maxlength: '40', placeholder: 'Password (if the room is private)', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Room password' } });
  pwJoin.value = preset?.pw ?? '';
  const join = h('button', { class: 'btn big primary', text: 'Join big room', attrs: { type: 'button' } });
  join.addEventListener('click', () => {
    const inv = parseInvite(link.value);
    if (!inv) {
      status.textContent = 'That does not look like a big-room link or id.';
      return;
    }
    join.disabled = true;
    status.textContent = 'Looking for the room…';
    const pw = pwJoin.value.trim() || inv.pw || '';
    Promise.all([joinMesh(inv.room, displayName(p), pw ? { password: pw } : {}), createSealKeys()])
      .then(([mesh, keys]) => {
        const room = new BigRoom(app, null, mesh, keys, displayName(p), pw || null, false, null);
        app.setRoom(room);
        room.showLobby();
      })
      .catch((e: unknown) => {
        join.disabled = false;
        status.textContent = errMsg(e);
      });
  });
  link.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join.click();
  });
  const el = h(
    'div',
    { class: 'screen gamepage' },
    h('header', { class: 'mbar' }, h('button', { class: 'icon-btn', text: '←', attrs: { type: 'button', 'aria-label': 'Back' }, on: { click: () => (game ? app.gamePage(game) : app.home()) } }), h('div', { class: 'mbar-title' }, h('h2', { text: 'Big room' }))),
    h(
      'div',
      { class: 'gamepage-body' },
      h('section', { class: 'panel' }, app.nameField(), h('p', { class: 'hint left', text: 'Big rooms hold up to 100 players over a peer-to-peer mesh. No server: phones find each other through public trackers and relays. There is text chat but no voice.' })),
      h(
        'section',
        { class: 'panel stack' },
        h('h3', { class: 'sub', text: 'Create' }),
        games.length ? h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Game' }), sel) : h('p', { class: 'hint', text: 'No game supports big rooms yet.' }),
        pwNew,
        toggle('Put the password in the invite link', () => includePw, (v) => (includePw = v)),
        create,
      ),
      h('section', { class: 'panel stack' }, h('h3', { class: 'sub', text: 'Join' }), link, pwJoin, join),
      status,
    ),
  );
  if (preset) queueMicrotask(() => join.click());
  return el;
}

/** Invite link (#big=ROOM[&k=PW]): returns true if handled. */
export function handleBigInvite(app: App): boolean {
  if (!/(^|[#&])big=/.test(location.hash)) return false;
  const inv = parseInvite(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  if (!inv) return false;
  app.openBig(undefined, inv);
  return true;
}

// ---- the room ------------------------------------------------------------------------------------

interface PlayerRec {
  name: string;
  ek: string;
  seen: number;
}

type Mode = 'lobby' | 'match';

const hashCode = (s: string): number => {
  let x = 0;
  for (let i = 0; i < s.length; i++) x = (Math.imul(x, 31) + s.charCodeAt(i)) | 0;
  return Math.abs(x);
};

/** A big room as host (mesh = MeshHost) or player (MeshPlayer). */
export class BigRoom {
  private readonly hostMesh: MeshHost | null;
  private readonly guestMesh: MeshPlayer | null;
  private readonly myId: string;
  private readonly roomId: string;
  private readonly chat: ChatPanel;
  private disposed = false;
  private mode: Mode = 'lobby';
  private timers: ReturnType<typeof setInterval>[] = [];
  private stats: MeshStats | null = null;
  private heardState = false;
  private match: MatchScreen | null = null;
  // host
  private readonly players = new Map<string, PlayerRec>();
  private gameId: string;
  private settings: Record<string, unknown>;
  private round = 0;
  private hostLink: BigHostLink | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private starting = false;
  // guest
  private lobby: BigLobby | null = null;
  private guestLink: BigGuestLink | null = null;
  private guestSource: (MatchSource & { latest: PartyView<unknown, unknown> | null }) | null = null;
  // lobby DOM
  private refs: { body: HTMLElement; stats: HTMLElement } | null = null;

  constructor(
    private readonly app: App,
    host: MeshHost | null,
    guest: MeshPlayer | null,
    private readonly keys: SealKeys,
    name: string,
    private readonly password: string | null,
    private readonly pwInLink: boolean,
    game: GameDef | null,
  ) {
    this.hostMesh = host;
    this.guestMesh = guest;
    const m = (host ?? guest)!;
    this.myId = m.authorId;
    this.roomId = m.roomId;
    const g = game ?? BIG_GAMES()[0];
    this.gameId = g?.id ?? '';
    this.settings = g ? (app.settingsFor(g) as Record<string, unknown>) : {};
    this.chat = new ChatPanel(() => 0, (t) => this.mesh.sendChat(t), null, 'Big rooms have text chat only');
    m.onChat = (c: MeshChat) => this.chat.addLine({ from: c.self ? 0 : 1 + (hashCode(c.authorId) % 97), name: cleanName(c.nick), text: c.text });
    m.onStats = (s) => {
      this.stats = s;
      this.renderStats();
    };
    if (host) {
      this.players.set(this.myId, { name: cleanName(name), ek: keys.publicB64, seen: Date.now() });
      host.onAction = (id, raw) => this.onHostAction(id, raw);
      this.timers.push(setInterval(() => this.hostTick(), 3000));
    }
    if (guest) {
      guest.onState = (raw) => this.onState(raw);
      guest.onLost = (why) => {
        if (this.disposed) return;
        this.app.home();
        toast(`Lost the room: ${why}`, { ms: 4000 });
      };
      const hello = () => guest.send({ a: 'join', name: cleanName(name), ek: keys.publicB64 });
      hello();
      this.timers.push(setInterval(hello, PRESENCE_MS));
      const t = setTimeout(() => {
        if (!this.heardState && !this.disposed) toast('Still looking for the room… check the link and password.', { ms: 5000 });
      }, 15000);
      this.timers.push(t as unknown as ReturnType<typeof setInterval>);
    }
  }

  private get mesh(): MeshHost | MeshPlayer {
    return (this.hostMesh ?? this.guestMesh)!;
  }

  private get game(): GameDef | undefined {
    return getGame(this.hostMesh ? this.gameId : (this.lobby?.game ?? ''));
  }

  // ---- host: roster ------------------------------------------------------------------------------

  private roster(): LobbyPlayer[] {
    if (this.hostMesh) return [...this.players].map(([id, p]) => ({ id, name: p.name }));
    return this.lobby?.players ?? [];
  }

  private onHostAction(id: string, raw: unknown): void {
    const j = parseJoin(raw);
    if (j) {
      const p = this.players.get(id);
      if (p) {
        p.seen = Date.now();
        if (p.name !== j.name || (j.ek && p.ek !== j.ek)) {
          p.name = j.name;
          if (j.ek) p.ek = j.ek;
          this.dirty();
        }
      } else if (this.players.size < 100) {
        this.players.set(id, { name: j.name, ek: j.ek, seen: Date.now() });
        this.dirty();
      }
      return;
    }
    this.hostLink?.handleAction(id, raw);
  }

  private hostTick(): void {
    const now = Date.now();
    if (this.mode === 'lobby') {
      for (const [id, p] of this.players) if (id !== this.myId && now - p.seen > PRESENCE_TTL_MS) this.players.delete(id);
      this.flush();
    } else if (this.hostLink) {
      for (const [id, p] of this.players) if (id !== this.myId && now - p.seen > PRESENCE_TTL_MS) this.hostLink.leave(id);
    }
  }

  private dirty(): void {
    if (!this.hostMesh || this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (this.mode === 'lobby') this.flush();
    }, 250);
  }

  private flush(urgent = false): void {
    if (!this.hostMesh || this.mode !== 'lobby') return;
    this.hostMesh.publish(this.lobbyState(), urgent);
    this.render();
  }

  private lobbyState(): BigLobby {
    return { t: 'lobby', round: this.round, host: this.myId, game: this.gameId, settings: this.settings, players: this.roster() };
  }

  // ---- lobby screen ------------------------------------------------------------------------------

  showLobby(): void {
    this.endMatch();
    closeAllModals();
    clearToasts();
    this.mode = 'lobby';
    this.chat.setMode('lobby');
    const body = h('div', { class: 'big-lobby-body' });
    const stats = h('p', { class: 'hint mesh-stats' });
    this.refs = { body, stats };
    const invite = makeInvite(this.roomId, this.pwInLink ? this.password : null, location);
    const copy = h('button', { class: 'btn small', text: '📋 Copy invite link', attrs: { type: 'button' } });
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(invite);
        copy.textContent = '✓ Copied';
      } catch {
        window.prompt('Copy this invite link:', invite);
      }
      setTimeout(() => (copy.textContent = '📋 Copy invite link'), 1800);
    });
    const el = h(
      'div',
      { class: 'screen lobby' },
      h(
        'header',
        { class: 'lobby-head' },
        h('div', { class: 'room' }, h('span', { class: 'field-label', text: this.password ? 'Big room (private)' : 'Big room' }), h('div', { class: 'room-code room-id', text: this.roomId })),
        h('div', { class: 'room-btns' }, copy, h('button', { class: 'btn small', text: 'Leave', attrs: { type: 'button' }, on: { click: () => void this.leave() } })),
      ),
      h('div', { class: 'lobby-grid' }, body, this.chat.el),
      stats,
    );
    this.app.root.replaceChildren(el);
    this.render();
    this.renderStats();
    if (this.hostMesh) this.hostMesh.publish(this.lobbyState(), true);
  }

  private render(): void {
    const r = this.refs;
    if (!r || this.mode !== 'lobby' || !r.body.isConnected) return;
    const game = this.game;
    const roster = this.roster();
    const host = !!this.hostMesh;
    // Game picker (host) / name (guest).
    let gameEl: HTMLElement;
    if (host) {
      const sel = h('select', { class: 'game-select', attrs: { 'aria-label': 'Game' } }, ...BIG_GAMES().map((g) => h('option', { text: `${g.name} (${g.minPlayers}–${g.bigRoomMax})`, attrs: { value: g.id } })));
      sel.value = this.gameId;
      sel.addEventListener('change', () => {
        const g = getGame(sel.value);
        if (!g) return;
        this.gameId = g.id;
        this.settings = this.app.settingsFor(g) as Record<string, unknown>;
        this.flush(true);
      });
      gameEl = h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Game' }), sel);
    } else {
      gameEl = h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Game (host picks)' }), h('div', { class: 'game-name', text: game?.name ?? (this.lobby ? this.lobby.game : 'Connecting…') }));
    }
    const settingsEl = h('div', { class: 'lobby-settings' });
    if (game) {
      settingsEl.append(
        game.settings.form(
          () => game.settings.parse(host ? this.settings : (this.lobby?.settings ?? {})),
          (s) => {
            if (!host) return;
            this.settings = s as Record<string, unknown>;
            this.app.prefs.settings[game.id] = s;
            this.app.save();
            this.flush(true);
          },
          !host,
        ),
      );
    }
    const max = game?.bigRoomMax ?? 100;
    const hostId = host ? this.myId : (this.lobby?.host ?? '');
    const list = h(
      'div',
      { class: 'roster', attrs: { role: 'list' } },
      ...roster.map((p, i) => {
        const row = h(
          'div',
          { class: `roster-row${p.id === this.myId ? ' me' : ''}${i >= max ? ' over' : ''}`, attrs: { role: 'listitem' } },
          avatar(p.name, i, 'sm'),
          h('span', { class: 'roster-name', text: p.name + (p.id === this.myId ? ' (you)' : '') }),
          p.id === hostId ? h('span', { class: 'tag', text: 'Host' }) : null,
          i >= max ? h('span', { class: 'tag wait', text: 'Waits' }) : null,
        );
        if (host && p.id !== this.myId) {
          row.append(
            h('button', {
              class: 'btn tiny danger',
              text: 'Kick',
              attrs: { type: 'button' },
              on: {
                click: () =>
                  void confirmDialog({ title: `Remove ${p.name}?`, ok: 'Remove', cancel: 'Cancel', danger: true }).then((y) => {
                    if (!y) return;
                    this.hostMesh?.ban(p.id);
                    this.players.delete(p.id);
                    this.flush(true);
                  }),
              },
            }),
          );
        }
        return row;
      }),
    );
    let actions: HTMLElement;
    if (host) {
      const n = Math.min(roster.length, max);
      const ok = !!game && n >= game.minPlayers;
      const start = h('button', { class: 'btn big primary', text: 'Start match', attrs: { type: 'button' }, on: { click: () => void this.hostStart() } });
      start.disabled = !ok || this.starting;
      actions = h(
        'div',
        { class: 'lobby-actions' },
        !ok && game ? h('p', { class: 'hint', text: `Needs at least ${game.minPlayers} players: share the invite link` }) : null,
        roster.length > max ? h('p', { class: 'hint', text: `${game?.name} takes ${max}: the last ${roster.length - max} will watch` }) : null,
        start,
      );
    } else {
      const inRoster = roster.some((p) => p.id === this.myId);
      actions = h('div', { class: 'lobby-actions' }, h('p', { class: 'hint', text: !this.lobby ? 'Connecting to the room…' : !inRoster ? 'Joining the roster…' : 'Waiting for the host to start…' }));
    }
    r.body.replaceChildren(
      h('section', { class: 'panel' }, gameEl, h('h3', { class: 'sub', text: 'Settings' }), settingsEl, h('h3', { class: 'sub', text: `Players (${roster.length})` }), list),
      actions,
    );
  }

  private renderStats(): void {
    const el = this.refs?.stats;
    if (!el || !el.isConnected) return;
    const s = this.stats;
    el.textContent = s ? `mesh: ${s.neighbours} neighbours · ${Number.isFinite(s.hops) ? s.hops : '?'} hops · ${s.players} players` : 'mesh: connecting…';
  }

  // ---- matches: host -----------------------------------------------------------------------------

  private async hostStart(): Promise<void> {
    const host = this.hostMesh;
    const game = this.game;
    if (!host || !game || this.starting) return;
    const max = game.bigRoomMax ?? game.maxPlayers;
    const roster = this.roster().slice(0, max);
    if (roster.length < game.minPlayers) {
      toast(`Needs at least ${game.minPlayers} players.`);
      return;
    }
    this.starting = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const names = uniqueNames(roster.map((p) => p.name));
    const seats: BigSeat[] = roster.map((p, i) => ({ id: p.id, name: names[i]!, ek: this.players.get(p.id)?.ek ?? '' }));
    this.endMatch();
    this.round++;
    let link: BigHostLink;
    try {
      link = await BigHostLink.create({ mesh: host, roomId: this.roomId, game, settings: this.settings, round: this.round, seats, hostKeys: this.keys });
    } finally {
      this.starting = false;
    }
    if (this.disposed) return link.close();
    this.hostLink = link;
    this.mode = 'match';
    this.refs = null;
    const runner = link.runner;
    const players: PlayerInfo[] = runner.players;
    const source: MatchSource = {
      view: (seat) => runner.view(seat),
      submit: (seat, a) => {
        if (!runner.submit(seat, a)) sfx.play('error');
      },
      onChange: null,
      gone: () => runner.gone,
    };
    link.onChange = () => source.onChange?.();
    this.match = new MatchScreen({
      root: this.app.root,
      game,
      players,
      settings: this.settings,
      localSeats: link.hostSeat >= 0 ? [link.hostSeat] : [],
      mode: 'big',
      source,
      chat: this.chat,
      onBack: () => void this.leave(),
      resultButtons: () => [
        { label: 'Lobby', onClick: () => this.backToLobby() },
        { label: 'Play again', primary: true, onClick: () => this.rematch() },
      ],
    });
  }

  private backToLobby(): void {
    const now = Date.now();
    for (const p of this.players.values()) p.seen = now;
    this.showLobby();
  }

  private rematch(): void {
    const now = Date.now();
    for (const p of this.players.values()) p.seen = now;
    void this.hostStart();
  }

  // ---- matches: player ---------------------------------------------------------------------------

  private onState(raw: unknown): void {
    if (this.disposed) return;
    const st = parseBigState(raw);
    if (!st) return;
    this.heardState = true;
    if (st.t === 'lobby') {
      this.lobby = st;
      if (this.mode !== 'lobby') this.showLobby();
      else this.render();
      return;
    }
    void this.onMatch(st);
  }

  private async onMatch(st: BigMatch): Promise<void> {
    const game = getGame(st.game);
    if (!game) return;
    let link = this.guestLink;
    if (!link || link.round !== st.round) {
      link = new BigGuestLink(game, this.keys, this.roomId, this.myId, st.round, st.ids);
      this.guestLink = link;
      const view = await link.ingest(st);
      if (!view || this.guestLink !== link || this.disposed) return;
      this.startGuestMatch(game, st, link);
      return;
    }
    const view = await link.ingest(st);
    if (view && this.guestSource && this.guestLink === link) {
      this.guestSource.latest = view;
      this.guestSource.onChange?.();
    }
  }

  private startGuestMatch(game: GameDef, st: BigMatch, link: BigGuestLink): void {
    const guest = this.guestMesh!;
    this.endMatch(false);
    closeAllModals();
    this.mode = 'match';
    this.refs = null;
    const players: PlayerInfo[] = st.names.map((name, seat) => ({ seat, name, kind: 'human' }));
    const src: MatchSource & { latest: PartyView<unknown, unknown> | null } = {
      latest: link.latest,
      view: (seat) => {
        const v = src.latest ?? { pub: st.pub, priv: null };
        return seat === null ? { pub: v.pub, priv: null } : v;
      },
      submit: (_seat: Seat, a) => {
        if (!link.send(guest, a)) toast('Slow down a little!');
      },
      onChange: null,
    };
    this.guestSource = src;
    const spectator = link.seat < 0;
    this.match = new MatchScreen({
      root: this.app.root,
      game,
      players,
      settings: st.settings,
      localSeats: spectator ? [] : [link.seat],
      mode: 'big',
      source: src,
      chat: this.chat,
      banner: spectator ? 'Spectating: you will join the next match' : undefined,
      onBack: () => void this.leave(),
      resultButtons: () => [{ label: 'Leave room', onClick: () => void this.leave(true) }],
      resultNote: 'Waiting for the host: play again or back to the lobby…',
    });
  }

  // ---- lifecycle ---------------------------------------------------------------------------------

  private endMatch(dropLink = true): void {
    this.match?.destroy();
    this.match = null;
    this.hostLink?.close();
    this.hostLink = null;
    this.guestSource = null;
    if (dropLink) this.guestLink = null;
  }

  async leave(force = false): Promise<void> {
    const yes =
      force ||
      (await confirmDialog({
        title: this.hostMesh ? 'Close the room?' : 'Leave the room?',
        text: this.hostMesh ? 'Big rooms close for everyone when the host leaves.' : undefined,
        ok: this.hostMesh ? 'Close room' : 'Leave',
        cancel: 'Stay',
        danger: true,
      }));
    if (yes) this.app.home();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.endMatch();
    for (const t of this.timers) {
      clearInterval(t);
      clearTimeout(t);
    }
    if (this.flushTimer) clearTimeout(this.flushTimer);
    const m = this.mesh;
    m.onChat = null;
    m.onStats = null;
    if (this.hostMesh) this.hostMesh.onAction = null;
    if (this.guestMesh) {
      this.guestMesh.onState = null;
      this.guestMesh.onLost = null;
    }
    this.chat.dispose();
    m.close();
  }
}
