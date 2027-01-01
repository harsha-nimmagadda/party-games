/** Steps of a reveal on a clock: once per key, skippable, and nothing left running after stop(). */
export interface Step {
  /** Milliseconds after the start. */
  at: number;
  /** `instant`: the reveal was skipped or joined late, so show the result without sound or show. */
  run(instant: boolean): void;
}

export const reducedMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export class Staging {
  private key: string | null = null;
  private todo: Step[] = [];
  private onEnd: ((instant: boolean) => void) | undefined;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;

  /** Starts a reveal. The same key again changes nothing, so it can be called on every update. */
  play(key: string, steps: Step[], onEnd?: (instant: boolean) => void, opts: { instant?: boolean } = {}): void {
    if (key === this.key) return;
    this.stop();
    this.key = key;
    this.todo = [...steps].sort((a, b) => a.at - b.at);
    this.onEnd = onEnd;
    this.startedAt = performance.now();
    if (opts.instant) this.skip();
    else this.next();
  }

  /** Still steps to come. */
  get running(): boolean {
    return this.timer !== null;
  }

  /** Milliseconds since the start (so that the tap that caused a reveal does not also skip it). */
  get age(): number {
    return performance.now() - this.startedAt;
  }

  /** Shows everything that is left, in order, at once. */
  skip(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    while (this.todo.length) this.todo.shift()!.run(true);
    this.end(true);
  }

  /** Forgets the reveal without showing the rest. */
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.todo = [];
    this.onEnd = undefined;
    this.key = null;
  }

  private next(): void {
    const s = this.todo[0];
    if (!s) return this.end(false);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.todo.shift();
      const key = this.key;
      s.run(false);
      if (this.key === key) this.next(); // a step may have started another reveal
    }, Math.max(0, s.at - (performance.now() - this.startedAt)));
  }

  private end(instant: boolean): void {
    const f = this.onEnd;
    this.onEnd = undefined;
    f?.(instant);
  }
}
