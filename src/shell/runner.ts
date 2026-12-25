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
  /**
   * Several people at their own screens: `{t:'next'}` (leave a reveal or result) needs more than half of the people who
   * could press it, so one player cannot skip it for everybody. The game's timer still moves things on.
   */
  majorityNext?: boolean;
}

/** People who want to go on from this reveal, and how many are needed. */
export interface NextVotes {
  seats: Seat[];
  need: number;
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
  private nextKey = '';
  private nextSeats = new Set<Seat>();
  private timerN: unknown;
  private timerSince = 0;
  private pubCache: { state: S; pub: unknown } | null = null;

  constructor(
    readonly game: GameDef<S>,
    readonly players: PlayerInfo[],
    readonly settings: unknown,
    private opts: RunnerOpts = {},
  ) {
    this.now = opts.now ?? (() => Date.now());
    this.state = game.engine.init(players, game.settings.parse(settings), opts.seed ?? randomSeed(), this.now(), opts.mode ?? 'online');
    this.trackTimer();
    this.startTimer();
    this.scheduleBots();
  }

  /** Every timed game bumps `pub.timer.n` when a timer (re)starts: remember when, for people who join mid-phase. */
  private trackTimer(): void {
    const n = (this.pub() as { timer?: { n?: unknown } | null } | null)?.timer?.n;
    if (n === this.timerN) return;
    this.timerN = n;
    this.timerSince = Date.now();
  }

  /** Real milliseconds the current phase timer has been running. */
  get timerElapsed(): number {
    return this.timerN === undefined ? 0 : Math.max(0, Date.now() - this.timerSince);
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
    if (this.opts.majorityNext && this.holdNext(seat, a)) return true;
    this.set(next);
    return true;
  }

  /** Who may press "Next" right now: people still here that the game lists as able to act. */
  private nextVoters(): Seat[] {
    return this.summary().toAct.filter((s) => this.players[s]?.kind === 'human' && !this.gone.has(s));
  }

  /** Counts a "next" press. True while more people are needed. */
  private holdNext(seat: Seat, a: unknown): boolean {
    if ((a as { t?: unknown }).t !== 'next') return false;
    const voters = this.nextVoters();
    if (!voters.includes(seat)) return false;
    const sum = this.summary();
    const key = JSON.stringify([(this.pub() as { phase?: unknown }).phase, sum.status, a, this.timerN ?? null]);
    if (key !== this.nextKey) this.nextSeats.clear();
    this.nextKey = key;
    this.nextSeats.add(seat);
    const v = this.nextVotes()!;
    if (v.seats.length >= v.need) {
      this.nextSeats.clear();
      return false;
    }
    this.onChange?.();
    return true;
  }

  nextVotes(): NextVotes | null {
    if (this.nextSeats.size === 0) return null;
    const voters = this.nextVoters();
    return { seats: voters.filter((s) => this.nextSeats.has(s)), need: Math.floor(voters.length / 2) + 1 };
  }

  /** Someone left: the presses so far may be enough now. */
  private recheckNext(): void {
    const v = this.nextVotes();
    if (!v || v.seats.length < v.need) return;
    const seat = v.seats[0]!;
    const a = (JSON.parse(this.nextKey) as unknown[])[2];
    const next = this.game.engine.apply(this.state, seat, a as never, this.now());
    if (next !== null) this.set(next);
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
      this.recheckNext();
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
    this.nextSeats.clear();
    this.state = this.game.engine.init(this.players, this.game.settings.parse(this.settings), randomSeed(), this.now(), this.opts.mode ?? 'online');
    this.timerN = undefined;
    this.trackTimer();
    this.startTimer();
    this.onChange?.();
    this.scheduleBots();
  }

  private set(next: S): void {
    this.state = next;
    this.trackTimer();
    if (this.nextSeats.size > 0) {
      // The presses only count for the screen they were made on.
      const [phase, status, , timer] = JSON.parse(this.nextKey) as unknown[];
      if ((this.pub() as { phase?: unknown }).phase !== phase || this.summary().status !== status || (this.timerN ?? null) !== timer) this.nextSeats.clear();
    }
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
