/** Soft night-garden sounds from the shared synth. They never differ by secret facts (twins, cancelled clues). */
import { sfx } from '../../shell/sfx';

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];

function bell(freq: number, at = 0, gain = 0.13): void {
  sfx.synth.tone({ freq, dur: 1.1, type: 'sine', gain, at, attack: 0.008 });
  sfx.synth.tone({ freq: freq * 2.76, dur: 0.4, type: 'sine', gain: gain * 0.22, at, attack: 0.004 });
}

export type OCSound = 'send' | 'check' | 'jar' | 'lights' | 'lantern' | 'dark' | 'tap' | 'ready' | 'garden';

export function play(name: OCSound, n = 1): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (name) {
    case 'send': // a firefly takes off
      s.tone({ freq: 420, to: 1150, dur: 0.32, type: 'sine', gain: 0.09, attack: 0.04 });
      bell(1318.51, 0.24, 0.06);
      return;
    case 'ready':
      bell(783.99, 0, 0.05);
      return;
    case 'check':
      bell(659.25, 0, 0.08);
      bell(880, 0.14, 0.07);
      return;
    case 'jar': // glass and lid
      s.tone({ freq: 2100, to: 1950, dur: 0.12, type: 'sine', gain: 0.08, attack: 0.002 });
      s.noise({ dur: 0.09, gain: 0.07, freq: 2600, to: 1500, q: 2 });
      return;
    case 'lights':
      for (let i = 0; i < Math.min(n, 15); i++) bell(SCALE[(i * 2 + (i % 3)) % SCALE.length]!, 0.18 + i * 0.13, 0.1);
      return;
    case 'lantern':
      s.noise({ dur: 0.18, gain: 0.05, freq: 900, to: 2400, q: 0.8 });
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, 0.1 + i * 0.09, 0.11));
      return;
    case 'dark':
      s.tone({ freq: 392, to: 370, dur: 0.5, type: 'sine', gain: 0.11, attack: 0.02 });
      s.tone({ freq: 311, to: 262, dur: 0.8, type: 'sine', gain: 0.11, at: 0.24, attack: 0.02 });
      return;
    case 'garden':
      for (let i = 0; i < Math.min(n, 17); i++) bell(SCALE[i % SCALE.length]! / (i % 2 ? 1 : 2), i * 0.1, 0.08);
      return;
    case 'tap':
      s.tone({ freq: 1250, to: 900, dur: 0.05, type: 'sine', gain: 0.07, attack: 0.002 });
  }
}
