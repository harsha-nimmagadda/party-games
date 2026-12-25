/**
 * Radio sounds, made with Web Audio only: static with crackles while the needle moves (it follows the needle's own
 * position and speed, never the target), the shutter, needle ticks, and a chord that comes out of the static when the
 * guess was close. Everything runs through one bus that destroy() cuts off.
 */
import { sfx } from '../../shell/sfx';

export class RadioSound {
  private bus: GainNode | null = null;
  private hiss: AudioBuffer | null = null;
  private bed: { src: AudioBufferSourceNode; band: BiquadFilterNode; gain: GainNode } | null = null;
  private quiet: ReturnType<typeof setTimeout> | null = null;
  private off: ReturnType<typeof setTimeout> | null = null;
  private lastV = 50;
  private lastAt = 0;

  /** Context + bus, or null while muted / before the first tap. */
  private open(): { ctx: AudioContext; bus: GainNode } | null {
    const ctx = sfx.synth.context;
    const out = sfx.synth.output;
    if (sfx.muted || !sfx.synth.ready || !ctx || !out) return null;
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.connect(out);
    }
    return { ctx, bus: this.bus };
  }

  /** Two seconds of soft noise with irregular pops. */
  private noise(ctx: AudioContext): AudioBuffer {
    if (this.hiss) return this.hiss;
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    let pop = 0;
    for (let i = 0; i < d.length; i++) {
      if (Math.random() < 0.00035) pop = 1;
      pop *= 0.985;
      d[i] = (Math.random() * 2 - 1) * (0.35 + pop);
    }
    return (this.hiss = b);
  }

  /** The needle moved to `v` (0..100). */
  tune(v: number): void {
    const o = this.open();
    if (!o) return;
    const { ctx, bus } = o;
    if (!this.bed) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise(ctx);
      src.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 0.9;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(band).connect(gain).connect(bus);
      src.start(0, Math.random());
      this.bed = { src, band, gain };
    }
    const now = performance.now();
    const speed = Math.min(1, Math.abs(v - this.lastV) / Math.max(16, now - this.lastAt) / 0.12);
    if (Math.floor(v / 5) !== Math.floor(this.lastV / 5)) this.tone(1500, 0.02, 0.035, 0, 'triangle');
    this.lastV = v;
    this.lastAt = now;
    const t = ctx.currentTime;
    this.bed.band.frequency.setTargetAtTime(700 + v * 26, t, 0.04);
    this.bed.gain.gain.setTargetAtTime(0.07 + speed * 0.16, t, 0.03);
    if (this.quiet) clearTimeout(this.quiet);
    if (this.off) clearTimeout(this.off);
    this.quiet = setTimeout(() => this.bed?.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.09), 150);
    this.off = setTimeout(() => this.stopBed(), 1200);
  }

  private stopBed(): void {
    try {
      this.bed?.src.stop();
    } catch {
      /* already stopped */
    }
    this.bed?.gain.disconnect();
    this.bed = null;
  }

  private tone(freq: number, dur: number, peak: number, at: number, type: OscillatorType = 'sine', attack = 0.004): void {
    const o = this.open();
    if (!o) return;
    const t = o.ctx.currentTime + at;
    const osc = o.ctx.createOscillator();
    const g = o.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(o.bus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private burst(dur: number, from: number, to: number, peak: number, at: number, q = 0.8): void {
    const o = this.open();
    if (!o) return;
    const t = o.ctx.currentTime + at;
    const src = o.ctx.createBufferSource();
    src.buffer = this.noise(o.ctx);
    const f = o.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = o.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(o.bus);
    src.start(t, 0, dur + 0.05);
  }

  /** The needle is locked: a firm switch. */
  lock(): void {
    this.burst(0.05, 2400, 900, 0.3, 0);
    this.tone(180, 0.1, 0.22, 0.01, 'triangle');
    this.tone(120, 0.12, 0.16, 0.06, 'triangle');
  }

  /**
   * Reveal: `pins` needles drop from 0 to `openAt` seconds, then the shutter slides and the static clears.
   * `level` 0..4 = points: more points, fuller chord.
   */
  reveal(level: number, pins: number, openAt: number): void {
    const n = Math.min(pins, 14);
    for (let i = 0; i < n; i++) this.tone(900 + (i % 4) * 110, 0.05, 0.07, 0.25 + (i / Math.max(1, n)) * Math.max(0, openAt - 0.45), 'triangle');
    this.burst(openAt + 0.9, 900, level > 0 ? 3800 : 1200, 0.1, 0, 0.6);
    this.burst(0.5, 260, 900, 0.34, openAt, 1.2);
    const at = openAt + 0.55;
    if (level === 0) {
      this.burst(0.7, 1600, 300, 0.12, at, 0.6);
      this.tone(146.8, 0.7, 0.12, at, 'triangle', 0.03);
      this.tone(155.6, 0.7, 0.08, at, 'triangle', 0.03);
      return;
    }
    const chord = [[220, 329.6], [220, 277.2, 329.6], [220, 277.2, 329.6, 440, 554.4, 659.3]][level >= 4 ? 2 : level >= 3 ? 1 : 0]!;
    chord.forEach((f, i) => {
      this.tone(f, 1.5 + level * 0.1, 0.11, at + i * 0.05, 'triangle', 0.05);
      this.tone(f * 2, 0.9, 0.025, at + i * 0.05, 'sine', 0.05);
    });
  }

  destroy(): void {
    if (this.quiet) clearTimeout(this.quiet);
    if (this.off) clearTimeout(this.off);
    this.stopBed();
    this.bus?.disconnect();
    this.bus = null;
  }
}
