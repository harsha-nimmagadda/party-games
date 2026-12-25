/** Low Tide sounds, made in code with the shared synth (they follow mute and volume). One-shot nodes stop themselves. */
import { sfx } from '../../shell/sfx';

type Name = 'scoop' | 'gem' | 'shell' | 'sand' | 'theirs' | 'whirl' | 'flag' | 'clue' | 'round';

export function play(name: Name): void {
  const s = sfx.synth;
  if (sfx.muted || !s.ready) return;
  switch (name) {
    case 'scoop': // two strokes of a shovel in wet sand
      s.noise({ dur: 0.2, gain: 0.26, freq: 900, to: 2600, q: 0.7 });
      s.noise({ dur: 0.24, gain: 0.24, freq: 700, to: 2100, q: 0.7, at: 0.3 });
      s.noise({ dur: 0.18, gain: 0.08, freq: 5200, to: 3000, q: 0.5, at: 0.46 });
      return;
    case 'gem': // bright glassy chime
      [784, 1175, 1568].forEach((f, i) => s.tone({ freq: f, dur: 0.5 - i * 0.06, type: 'sine', gain: 0.17 - i * 0.03, at: i * 0.07 }));
      s.tone({ freq: 3136, dur: 0.25, type: 'sine', gain: 0.04, at: 0.14 });
      return;
    case 'shell': // hollow, breathy
      [523, 698, 1047].forEach((f, i) => s.tone({ freq: f, dur: 0.45, type: 'triangle', gain: 0.15, at: i * 0.08 }));
      s.noise({ dur: 0.5, gain: 0.05, freq: 900, to: 1500, q: 2 });
      return;
    case 'sand': // dull thud, a trickle
      s.tone({ freq: 150, to: 70, dur: 0.22, type: 'sine', gain: 0.26 });
      s.noise({ dur: 0.35, gain: 0.09, freq: 2600, to: 900, q: 0.6, at: 0.05 });
      return;
    case 'theirs':
      s.tone({ freq: 392, to: 370, dur: 0.18, type: 'triangle', gain: 0.15 });
      s.tone({ freq: 294, to: 262, dur: 0.34, type: 'triangle', gain: 0.15, at: 0.16 });
      return;
    case 'whirl': // water rushing round and down
      for (let i = 0; i < 7; i++) s.noise({ dur: 0.42, gain: 0.2 + i * 0.012, freq: 1500 - i * 170, to: 500 - i * 50, q: 1.6, at: i * 0.24 });
      s.tone({ freq: 220, to: 42, dur: 1.9, type: 'sine', gain: 0.24, attack: 0.1 });
      return;
    case 'flag':
      s.noise({ dur: 0.05, gain: 0.16, freq: 1500, to: 700, q: 1 });
      s.tone({ freq: 320, to: 220, dur: 0.06, type: 'triangle', gain: 0.12 });
      return;
    case 'clue': // paper, then a small ship's bell
      s.noise({ dur: 0.14, gain: 0.09, freq: 4200, to: 2600, q: 0.8 });
      s.tone({ freq: 1319, dur: 0.6, type: 'sine', gain: 0.12, at: 0.1 });
      s.tone({ freq: 2637, dur: 0.3, type: 'sine', gain: 0.03, at: 0.1 });
      return;
    case 'round': // a short jig
      [392, 494, 587, 494, 587, 784].forEach((f, i) => s.tone({ freq: f, dur: i === 5 ? 0.5 : 0.14, type: 'triangle', gain: 0.16, at: i * 0.12 }));
      return;
  }
}
