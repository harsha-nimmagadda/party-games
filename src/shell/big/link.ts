/**
 * Big-room match links (no DOM, unit-tested with the in-memory mesh).
 *  - BigHostLink: owns the MatchRunner on the host, routes `{a:'act'}` by authorId -> seat, and publishes
 *    `BigMatch` states (public view + sealed private views within the mesh budget) after every change.
 *  - BigGuestLink: turns incoming `BigMatch` states into `{ pub, priv }` for this player (decrypting only its own seat).
 */
import type { GameDef, PartyView, Seat } from '../../games/types';
import type { MeshHost, MeshPlayer } from '../../mesh/api';
import { textEncoder } from '../../mesh/util';
import { MatchRunner, type RunnerOpts } from '../runner';
import { MESH_STATE_MAX, STATE_SLACK, parseAct, type BigMatch } from './proto';
import { deriveSeatKey, openText, PrivPublisher, type SealKeys } from './seal';

export interface BigSeat {
  /** Mesh authorId. */
  id: string;
  name: string;
  /** The player's ECDH public key from its presence message ('' = unknown: that seat gets no secrets). */
  ek: string;
}

export interface BigHostOpts {
  mesh: MeshHost;
  roomId: string;
  game: GameDef;
  settings: unknown;
  round: number;
  /** Seat order. Must include the host itself (its own seat needs no encryption). */
  seats: BigSeat[];
  hostKeys: SealKeys;
  runnerOpts?: RunnerOpts;
  /** Republish interval while some private views are still unsent (ms). */
  keepaliveMs?: number;
}

export class BigHostLink {
  readonly runner: MatchRunner;
  readonly hostSeat: Seat;
  /** Fires after every state change (for the host's own match screen). */
  onChange: (() => void) | null = null;
  private readonly seatOf = new Map<string, Seat>();
  private readonly priv: PrivPublisher;
  private dirty = false;
  private busy = false;
  private closed = false;
  private lastSig = '';
  private lastPubAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private idle: Promise<void> = Promise.resolve();

  private constructor(private readonly o: BigHostOpts) {
    const players = o.seats.map((s, i) => ({ seat: i, name: s.name, kind: 'human' as const }));
    this.runner = new MatchRunner(o.game, players, o.settings, { mode: 'big', majorityNext: true, ...o.runnerOpts });
    o.seats.forEach((s, i) => this.seatOf.set(s.id, i));
    this.hostSeat = this.seatOf.get(o.mesh.authorId) ?? -1;
    this.priv = new PrivPublisher(o.round, o.seats.length);
    this.runner.onChange = () => {
      this.schedule();
      this.onChange?.();
    };
  }

  /** Derive every player's key, then publish the first state. */
  static async create(o: BigHostOpts): Promise<BigHostLink> {
    const link = new BigHostLink(o);
    await Promise.all(o.seats.map((s, seat) => (seat === link.hostSeat || !s.ek ? Promise.resolve(false) : link.priv.addSeat(seat, o.hostKeys.privateKey, s.ek, o.roomId, s.id))));
    link.schedule();
    const ms = o.keepaliveMs ?? 1500;
    link.timer = setInterval(() => {
      if (link.priv.pending || Date.now() - link.lastPubAt > 5000) link.schedule();
    }, ms);
    return link;
  }

  get round(): number {
    return this.o.round;
  }

  /** Seat of a mesh author in this match, or undefined (spectator). */
  seat(authorId: string): Seat | undefined {
    return this.seatOf.get(authorId);
  }

  /** A raw mesh action. Returns true if it was a valid action for this match and the engine accepted it. */
  handleAction(authorId: string, raw: unknown): boolean {
    const m = parseAct(raw);
    if (!m || m.r !== this.o.round) return false;
    const seat = this.seatOf.get(authorId);
    if (seat === undefined || seat === this.hostSeat) return false;
    return this.runner.submit(seat, m.x);
  }

  /** A seated player went silent for good. */
  leave(authorId: string): void {
    const seat = this.seatOf.get(authorId);
    if (seat === undefined || seat === this.hostSeat || this.runner.gone.has(seat) || this.runner.over) return;
    this.runner.leave(seat);
  }

  /** Resolves once the publish queue is empty (tests). */
  flushed(): Promise<void> {
    return this.idle;
  }

