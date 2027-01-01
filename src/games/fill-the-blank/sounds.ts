/** The newsroom: scissors, glue, paper, a printing press and a counter bell. All made in code with Web Audio. */
import { sfx } from '../../shell/sfx';

export type Cue = 'snip' | 'paste' | 'lift' | 'turn' | 'send' | 'press' | 'bell' | 'tick' | 'round' | 'vote';

export function play(cue: Cue): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (cue) {
    case 'snip': // two blades closing, twice
      for (const at of [0, 0.11]) {
        s.noise({ dur: 0.05, gain: 0.12, freq: 5200, to: 7600, q: 4, at });
        s.tone({ freq: 3100, to: 2500, dur: 0.035, type: 'triangle', gain: 0.05, at: at + 0.045, attack: 0.002 });
      }
      return;
    case 'paste': // a damp thumb on paper
      s.tone({ freq: 150, to: 70, dur: 0.1, type: 'sine', gain: 0.28, attack: 0.003 });
      s.noise({ dur: 0.07, gain: 0.1, freq: 900, to: 400, q: 0.8 });
      return;
    case 'lift': // peeled off again
      s.noise({ dur: 0.13, gain: 0.09, freq: 1400, to: 4200, q: 1.4 });
      return;
    case 'turn': // a big loose page
      s.noise({ dur: 0.2, gain: 0.13, freq: 1100, to: 3600, q: 0.7 });
      s.noise({ dur: 0.12, gain: 0.1, freq: 2600, to: 900, q: 0.8, at: 0.17 });
      return;
    case 'send': // down the tube to the printers
      s.noise({ dur: 0.3, gain: 0.12, freq: 500, to: 2600, q: 1.5 });
      s.tone({ freq: 200, to: 110, dur: 0.1, type: 'triangle', gain: 0.18, at: 0.27 });
      return;
    case 'press': // rollers: thump, hiss, five times and speeding up
      [0, 0.26, 0.49, 0.69, 0.86, 1.01, 1.15].forEach((at, i) => {
        s.tone({ freq: 92 + i * 4, to: 48, dur: 0.12, type: 'triangle', gain: 0.24, at, attack: 0.003 });
        s.noise({ dur: 0.06, gain: 0.1, freq: 1900, to: 900, q: 1.1, at: at + 0.08 });
      });
      return;
    case 'bell': // the bell on the front desk
      for (const [freq, gain] of [[2093, 0.13], [4200, 0.05], [5650, 0.025]] as const) s.tone({ freq, dur: 1.1, type: 'sine', gain, attack: 0.002 });
      return;
    case 'vote':
      s.tone({ freq: 330, to: 220, dur: 0.07, type: 'triangle', gain: 0.18, attack: 0.002 });
      s.noise({ dur: 0.05, gain: 0.08, freq: 1500, to: 800, q: 1 });
      return;
    case 'tick': // a typewriter key
      s.noise({ dur: 0.02, gain: 0.14, freq: 2800, to: 1800, q: 2 });
      s.tone({ freq: 1250, dur: 0.02, type: 'triangle', gain: 0.06, attack: 0.001 });
      return;
    case 'round': // the line is typed, the carriage returns
      for (let i = 0; i < 6; i++) s.noise({ dur: 0.022, gain: 0.1 + (i % 2) * 0.03, freq: 2500 + (i % 3) * 400, to: 1700, q: 2, at: i * 0.075 });
      s.tone({ freq: 2637, dur: 0.45, type: 'sine', gain: 0.07, at: 0.5, attack: 0.002 });
  }
}
