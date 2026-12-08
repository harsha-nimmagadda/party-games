/**
 * Runs a game engine authoritatively: pass & play, vs computer, and as the online / big-room host.
 * Applies actions, ticks timers (from a Web Worker so a hidden host tab keeps running), plays bot seats. No DOM.
 */
import { makeRng, randomSeed } from '../games/rng';
import type { BotLevel, GameDef, PartyView, PlayerInfo, PlayMode, Seat, ViewSummary } from '../games/types';
import { startTicker } from './ticker';

export const TICK_MS = 200;
const BOT_DELAY_MS = 600;

export interface RunnerOpts {
  /** Clock (tests pass a fake). */
  now?: () => number;
  /** Disable the timers (tests drive tick() by hand). */
  manual?: boolean;
  /** Fixed seed (tests). */
  seed?: number;
  /** How the match is played (passed to engine.init). Default 'online'. */
  mode?: PlayMode;
}

export class MatchRunner<S = unknown> {
  state: S;
  /** Fires after every state change. */
  onChange: (() => void) | null = null;
  /** Seats that left for good (shown greyed out in the player strip). */
  readonly gone = new Set<Seat>();
  private stopTicker: (() => void) | null = null;
  private lastTick = 0;
  private botTimers = new Map<Seat, ReturnType<typeof setTimeout>>();
  private botRng = makeRng(randomSeed());
  private stopped = false;
  private readonly now: () => number;
  private pubCache: { state: S; pub: unknown } | null = null;

  constructor(
    readonly game: GameDef<S>,
    readonly players: PlayerInfo[],
    readonly settings: unknown,
    private opts: RunnerOpts = {},
  ) {
    this.now = opts.now ?? (() => Date.now());
    this.state = game.engine.init(players, game.settings.parse(settings), opts.seed ?? randomSeed(), this.now(), opts.mode ?? 'online');
    this.startTimer();
    this.scheduleBots();
  }

  private startTimer(): void {
    if (this.opts.manual || this.stopTicker) return;
    // The worker beats every 100 ms; tick the engine about every TICK_MS.
    this.stopTicker = startTicker(() => {
      const t = Date.now();
      if (t - this.lastTick < TICK_MS - 20) return;
      this.lastTick = t;
      this.tick();
    });
  }

  /** The public view of the current state (cached per state object). */
  pub(): unknown {
    if (this.pubCache?.state !== this.state) this.pubCache = { state: this.state, pub: this.game.engine.publicView(this.state) };
    return this.pubCache.pub;
  }

  /** Private part for one seat (null = no secrets right now). */
  priv(seat: Seat): unknown {
    return this.game.engine.privateView(this.state, seat);
  }

  summary(): ViewSummary {
    return this.game.engine.summary(this.pub());
  }

  get over(): boolean {
    return this.summary().outcome !== null;
  }

  /** `{ pub, priv }` for `seat`; seat null = public only (spectators, shared screen, results). */
  view(seat: Seat | null): PartyView<unknown, unknown> {
    return { pub: this.pub(), priv: seat === null ? null : this.priv(seat) };
  }

  /** Untrusted action from `seat` (UI or network). Returns true if it was legal and applied. */
  submit(seat: Seat, raw: unknown): boolean {
    if (this.stopped || seat < 0 || seat >= this.players.length) return false;
    const a = this.game.engine.parseAction(raw);
    if (a === null) return false;
    const next = this.game.engine.apply(this.state, seat, a, this.now());
    if (next === null) return false;
    this.set(next);
    return true;
  }

  tick(): void {
    if (this.stopped) return;
    // A bot that returned null ("wait") is asked again on the next tick, also for games without a tick().
    if (!this.game.engine.tick) return this.scheduleBots();
    const next = this.game.engine.tick(this.state, this.now());
    if (next !== null) this.set(next);
    else this.scheduleBots();
  }

  /**
   * `seat` left for good (guest disconnected / big-room player silent). Order: the engine's leave() hook if any;
   * else a bot takes over if the game has bots; else the seat just stays (timers keep the game moving).
   */
  leave(seat: Seat): 'skipped' | 'bot' | 'stays' {
    const p = this.players[seat];
    if (!p || this.stopped) return 'stays';
    this.gone.add(seat);
    const eng = this.game.engine;
    if (eng.leave) {
      const next = eng.leave(this.state, seat, this.now());
      if (next !== null) this.set(next);
      else this.onChange?.();
      return 'skipped';
    }
    if (eng.bot) {
      this.setBot(seat, 'normal');
      return 'bot';
    }
    this.onChange?.();
    return 'stays';
  }

  /** A human seat became a bot, or a bot seat changed level. No-op for games without bots. */
  setBot(seat: Seat, level: BotLevel): void {
    const p = this.players[seat];
    if (!p || !this.game.engine.bot) return;
    p.kind = 'bot';
    p.botLevel = level;
    this.onChange?.(); // the player strip shows the bot marker
    this.scheduleBots();
  }

  /** Start over with the same players and settings. */
  restart(): void {
    this.clearBots();
    this.stopped = false;
    this.gone.clear();
    this.state = this.game.engine.init(this.players, this.game.settings.parse(this.settings), randomSeed(), this.now(), this.opts.mode ?? 'online');
    this.startTimer();
    this.onChange?.();
    this.scheduleBots();
  }

  private set(next: S): void {
    this.state = next;
    this.onChange?.();
    this.scheduleBots();
  }

  private clearBots(): void {
    for (const t of this.botTimers.values()) clearTimeout(t);
    this.botTimers.clear();
  }

  private scheduleBots(): void {
    const bot = this.game.engine.bot;
    if (this.stopped || !bot || !this.players.some((p) => p.kind === 'bot')) return;
    const sum = this.summary();
    if (sum.outcome) return;
    for (const seat of sum.toAct) {
      const p = this.players[seat];
      if (!p || p.kind !== 'bot' || this.botTimers.has(seat)) continue;
      const delay = this.game.engine.botDelayMs ?? BOT_DELAY_MS;
      const before = this.state;
      const run = () => {
        this.botTimers.delete(seat);
        if (this.stopped) return;
        // Another change happened meanwhile; re-check it is still this bot's move.
        if (this.state !== before && !this.summary().toAct.includes(seat)) return;
        const a = bot(this.state, seat, p.botLevel ?? 'normal', this.botRng, this.now());
        if (a === null) return; // asked again on the next change/tick
        const next = this.game.engine.apply(this.state, seat, a, this.now());
        if (next === null) {
          console.warn(`[${this.game.id}] bot for seat ${seat} returned an illegal action`, a);
          return;
        }
        this.set(next);
      };
      if (this.opts.manual) {
        this.botTimers.set(seat, setTimeout(() => undefined, 0));
        queueMicrotask(run);
      } else {
        this.botTimers.set(seat, setTimeout(run, delay * (0.75 + Math.random() * 0.5)));
      }
    }
  }

  stop(): void {
    this.stopped = true;
    this.stopTicker?.();
    this.stopTicker = null;
    this.clearBots();
    this.onChange = null;
  }
}
