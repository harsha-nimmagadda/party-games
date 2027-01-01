/** Classroom sounds from the shared synth. They only follow public things, or what this player did. */
import { sfx } from '../../shell/sfx';

export type DTSound = 'crayon' | 'tap' | 'fold' | 'twang' | 'arrive' | 'unfold' | 'slap' | 'peel' | 'tick' | 'close' | 'made' | 'end';

export function play(name: DTSound, at = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const rustle = (n: number, gain: number, from: number, step: number, gap: number, t = at) => {
    for (let i = 0; i < n; i++) s.noise({ dur: 0.05 + Math.random() * 0.03, gain: gain * (0.6 + Math.random() * 0.6), freq: from + i * step + Math.random() * 500, to: from + i * step * 0.6, q: 0.8, at: t + i * gap });
  };
  switch (name) {
    case 'crayon': // wax on paper
      s.noise({ dur: 0.1, gain: 0.03 + Math.random() * 0.02, freq: 1300 + Math.random() * 600, to: 1000, q: 1.1 });
      return;
    case 'tap':
      s.noise({ dur: 0.03, gain: 0.09, freq: 1900, to: 1100, q: 1.6, at });
      return;
    case 'fold': // two creases, then the page runs down the string
      rustle(3, 0.1, 2400, 300, 0.035);
      rustle(3, 0.12, 2900, 300, 0.035, at + 0.2);
      s.noise({ dur: 0.45, gain: 0.07, freq: 900, to: 2600, q: 2.2, at: at + 0.42 });
      play('twang', at + 0.5);
      return;
    case 'twang': // a plucked string between two cans
      s.tone({ freq: 196, to: 185, dur: 0.5, type: 'triangle', gain: 0.1, attack: 0.003, at });
      s.tone({ freq: 392, to: 370, dur: 0.28, type: 'sine', gain: 0.05, attack: 0.003, at });
      return;
    case 'arrive': // it lands in my can
      s.tone({ freq: 880, to: 620, dur: 0.09, type: 'triangle', gain: 0.11, attack: 0.002, at });
      s.tone({ freq: 1310, to: 1180, dur: 0.16, type: 'sine', gain: 0.06, attack: 0.002, at: at + 0.02 });
      rustle(3, 0.08, 2300, 250, 0.05, at + 0.12);
      return;
    case 'unfold':
      rustle(4, 0.12, 2000, 380, 0.045);
      rustle(3, 0.1, 2600, 260, 0.05, at + 0.24);
      return;
    case 'slap': // a sticker
      s.noise({ dur: 0.05, gain: 0.2, freq: 1100, to: 500, q: 1, at });
      [783.99, 1174.66].forEach((f, i) => s.tone({ freq: f, dur: 0.2, type: 'triangle', gain: 0.08, at: at + 0.04 + i * 0.07 }));
      return;
    case 'peel':
      s.noise({ dur: 0.14, gain: 0.08, freq: 1400, to: 3400, q: 1.4, at });
      return;
    case 'tick': // knuckle on a tin can
      s.tone({ freq: 1020, to: 760, dur: 0.05, type: 'triangle', gain: 0.09, attack: 0.002, at });
      return;
    case 'close': // the cover falls shut
      s.noise({ dur: 0.12, gain: 0.18, freq: 420, to: 160, q: 0.9, at });
      s.tone({ freq: 150, to: 80, dur: 0.14, type: 'sine', gain: 0.14, at });
      return;
    case 'made': // the phrase came through
      [392, 523.25, 659.25, 783.99].forEach((f, i) => s.tone({ freq: f, dur: 0.24, type: 'triangle', gain: 0.1, at: at + 0.1 + i * 0.09 }));
      return;
    case 'end': // school bell
      for (let i = 0; i < 7; i++) s.tone({ freq: i % 2 ? 1180 : 1320, dur: 0.09, type: 'triangle', gain: 0.06, at: at + i * 0.07, attack: 0.002 });
  }
}
