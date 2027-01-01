/** Screen flow: home (game shelf), game page, local setup, local matches, and entry points to online / big rooms. */
import { GAMES, getGame } from '../games/registry';
import type { GameDef, PlayerInfo, PlayMode } from '../games/types';
import { BOT_LEVELS, hostGame, joinGame, NetError, normalizeCode, type BotLevel } from '../net';
import { seatColor } from '../party/colors';
import { closeAllModals, confirmDialog, openModal, type ModalHandle } from '../ui/dialog';
import { h } from '../ui/dom';
import { Installer } from '../ui/install';
import { clearToasts } from '../ui/toast';
import { bigRoomScreen } from './big/room';
import type { Invite } from './big/proto';
import { SettingsFold } from './lobbyUi';
import { MatchScreen, runnerSource } from './matchScreen';
import { OnlineRoom } from './online';
import { clearRejoin, readRejoin, type RejoinInfo } from './rejoin';
import { displayName, loadPrefs, savePrefs, type LocalSeatPref, type Prefs } from './prefs';
import { MatchRunner } from './runner';
import { soundButton } from './soundBox';
import { setActiveGame } from './theme';

const LEVEL_TEXT: Record<BotLevel, string> = { easy: 'Easy bot', normal: 'Normal bot', hard: 'Hard bot' };

/** Anything that owns network resources and must be torn down when leaving (online room, big room). */
export interface Disposable {
  dispose(): void;
}

export class App {
  prefs: Prefs = loadPrefs();
  private match: MatchScreen | null = null;
  private runner: MatchRunner | null = null;
  private room: Disposable | null = null;
  private installer = new Installer();

  constructor(readonly root: HTMLElement) {}

  save(): void {
    savePrefs(this.prefs);
  }

  settingsFor(game: GameDef): unknown {
    return game.settings.parse(this.prefs.settings[game.id] ?? game.settings.defaults);
  }

  private stopAll(): void {
    closeAllModals();
    clearToasts();
    this.match?.destroy();
    this.match = null;
    this.runner?.stop();
    this.runner = null;
    this.room?.dispose();
    this.room = null;
  }

  /** Tear down whatever is running and show the home screen. */
  home(): void {
    this.stopAll();
    this.renderHome();
  }

  /** Replace whatever is running by a room (online or big). */
  setRoom(room: Disposable): void {
    this.stopAll();
    this.room = room;
  }

  nameField(): HTMLElement {
    const name = h('input', {
      class: 'name-input',
      attrs: { type: 'text', maxlength: '20', placeholder: 'Your name', autocomplete: 'nickname', 'aria-label': 'Your name', enterkeyhint: 'done' },
    });
    name.value = this.prefs.name;
    name.addEventListener('input', () => {
      this.prefs.name = name.value.slice(0, 20);
      this.save();
    });
    return h('label', { class: 'field name-field' }, h('span', { class: 'field-label', text: 'Your name' }), name);
  }

  private renderHome(): void {
    setActiveGame(null);
    const install = h('button', { class: 'btn small', text: '⤓ Install app', attrs: { type: 'button', hidden: '' }, on: { click: () => void this.installer.prompt() } });
    const syncInstall = () => (install.hidden = !this.installer.canInstall);
    this.installer.onChange = syncInstall;
    syncInstall();
    const back = readRejoin();
    const cards = GAMES.map((g, i) => {
      const card = h(
        'button',
        { class: 'card', attrs: { type: 'button' }, on: { click: () => this.gamePage(g) } },
        iconEl(g),
        h('span', { class: 'card-name', text: g.name }),
        h('span', { class: 'card-blurb', text: g.blurb }),
        h(
          'span',
          { class: 'card-badges' },
          h('span', { class: 'badge players', text: `👥 ${playersText(g)}` }),
          g.bigRoomMax ? h('span', { class: 'badge big', text: `Big room ${g.bigRoomMax}` }) : null,
          g.passAndPlay ? h('span', { class: 'badge one', text: 'One phone' }) : null,
        ),
      );
      card.style.setProperty('--tilt', `${((i * 37) % 5) - 2}deg`);
      card.style.setProperty('--ink', seatColor(i));
      return card;
    });
    const screen = h(
      'div',
      { class: 'screen home' },
      h(
        'header',
        { class: 'home-head' },
        h('h1', { class: 'logo' }, h('span', { class: 'logo-a', text: 'Party' }), ' ', h('span', { class: 'logo-b', text: 'Games' })),
        h('p', { class: 'tagline', text: 'No TV needed: everyone plays on their own phone. Online rooms, big rooms for a crowd, or one phone passed around.' }),
      ),
      back
        ? h(
            'div',
            { class: 'rejoin', attrs: { role: 'status' } },
            h('span', { text: `You were in room ${back.code}${back.game ? ` (${back.game})` : ''}` }),
            h('button', { class: 'btn small primary', text: 'Rejoin', attrs: { type: 'button' }, on: { click: () => void this.rejoin(back) } }),
            h('button', { class: 'icon-btn', text: '✕', attrs: { type: 'button', 'aria-label': 'Forget this room' }, on: { click: () => (clearRejoin(), this.renderHome()) } }),
          )
        : null,
      h(
        'div',
        { class: 'home-row' },
        this.nameField(),
        h('button', { class: 'btn primary', text: 'Join a room', attrs: { type: 'button' }, on: { click: () => this.joinDialog() } }),
        h('button', { class: 'btn', text: 'Join a big room', attrs: { type: 'button' }, on: { click: () => this.openBig() } }),
      ),
      GAMES.length ? h('div', { class: 'shelf' }, ...cards) : h('p', { class: 'hint', text: 'No games installed yet.' }),
      h('div', { class: 'home-row' }, soundButton('btn small', true), install),
    );
    this.root.replaceChildren(screen);
  }

