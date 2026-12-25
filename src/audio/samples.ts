/**
 * Recorded sound effects for games (CC0 samples shipped in a game's assets folder).
 *
 *   import hit from './assets/sfx/hit.mp3';
 *   const sounds = new SampleBank({ hit, splash });   // URLs from Vite imports
 *   sounds.play('hit', { volume: 0.8, rate: 0.95 + Math.random() * 0.1 });
 *
 * Decoding starts lazily after the first user gesture; play() before that (or while muted) is a silent no-op.
 * Respects the shared mute and volume settings (src/shell/sfx.ts). Prefer .mp3 (plays everywhere, iOS included).
 */
import { sfx } from '../shell/sfx';

export interface PlayOpts {
  /** 0..1+ gain for this one sound (default 1). */
  volume?: number;
  /** Playback rate; vary slightly (0.9..1.1) so repeated sounds don't feel robotic. */
  rate?: number;
  /** Seconds from now. */
  at?: number;
  /** Stereo pan -1..1. */
  pan?: number;
}

export class SampleBank<K extends string> {
  private buffers = new Map<K, AudioBuffer>();
  private loading: Promise<void> | null = null;

  constructor(private urls: Record<K, string>) {}

  /** Fetch + decode everything (called automatically by play()). */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    const ctx = sfx.synth.context;
    if (!ctx) return Promise.resolve();
    this.loading = Promise.all(
      (Object.keys(this.urls) as K[]).map(async (k) => {
        try {
          const res = await fetch(this.urls[k]);
          const buf = await ctx.decodeAudioData(await res.arrayBuffer());
          this.buffers.set(k, buf);
        } catch {
          /* a missing sound must never break the game */
        }
      }),
    ).then(() => undefined);
    return this.loading;
  }

  play(name: K, o: PlayOpts = {}): void {
    if (sfx.muted || !sfx.synth.ready) return;
    const ctx = sfx.synth.context;
    const out = sfx.synth.output;
    if (!ctx || !out) return;
    const buf = this.buffers.get(name);
    if (!buf) {
      void this.load();
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const g = ctx.createGain();
    g.gain.value = o.volume ?? 1;
    let node: AudioNode = src.connect(g);
    if (o.pan !== undefined && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      node = node.connect(p);
    }
    node.connect(out);
    src.start(ctx.currentTime + (o.at ?? 0));
  }
}
