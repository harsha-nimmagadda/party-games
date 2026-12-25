/** The picture-house: clapper, projector, a tinny piano. Made with the shared synth; nothing here depends on a secret. */
import { sfx } from '../../shell/sfx';

export type Cue = 'clap' | 'roll' | 'rattle' | 'burn' | 'cut' | 'skip' | 'curtain' | 'ticket' | 'scene';

/** Upright piano, slightly out of tune. */
function piano(freq: number, at: number, dur = 0.34, gain = 0.1): void {
  sfx.synth.tone({ freq, dur, type: 'triangle', gain, at, attack: 0.004 });
  sfx.synth.tone({ freq: freq * 2.006, dur: dur * 0.6, type: 'triangle', gain: gain * 0.35, at, attack: 0.003 });
  sfx.synth.tone({ freq: freq * 1.006, dur: dur * 0.8, type: 'sine', gain: gain * 0.4, at, attack: 0.004 });
}

export function play(cue: Cue): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (cue) {
    case 'clap': // two boards of wood
      s.noise({ dur: 0.05, gain: 0.5, freq: 2300, to: 1100, q: 0.7, at: 0.12 });
      s.tone({ freq: 520, to: 210, dur: 0.07, type: 'triangle', gain: 0.32, attack: 0.001, at: 0.12 });
      s.noise({ dur: 0.16, gain: 0.07, freq: 900, to: 500, q: 0.6, at: 0.15 });
      return;
    case 'roll': // the projector starts up
      for (let i = 0; i < 14; i++) s.noise({ dur: 0.03, gain: 0.05 + i * 0.002, freq: 1700 + (i % 2) * 500, to: 1200, q: 2, at: i * (0.11 - i * 0.004) });
      s.tone({ freq: 70, to: 118, dur: 0.9, type: 'sine', gain: 0.1, attack: 0.1 });
      return;
    case 'rattle': // the last seconds of film
      s.noise({ dur: 0.03, gain: 0.13, freq: 1900, to: 1300, q: 1.6 });
      s.noise({ dur: 0.03, gain: 0.08, freq: 2500, to: 1500, q: 1.6, at: 0.09 });
      return;
    case 'burn': // the film sticks, slows and burns through
      s.tone({ freq: 330, to: 62, dur: 0.75, type: 'triangle', gain: 0.16, attack: 0.01 });
      s.noise({ dur: 0.9, gain: 0.16, freq: 5200, to: 900, q: 0.5, at: 0.12 });
      for (let i = 0; i < 6; i++) s.noise({ dur: 0.02, gain: 0.1, freq: 3400, to: 2000, q: 2, at: 0.25 + i * 0.1 + (i % 3) * 0.03 });
      return;
    case 'cut':
      s.noise({ dur: 0.07, gain: 0.2, freq: 3000, to: 1400, q: 1 });
      piano(196, 0.08, 0.5, 0.09);
      piano(185, 0.1, 0.5, 0.07);
      return;
    case 'skip': // scissors
      s.noise({ dur: 0.05, gain: 0.12, freq: 5200, to: 3600, q: 2 });
      s.noise({ dur: 0.05, gain: 0.14, freq: 4400, to: 2800, q: 2, at: 0.08 });
      return;
    case 'curtain':
      s.noise({ dur: 0.2, gain: 0.05, freq: 700, to: 1500, q: 0.7 });
      return;
    case 'ticket': // torn off
      for (let i = 0; i < 4; i++) s.noise({ dur: 0.025, gain: 0.12, freq: 2600 + i * 500, to: 2000, q: 1.4, at: i * 0.03 });
      piano(784, 0.12, 0.3, 0.08);
      return;
    case 'scene': // a new scene: a little vamp
      [262, 330, 392, 330].forEach((f, i) => piano(f, i * 0.11, 0.26, 0.075));
  }
}