  // ---- game page ----------------------------------------------------------------------------

  gamePage(game: GameDef): void {
    this.stopAll();
    setActiveGame(game.id);
    const fold = new SettingsFold();
    const renderSettings = () =>
      fold.render(game, this.settingsFor(game), () =>
        game.settings.form(
          () => this.settingsFor(game),
          (s) => {
            this.prefs.settings[game.id] = s;
            this.save();
            renderSettings();
          },
          false,
        ),
      );
    renderSettings();
    const big = (text: string, sub: string, onClick: () => void, cls = '') =>
      h('button', { class: `btn big ${cls}`, attrs: { type: 'button' }, on: { click: onClick } }, h('span', { class: 'big-main', text }), h('span', { class: 'big-sub', text: sub }));
    const modes: HTMLElement[] = [big('Online room', `${game.minPlayers}–${game.maxPlayers} players, each on their own phone`, () => void this.hostOnline(game), 'primary')];
    if (game.bigRoomMax) modes.push(big('Big room', `Up to ${game.bigRoomMax} players over a peer-to-peer mesh`, () => this.openBig(game)));
    if (game.passAndPlay) modes.push(big('Pass & play', `${game.minPlayers}–${game.maxPlayers} players sharing this phone`, () => this.localSetup(game, 'pass')));
    if (game.engine.bot) modes.push(big('Play vs computer', 'You against bots', () => this.localSetup(game, 'bots')));
    const screen = h(
      'div',
      { class: 'screen gamepage' },
      h('header', { class: 'mbar' }, h('button', { class: 'icon-btn', text: '←', attrs: { type: 'button', 'aria-label': 'Back' }, on: { click: () => this.home() } }), h('div', { class: 'mbar-title' }, h('h2', { text: game.name }))),
      h(
        'div',
        { class: 'gamepage-body' },
        h('div', { class: 'gamepage-top' }, game.renderHero ? game.renderHero() : iconEl(game), h('p', { class: 'gamepage-blurb', text: game.blurb })),
        h('div', { class: 'menu' }, ...modes),
        h('section', { class: 'panel' }, fold.el),
        h('section', { class: 'panel' }, h('h3', { class: 'sub', text: 'How to play' }), h('ul', { class: 'rules' }, ...game.rules.map((r) => h('li', { text: r })))),
      ),
    );
    this.root.replaceChildren(screen);
  }

