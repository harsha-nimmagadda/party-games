/**
 * The museum: glass, wood, ink and one small brass bell, all made with Web Audio. Nothing here plays for a label before the
 * host has made it public, so no sound gives a secret away.
 */
import { sfx } from '../../shell/sfx';

export type Cue = 'round' | 'tap' | 'send' | 'refuse' | 'lift' | 'pop' | 'stamp' | 'bell' | 'tick' | 'doors' | 'close';

export function play(cue: Cue): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (cue) {
    case 'round': // a dusty music box
      [659, 784, 988, 784, 1175].forEach((freq, i) => s.tone({ freq, dur: 0.5, type: 'sine', gain: 0.11, at: i * 0.15, attack: 0.004 }));
      return;
    case 'tap': // a fingernail on glass
      s.tone({ freq: 2350, to: 2200, dur: 0.07, type: 'sine', gain: 0.1 });
      s.noise({ dur: 0.02, gain: 0.05, freq: 3800, q: 2 });
      return;
    case 'send': // paper slides into its brass holder
      s.noise({ dur: 0.16, gain: 0.1, freq: 2600, to: 5200, q: 0.9 });
      s.tone({ freq: 1480, dur: 0.12, type: 'triangle', gain: 0.08, at: 0.15 });
      return;
    case 'refuse': // a kind knock on wood
      for (const at of [0, 0.14]) s.tone({ freq: 210, to: 150, dur: 0.1, type: 'triangle', gain: 0.24, at });
      return;
    case 'lift': // the dome leaves its plinth
      s.noise({ dur: 0.05, gain: 0.07, freq: 3200, to: 4200, q: 3 });
      s.tone({ freq: 1100, to: 1720, dur: 0.55, type: 'sine', gain: 0.07, attack: 0.05 });
      s.tone({ freq: 2760, dur: 0.6, type: 'sine', gain: 0.03, at: 0.04, attack: 0.02 });
      return;
    case 'pop': // somebody was behind there all the time
      [0, 0.09, 0.18].forEach((at, i) => s.tone({ freq: 300 + i * 90, to: 620 + i * 120, dur: 0.09, type: 'sine', gain: 0.16, at }));
      return;
    case 'stamp': // wood, rubber, desk
      s.tone({ freq: 150, to: 58, dur: 0.18, type: 'sine', gain: 0.42 });
      s.noise({ dur: 0.07, gain: 0.26, freq: 620, to: 260, q: 0.8 });
      s.noise({ dur: 0.05, gain: 0.05, freq: 1800, to: 900, q: 1, at: 0.16 });
      return;
    case 'bell': // a small brass bell: uneven partials that die one after another
      for (const at of [0.12, 0.34]) {
        [[1, 1.5, 0.17], [2.01, 1.1, 0.09], [2.76, 0.8, 0.07], [5.4, 0.35, 0.04]].forEach(([k, dur, gain]) => s.tone({ freq: 1245 * k!, dur: dur!, type: 'sine', gain: gain!, at, attack: 0.002 }));
      }
      return;
    case 'tick': // the long-case clock in the hall
      s.noise({ dur: 0.025, gain: 0.16, freq: 1700, to: 1100, q: 3 });
      return;
    case 'doors': // the curator's steps
      [0, 0.32, 0.64].forEach((at) => s.tone({ freq: 130, to: 80, dur: 0.09, type: 'triangle', gain: 0.26, at }));
      return;
    case 'close': // the last visitor is out
      [523, 659, 784, 1047].forEach((freq, i) => s.tone({ freq, dur: 0.7, type: 'sine', gain: 0.12, at: i * 0.13, attack: 0.004 }));
      s.tone({ freq: 98, to: 62, dur: 0.5, type: 'sine', gain: 0.2, at: 0.6 });
  }
}
