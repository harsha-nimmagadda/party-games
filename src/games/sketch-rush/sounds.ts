/** Studio sounds from the shared synth. They only follow public things, or what this player did. */
import { sfx } from '../../shell/sfx';

export type SRSound = 'scratch' | 'tap' | 'rip' | 'clip' | 'splat' | 'mine' | 'near' | 'wrong' | 'tick' | 'bell' | 'end' | 'class';

export function play(name: SRSound, at = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (name) {
    case 'scratch': // charcoal on paper
      s.noise({ dur: 0.09, gain: 0.035 + Math.random() * 0.02, freq: 2300 + Math.random() * 900, to: 1700, q: 0.9 });
      return;
    case 'tap':
      s.noise({ dur: 0.03, gain: 0.08, freq: 1500, to: 900, q: 2 });
      return;
    case 'rip': // the old sheet comes off
      for (let i = 0; i < 7; i++) s.noise({ dur: 0.07, gain: 0.05 + i * 0.012, freq: 1700 + i * 380, to: 2300 + i * 420, q: 0.7, at: i * 0.045 });
      s.noise({ dur: 0.2, gain: 0.05, freq: 900, to: 400, q: 0.6, at: 0.34 });
      return;
    case 'clip':
      s.tone({ freq: 1500, to: 1100, dur: 0.04, type: 'triangle', gain: 0.08, attack: 0.002 });
      return;
    case 'splat':
      s.noise({ dur: 0.16, gain: 0.16, freq: 700, to: 220, q: 0.9, at });
      s.tone({ freq: 240, to: 90, dur: 0.14, type: 'sine', gain: 0.14, at });
      return;
    case 'mine':
      play('splat');
      [523.25, 659.25, 783.99].forEach((f, i) => s.tone({ freq: f, dur: 0.22, type: 'triangle', gain: 0.1, at: 0.08 + i * 0.08 }));
      return;
    case 'near': // two pencil taps
      s.tone({ freq: 980, to: 900, dur: 0.05, type: 'triangle', gain: 0.11, attack: 0.002 });
      s.tone({ freq: 1240, to: 1150, dur: 0.06, type: 'triangle', gain: 0.11, at: 0.11, attack: 0.002 });
      return;
    case 'wrong':
      s.tone({ freq: 300, to: 230, dur: 0.1, type: 'triangle', gain: 0.07 });
      return;
    case 'tick': // a wooden metronome
      s.tone({ freq: 820, to: 560, dur: 0.035, type: 'triangle', gain: 0.1, attack: 0.002 });
      return;
    case 'bell': // time is up
      s.tone({ freq: 1174, dur: 0.5, type: 'sine', gain: 0.1, attack: 0.003 });
      s.tone({ freq: 2960, dur: 0.22, type: 'sine', gain: 0.03, attack: 0.003 });
      return;
    case 'end':
      s.tone({ freq: 440, to: 392, dur: 0.28, type: 'triangle', gain: 0.09 });
      return;
    case 'class':
      [392, 493.88, 587.33, 783.99].forEach((f, i) => s.tone({ freq: f, dur: 0.35, type: 'triangle', gain: 0.09, at: i * 0.12 }));
  }
}