  private localSetup(game: GameDef, mode: 'bots' | 'pass'): void {
    const me = displayName(this.prefs);
    const hasBots = !!game.engine.bot;
    const raw = this.prefs.seats[`${game.id}:${mode}`];
    const saved = Array.isArray(raw)
      ? raw.map((s): LocalSeatPref => ({
          name: typeof s?.name === 'string' ? s.name.slice(0, 20) : '',
          kind: s?.kind === 'human' || (hasBots && (BOT_LEVELS as string[]).includes(s?.kind)) ? s.kind : mode === 'bots' ? 'normal' : 'human',
        }))
      : null;
    const minSeats = Math.max(2, game.minPlayers);
    let seats: LocalSeatPref[] =
      saved && saved.length >= game.minPlayers && saved.length <= game.maxPlayers
        ? saved.map((s) => ({ ...s }))
        : mode === 'bots'
          ? [{ name: me, kind: 'human' }, ...Array.from({ length: Math.max(1, game.minPlayers - 1) }, () => ({ name: '', kind: 'normal' as const }))]
          : Array.from({ length: minSeats }, (_, i) => ({ name: i === 0 ? me : '', kind: 'human' as const }));
    seats[0] = { ...seats[0]!, name: seats[0]!.kind === 'human' ? me : seats[0]!.name };
    const list = h('div', { class: 'seat-list' });
    const err = h('p', { class: 'error', attrs: { hidden: '', role: 'alert' } });
    const render = () => {
      list.replaceChildren(
        ...seats.map((s, i) => {
          const name = h('input', { class: 'seat-name', attrs: { type: 'text', maxlength: '20', placeholder: s.kind === 'human' ? `Player ${i + 1}` : `Bot ${i + 1}`, 'aria-label': `Player ${i + 1} name` } });
          name.value = s.name;
          name.addEventListener('input', () => (s.name = name.value));
          let kind: HTMLElement | null = null;
          if (hasBots) {
            const sel = h(
              'select',
              { class: 'seat-kind', attrs: { 'aria-label': `Player ${i + 1} kind` } },
              h('option', { text: 'Human', attrs: { value: 'human' } }),
              ...BOT_LEVELS.map((l) => h('option', { text: LEVEL_TEXT[l], attrs: { value: l } })),
            );
            sel.value = s.kind;
            sel.addEventListener('change', () => {
              s.kind = sel.value as LocalSeatPref['kind'];
              render();
            });
            kind = sel;
          }
          const del = h('button', { class: 'btn tiny', text: '✕', attrs: { type: 'button', 'aria-label': 'Remove player' }, on: { click: () => ((seats = seats.filter((x) => x !== s)), render()) } });
          del.disabled = seats.length <= minSeats;
          const dot = h('i', { class: 'ink-dot' });
          dot.style.background = seatColor(i);
          return h('div', { class: `seat${hasBots ? '' : ' no-kind'}` }, dot, name, kind, del);
        }),
      );
      add.disabled = seats.length >= game.maxPlayers;
    };
    const add = h('button', {
      class: 'btn small',
      text: '+ Add player',
      attrs: { type: 'button' },
      on: { click: () => (seats.push({ name: '', kind: mode === 'bots' ? 'normal' : 'human' }), render()) },
    });
    render();
    const m: ModalHandle = openModal({
      title: mode === 'bots' ? 'Play vs computer' : 'Pass & play',
      variant: 'small',
      body: [h('p', { class: 'dim', text: game.settings.summary(this.settingsFor(game)) }), list, add, err],
      footer: [
        h('button', {
          class: 'btn primary',
          text: 'Start',
          attrs: { type: 'button' },
          on: {
            click: () => {
              if (!seats.some((s) => s.kind === 'human')) {
                err.textContent = 'Someone has to play! Make at least one seat Human.';
                err.hidden = false;
                return;
              }
              this.prefs.seats[`${game.id}:${mode}`] = seats.map((s) => ({ ...s }));
              if (seats[0]!.kind === 'human' && seats[0]!.name.trim()) this.prefs.name = seats[0]!.name.trim().slice(0, 20);
              this.save();
              m.close();
              this.startLocal(game, seats, mode);
            },
          },
        }),
      ],
    });
  }

  startLocal(game: GameDef, seats: LocalSeatPref[], mode: PlayMode): void {
    this.stopAll();
    const used = new Set<string>();
    const players: PlayerInfo[] = seats.map((s, i) => {
      let name = s.name.trim().slice(0, 20) || (s.kind === 'human' ? `Player ${i + 1}` : `Bot ${i + 1}`);
      while (used.has(name)) name = `${name.slice(0, 18)} ${i + 1}`;
      used.add(name);
      return { seat: i, name, kind: s.kind === 'human' ? 'human' : 'bot', botLevel: s.kind === 'human' ? undefined : s.kind };
    });
    const settings = this.settingsFor(game);
    const runner = new MatchRunner(game, players, settings, { mode });
    this.runner = runner;
    const localSeats = players.filter((p) => p.kind === 'human').map((p) => p.seat);
    this.match = new MatchScreen({
      root: this.root,
      game,
      players,
      settings,
      localSeats,
      mode,
      source: runnerSource(runner),
      onBack: () => {
        if (runner.over) return this.gamePage(game);
        void confirmDialog({ title: 'Quit this match?', ok: 'Quit', cancel: 'Keep playing', danger: true }).then((yes) => {
          if (yes) this.gamePage(game);
        });
      },
      resultButtons: () => [
        { label: 'Menu', onClick: () => this.gamePage(game) },
        { label: 'Play again', primary: true, onClick: () => runner.restart() },
      ],
    });
  }

  // ---- online -------------------------------------------------------------------------------

