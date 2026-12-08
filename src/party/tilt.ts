/**
 * TILT for phone-on-forehead games (On Your Head). The player holds the phone against the forehead, screen facing
 * the room, and nods: tilt the screen DOWN (towards the floor) = correct, tilt it UP (towards the ceiling) = pass.
 *
 * Uses DeviceOrientationEvent (beta / gamma). iOS 13+ needs a permission prompt that must be triggered from a tap:
 * call `await tilt.requestPermission()` inside a click handler before `start()`. Always also show fallback buttons
 * (desktop, permission denied, no sensor): `tiltFallback()`.
 *
 * Detection (classifyTilt, pure and unit-tested): in landscape the phone upright has |gamma| ~ 90; tilting either
 * way brings |gamma| towards 0, and |beta| > 90 tells face-down from face-up. In portrait, beta ~ 90 upright,
 * ~180 face-down, ~0 face-up. A tilt fires once, then the phone must come back to upright (and DEBOUNCE_MS pass)
 * before the next one.
 */
import { h } from '../ui/dom';

export type TiltPose = 'upright' | 'down' | 'up' | 'between';
export type TiltResult = 'correct' | 'pass';

/** Upright when within this many degrees of vertical; tilted when more than TRIGGER_DEG away from vertical. */
export const UPRIGHT_DEG = 25;
export const TRIGGER_DEG = 50;
export const DEBOUNCE_MS = 700;

/** Pure classification. `angle` = screen.orientation.angle (0 / 180 portrait, 90 / 270 or -90 landscape). */
export function classifyTilt(beta: number, gamma: number, angle: number): TiltPose {
  const landscape = Math.abs(angle % 180) === 90;
  if (landscape) {
    const fromVertical = 90 - Math.abs(gamma); // 0 when upright
    if (fromVertical <= UPRIGHT_DEG) return 'upright';
    if (fromVertical < TRIGGER_DEG) return 'between';
    return Math.abs(beta) > 90 ? 'down' : 'up';
  }
  // Portrait (upside-down portrait mirrors beta).
  const b = Math.abs(angle % 360) === 180 ? -beta : beta;
  const fromVertical = Math.abs(b - 90);
  if (fromVertical <= UPRIGHT_DEG) return 'upright';
  if (fromVertical < TRIGGER_DEG) return 'between';
  return b > 90 || b < -90 ? 'down' : 'up';
}

type PermissionFn = () => Promise<'granted' | 'denied' | string>;

export class Tilt {
  private handler: ((e: DeviceOrientationEvent) => void) | null = null;
  private armed = false;
  private lastFire = 0;
  /** True once any orientation event with data arrived (otherwise show the fallback buttons prominently). */
  hasData = false;

  static supported(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  static needsPermission(): boolean {
    const D = (typeof window !== 'undefined' ? (window as unknown as { DeviceOrientationEvent?: { requestPermission?: PermissionFn } }).DeviceOrientationEvent : undefined);
    return typeof D?.requestPermission === 'function';
  }

  /** iOS: ask for motion access. MUST be called from a user gesture (click). Resolves true if we may listen. */
  async requestPermission(): Promise<boolean> {
    if (!Tilt.supported()) return false;
    if (!Tilt.needsPermission()) return true;
    try {
      const D = (window as unknown as { DeviceOrientationEvent: { requestPermission: PermissionFn } }).DeviceOrientationEvent;
      return (await D.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }

  /** Start listening. `onTilt` fires once per nod. Call stop() when the turn ends. */
  start(onTilt: (r: TiltResult) => void, onPose?: (p: TiltPose) => void): void {
    this.stop();
    if (!Tilt.supported()) return;
    this.armed = false; // must be seen upright first
    this.handler = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      this.hasData = true;
      const angle = typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle : Number((window as unknown as { orientation?: number }).orientation ?? 0);
      const pose = classifyTilt(e.beta, e.gamma, angle);
      onPose?.(pose);
      const now = performance.now();
      if (pose === 'upright') {
        if (now - this.lastFire > DEBOUNCE_MS) this.armed = true;
        return;
      }
      if (!this.armed || (pose !== 'down' && pose !== 'up')) return;
      this.armed = false;
      this.lastFire = now;
      onTilt(pose === 'down' ? 'correct' : 'pass');
    };
    window.addEventListener('deviceorientation', this.handler);
  }

  stop(): void {
    if (this.handler) window.removeEventListener('deviceorientation', this.handler);
    this.handler = null;
  }
}

/** The two big fallback buttons (always show them; they double as the desktop controls). */
export function tiltFallback(onResult: (r: TiltResult) => void): HTMLElement {
  return h(
    'div',
    { class: 'pk-row pk-tilt-fallback' },
    h('button', { class: 'btn big pk-big bad', text: 'Pass ⤴', attrs: { type: 'button' }, on: { click: () => onResult('pass') } }),
    h('button', { class: 'btn big pk-big good', text: 'Got it ⤵', attrs: { type: 'button' }, on: { click: () => onResult('correct') } }),
  );
}