  private schedule(): void {
    if (this.closed) return;
    this.dirty = true;
    if (!this.busy) this.idle = this.flush();
  }

  private async flush(): Promise<void> {
    this.busy = true;
    try {
      while (this.dirty && !this.closed) {
        this.dirty = false;
        // Snapshot one state so the public view and the private views always belong together.
        const eng = this.o.game.engine;
        const st = this.runner.state;
        const now = Date.now();
        const votes = this.runner.nextVotes();
        const pub = eng.publicView(st);
        await this.priv.update((seat) => eng.privateView(st, seat), now);
        if (this.closed) return;
        const base: BigMatch = {
          t: 'match',
          round: this.o.round,
          game: this.o.game.id,
          settings: this.o.game.settings.parse(this.o.settings) as Record<string, unknown>,
          hk: this.o.hostKeys.publicB64,
          ids: this.o.seats.map((s) => s.id),
          names: this.o.seats.map((s) => s.name),
          pub,
          priv: {},
          ...(votes ? { nx: [votes.seats.length, votes.need] as [number, number] } : {}),
        };
        const baseBytes = textEncoder.encode(JSON.stringify(base)).length;
        const { priv } = this.priv.pick(MESH_STATE_MAX - STATE_SLACK - baseBytes, now);
        const sum = eng.summary(pub);
        const sig = JSON.stringify([sum.status, sum.toAct, sum.outcome, votes?.seats.length]);
        const urgent = sig !== this.lastSig;
        this.lastSig = sig;
        try {
          this.o.mesh.publish({ ...base, priv }, urgent);
          this.lastPubAt = Date.now();
        } catch (e) {
          console.error(`[big] could not publish ${this.o.game.id} state (${baseBytes} bytes without private views)`, e);
        }
      }
    } finally {
      this.busy = false;
    }
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.runner.stop();
    this.onChange = null;
  }
}

/** Player side of a big-room match. */
export class BigGuestLink {
  /** -1 = spectator (joined after the match started). */
  readonly seat: Seat;
  latest: PartyView<unknown, unknown> | null = null;
  private key: Promise<CryptoKey | null> | null = null;
  private keyFor = '';
  private lastSealed = '';
  private priv: unknown = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly game: GameDef,
    private readonly keys: SealKeys,
    private readonly roomId: string,
    private readonly myId: string,
    readonly round: number,
    ids: readonly string[],
  ) {
    this.seat = ids.indexOf(myId);
  }

  /** Feed a match state of this round. Resolves to the new `{ pub, priv }` or null if it was invalid. */
  ingest(m: BigMatch): Promise<PartyView<unknown, unknown> | null> {
    const run = this.chain.then(() => this.doIngest(m));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async doIngest(m: BigMatch): Promise<PartyView<unknown, unknown> | null> {
    if (m.round !== this.round) return null;
    const sealed = this.seat >= 0 ? m.priv[String(this.seat)] : undefined;
    if (sealed !== undefined && sealed !== this.lastSealed) {
      const key = await this.keyOf(m.hk);
      if (key) {
        try {
          this.priv = JSON.parse(await openText(key, m.round, this.seat, sealed));
          this.lastSealed = sealed;
        } catch {
          /* not for us / tampered: keep the previous private view */
        }
      }
    }
    // A private view may lag the public one by a state (budgeted publishing); if they do not fit together, show
    // the public part alone until the matching private part arrives.
    const view = this.game.engine.parseView({ pub: m.pub, priv: this.priv }) ?? (this.priv !== null ? this.game.engine.parseView({ pub: m.pub, priv: null }) : null);
    if (view) this.latest = view;
    return view;
  }

  private keyOf(hk: string): Promise<CryptoKey | null> {
    if (!this.key || this.keyFor !== hk) {
      this.keyFor = hk;
      this.key = deriveSeatKey(this.keys.privateKey, hk, this.roomId, this.myId).catch(() => null);
    }
    return this.key;
  }

  /** Send a game action for this match. Returns false if the mesh rate-limited it locally (> 8/s). */
  send(mesh: MeshPlayer, action: unknown): boolean {
    if (this.seat < 0) return false;
    return mesh.send({ a: 'act', r: this.round, x: action });
  }
}
