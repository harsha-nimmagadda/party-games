/**
 * NODS of a phone held to the forehead, screen facing the room: face DOWN = got it, face UP = pass.
 *
 * Works from the direction the screen faces (cos beta * cos gamma = how far it looks up), not from beta or gamma alone, so
 * portrait, both landscape directions and a phone with rotation lock all behave the same.
 *
 * One nod counts once: after a nod the phone has to be held upright again for a moment, and the swing back past upright
 * (which can go beyond the other trigger) is ignored during the rest time.
 */
import { Tilt } from '../../party/tilt';

export type Nod = 'got' | 'pass';

/** Upright when within this many degrees of vertical. */
export const UPRIGHT = 25;
/** A nod goes at least this far from vertical. */
export const TRIGGER = 42;
/** Upright this long before a nod can count. */
export const SETTLE_MS = 140;
/** Rest after a nod, in which nothing counts. */
export const REST_MS = 650;

/** Degrees the screen leans from vertical: > 0 towards the floor, < 0 towards the ceiling, +-90 = lying flat. */
export function lean(beta: number, gamma: number): number {
  const r = Math.PI / 180;
  const up = Math.cos(beta * r) * Math.cos(gamma * r);
  return -Math.asin(Math.max(-1, Math.min(1, up))) / r;
}

/** Pure state machine: feed it sensor readings, it answers with a nod or null. */
export class NodDetector {
  private uprightSince: number | null = null;
  private armed = false;
  private lastNod = -Infinity;

  feed(beta: number, gamma: number, now: number): Nod | null {
    const a = lean(beta, gamma);
    if (now - this.lastNod < REST_MS) {
      this.uprightSince = null;
      return null;
    }
    if (Math.abs(a) <= UPRIGHT) {
      this.uprightSince ??= now;
      if (now - this.uprightSince >= SETTLE_MS) this.armed = true;
      return null;
    }
    this.uprightSince = null;
    if (!this.armed || Math.abs(a) < TRIGGER) return null;
    this.armed = false;
    this.lastNod = now;
    return a > 0 ? 'got' : 'pass';
  }
}

/** The sensor side: permission, listening, and whether any reading ever came in. */
export class NodSensor {
  private handler: ((e: Event) => void) | null = null;
  /** A real reading has arrived since start(). Phones without the sensor never send one. */
  hasData = false;

  /** iOS asks the player, and only from inside a tap. Anything but a clear yes means: tap only. */
  static async allow(): Promise<boolean> {
    try {
      return Tilt.supported() && (await new Tilt().requestPermission());
    } catch {
      return false;
    }
  }

  start(onNod: (n: Nod) => void): void {
    this.stop();
    const det = new NodDetector();
    this.hasData = false;
    this.handler = (ev) => {
      const e = ev as DeviceOrientationEvent;
      if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;
      this.hasData = true;
      const nod = det.feed(e.beta, e.gamma, performance.now());
      if (nod) onNod(nod);
    };
    window.addEventListener('deviceorientation', this.handler);
  }

  stop(): void {
    if (this.handler) window.removeEventListener('deviceorientation', this.handler);
    this.handler = null;
  }

  get listening(): boolean {
    return this.handler !== null;
  }
}
