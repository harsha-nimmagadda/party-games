/** Shared card-table sounds built from the synth. Mute state is saved. */
import { Synth } from '../audio/synth';
import { readStore, writeStore } from '../ui/storage';

export type SfxName =
  | 'pen'
  | 'scribble'
  | 'claim'
  | 'turn'
  | 'tick'
  | 'error'
  | 'hit'
  | 'miss'
  | 'win'
  | 'lose'
  | 'click'
  | 'start'
  | 'deal'
  | 'flip'
  | 'shuffle'
  | 'chip'
  | 'chips'
  | 'knock';

const MUTE_KEY = 'pg.muted';
const VOL_KEY = 'pg.volume';

function savedVolume(): number {
  const raw = readStore(VOL_KEY);
  const v = Number(raw);
  return raw !== null && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
}

export class Sfx {
  readonly synth = new Synth();
  private _muted = readStore(MUTE_KEY) === '1';
  private _volume = savedVolume();
  onMuteChange: ((m: boolean) => void) | null = null;

  constructor() {
    this.synth.setVolume(this._volume);
  }

  get volume(): number {
    return this._volume;
  }

  setVolume(v: number): void {
    this._volume = Math.max(0, Math.min(1, v));
    writeStore(VOL_KEY, String(this._volume));
    this.synth.setVolume(this._volume);
  }

  get muted(): boolean {
    return this._muted;
  }

  setMuted(m: boolean): void {
    this._muted = m;
    writeStore(MUTE_KEY, m ? '1' : '0');
    this.onMuteChange?.(m);
  }

  play(name: SfxName): void {
    if (this._muted || !this.synth.ready) return;
    const s = this.synth;
    switch (name) {
      case 'pen': // short pen scratch
        s.noise({ dur: 0.07, gain: 0.12, freq: 3200, to: 2200, q: 1.2 });
        return;
      case 'scribble':
        for (let i = 0; i < 4; i++) s.noise({ dur: 0.05, gain: 0.08, freq: 2600 + i * 300, to: 1800, q: 1, at: i * 0.06 });
        return;
      case 'deal': // short crisp card snap
        s.noise({ dur: 0.04, gain: 0.16, freq: 4500, to: 3200, q: 1.4 });
        return;
      case 'flip': // two quick snaps
        s.noise({ dur: 0.035, gain: 0.13, freq: 3800, to: 2800, q: 1.3 });
        s.noise({ dur: 0.04, gain: 0.15, freq: 4600, to: 3200, q: 1.4, at: 0.05 });
        return;
      case 'shuffle': // riffle: ~12 tiny noise ticks over 0.45 s
        for (let i = 0; i < 12; i++) {
          s.noise({ dur: 0.022, gain: 0.09 + (i % 3) * 0.015, freq: 3400 + (i % 4) * 350, to: 2400, q: 1.8, at: i * 0.038 });
        }
        return;
      case 'chip': // clay chip clack
        s.tone({ freq: 2250, to: 1950, dur: 0.045, type: 'triangle', gain: 0.14, attack: 0.002 });
        s.tone({ freq: 1800, to: 1550, dur: 0.05, type: 'triangle', gain: 0.11, at: 0.012, attack: 0.002 });
        s.noise({ dur: 0.025, gain: 0.08, freq: 3600, to: 2600, q: 2 });
        return;
      case 'chips': // several chip clacks over 0.25 s
        for (let i = 0; i < 5; i++) {
          const at = i * 0.05;
          const f = 2100 + (i % 3) * 180;
          s.tone({ freq: f, to: f - 250, dur: 0.04, type: 'triangle', gain: 0.11, at, attack: 0.002 });
          s.tone({ freq: f - 420, dur: 0.042, type: 'triangle', gain: 0.08, at: at + 0.01, attack: 0.002 });
          s.noise({ dur: 0.02, gain: 0.06, freq: 3500, q: 2, at });
        }
        return;
      case 'knock': // low woody tap
        s.tone({ freq: 210, to: 95, dur: 0.075, type: 'triangle', gain: 0.22, attack: 0.002 });
        s.noise({ dur: 0.035, gain: 0.1, freq: 700, to: 350, q: 1.5 });
        return;
      case 'claim':
        s.tone({ freq: 660, to: 880, dur: 0.12, type: 'triangle', gain: 0.18 });
        s.tone({ freq: 990, dur: 0.1, type: 'triangle', gain: 0.12, at: 0.09 });
        return;
      case 'turn':
        s.tone({ freq: 520, dur: 0.08, type: 'sine', gain: 0.12 });
        return;
      case 'tick':
        s.tone({ freq: 1200, dur: 0.03, type: 'square', gain: 0.05 });
        return;
      case 'error':
        s.tone({ freq: 200, to: 150, dur: 0.15, type: 'sawtooth', gain: 0.08 });
        return;
      case 'hit':
        s.noise({ dur: 0.3, gain: 0.3, freq: 600, to: 120, q: 0.8 });
        s.tone({ freq: 120, to: 50, dur: 0.3, type: 'sine', gain: 0.25 });
        return;
      case 'miss':
        s.noise({ dur: 0.25, gain: 0.12, freq: 1600, to: 600, q: 0.6 });
        return;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => s.tone({ freq: f, dur: 0.18, type: 'triangle', gain: 0.16, at: i * 0.11 }));
        return;
      case 'lose':
        [392, 330, 262].forEach((f, i) => s.tone({ freq: f, dur: 0.22, type: 'triangle', gain: 0.14, at: i * 0.14 }));
        return;
      case 'click':
        s.tone({ freq: 900, dur: 0.03, type: 'square', gain: 0.04 });
        return;
      case 'start':
        s.tone({ freq: 440, to: 660, dur: 0.18, type: 'triangle', gain: 0.15 });
        return;
    }
  }
}

export const sfx = new Sfx();