  joinDialog(prefill = ''): void {
    const name = h('input', { class: 'name-input', attrs: { type: 'text', maxlength: '20', placeholder: 'Your name', autocomplete: 'nickname' } });
    name.value = this.prefs.name;
    const code = h('input', { class: 'code-input', attrs: { type: 'text', maxlength: '9', placeholder: 'ABC123', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Room code' } });
    code.value = prefill;
    const err = h('p', { class: 'error', attrs: { hidden: '', role: 'alert' } });
    let sent = false; // a double tap must not join twice
    const go = () => {
      if (sent) return;
      const c = normalizeCode(code.value);
      if (!c) {
        err.textContent = 'Room codes are 6 letters/numbers.';
        err.hidden = false;
        code.focus();
        return;
      }
      sent = true;
      this.prefs.name = name.value.trim().slice(0, 20);
      this.save();
      m.close();
      void this.joinOnline(c);
    };
    const form = h(
      'form',
      { class: 'join-form', on: { submit: (e) => (e.preventDefault(), go()) } },
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Name' }), name),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Room code' }), code),
      err,
      h('button', { attrs: { type: 'submit', hidden: '' } }),
    );
    const m = openModal({
      title: 'Join a room',
      variant: 'small',
      body: [form],
      footer: [h('button', { class: 'btn primary', text: 'Join', attrs: { type: 'button' }, on: { click: go } })],
      initialFocus: () => (name.value ? code : name),
    });
    code.addEventListener('input', () => {
      const pos = code.selectionStart;
      code.value = code.value.toUpperCase();
      code.setSelectionRange(pos, pos);
    });
  }

  private busy(title: string): ModalHandle {
    return openModal({ title, variant: 'small', dismissible: false, body: [h('div', { class: 'spinner', attrs: { 'aria-hidden': 'true' } })] });
  }

  async alert(title: string, text: string): Promise<void> {
    await confirmDialog({ title, text, ok: 'OK' });
  }

  async hostOnline(game: GameDef): Promise<void> {
    const wait = this.busy('Opening a room…');
    try {
      const session = await hostGame(displayName(this.prefs), game.id, this.settingsFor(game) as Record<string, unknown>);
      wait.close();
      this.enterRoom(new OnlineRoom(this, session, null));
    } catch (e) {
      wait.close();
      await this.alert('Could not host', e instanceof Error ? e.message : String(e));
    }
  }

  /** Back into the room after a reload or a lost connection (the host keeps the seat for a while). */
  private async rejoin(info: RejoinInfo): Promise<void> {
    await this.joinOnline(info.code, info.token);
  }

  /** The connection to the host dropped. */
  async offerRejoin(reason: string): Promise<void> {
    const info = readRejoin();
    if (!info) return this.alert('Disconnected', reason);
    if (await confirmDialog({ title: 'Connection lost', text: 'Your seat is kept for a short while.', ok: 'Rejoin', cancel: 'Not now' })) await this.rejoin(info);
  }

  async joinOnline(code: string, token?: string): Promise<void> {
    // The same tab opening the same room again (a reloaded invite link) takes its old seat back.
    const known = readRejoin();
    const tok = token ?? (known?.code === code ? known.token : undefined);
    const wait = this.busy(`Joining ${code}…`);
    try {
      const session = await joinGame(code, displayName(this.prefs), {}, tok);
      wait.close();
      if (!getGame(session.lobby.game)) {
        session.leave();
        await this.alert('Could not join', 'The host is playing a game this version does not have. Refresh the page to update, then try again.');
        return;
      }
      this.enterRoom(new OnlineRoom(this, null, session));
    } catch (e) {
      wait.close();
      const msg = e instanceof NetError || e instanceof Error ? e.message : String(e);
      if (tok && e instanceof NetError && e.kind === 'unknown-code') clearRejoin(); // that room is gone
      if (!this.room) this.renderHome();
      await this.alert('Could not join', msg);
    }
  }

  private enterRoom(room: OnlineRoom): void {
    this.setRoom(room);
    room.showLobby();
  }

  // ---- big rooms ----------------------------------------------------------------------------

  /** Create / join screen for big rooms (optionally preselecting `game`, or joining `invite` right away). */
  openBig(game?: GameDef, invite?: Invite): void {
    this.stopAll();
    this.root.replaceChildren(bigRoomScreen(this, game, invite));
  }
}

export function playersText(g: GameDef): string {
  return g.minPlayers === g.maxPlayers ? `${g.minPlayers}` : `${g.minPlayers}–${g.maxPlayers}`;
}

export function iconEl(g: GameDef): HTMLElement {
  const wrap = h('span', { class: 'card-icon', attrs: { 'aria-hidden': 'true' } });
  wrap.innerHTML = `<svg viewBox="0 0 100 100" fill="none" stroke-linecap="round" stroke-linejoin="round">${g.icon}</svg>`;
  return wrap;
}
