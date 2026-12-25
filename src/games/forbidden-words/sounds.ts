/** Office noises, all synthesised: rubber stamp, buzzer, paper, typewriter bell. Only ever for public events. */
import { sfx } from '../../shell/sfx';

export type FWSound = 'cleared' | 'skip' | 'buzz' | 'go' | 'call' | 'over' | 'tick' | 'armed';

export function play(name: FWSound): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (name) {
    case 'cleared': // stamp: thump on wood, then the click of the handle
      s.tone({ freq: 150, to: 52, dur: 0.16, type: 'sine', gain: 0.5, attack: 0.002 });
      s.noise({ dur: 0.06, gain: 0.3, freq: 420, to: 180, q: 0.8 });
      s.noise({ dur: 0.03, gain: 0.1, freq: 2400, to: 1800, q: 2, at: 0.13 });
      return;
    case 'skip': // a sheet of paper pulled away
      s.noise({ dur: 0.16, gain: 0.14, freq: 1800, to: 5200, q: 0.7 });
      return;
    case 'buzz': // two harsh reeds, a short alarm
      s.tone({ freq: 148, dur: 0.42, type: 'sawtooth', gain: 0.2, attack: 0.004 });
      s.tone({ freq: 157, dur: 0.42, type: 'square', gain: 0.13, attack: 0.004 });
      s.noise({ dur: 0.05, gain: 0.2, freq: 900, to: 300, q: 1 });
      return;
    case 'armed': // the button pops back up
      s.tone({ freq: 640, to: 760, dur: 0.05, type: 'triangle', gain: 0.07, attack: 0.002 });
      return;
    case 'go': // keys, then the carriage bell
      for (let i = 0; i < 4; i++) s.noise({ dur: 0.025, gain: 0.16, freq: 2600 + (i % 2) * 700, to: 1600, q: 2.2, at: i * 0.07 });
      s.tone({ freq: 2093, dur: 0.6, type: 'sine', gain: 0.13, at: 0.3, attack: 0.002 });
      return;
    case 'call':
      s.tone({ freq: 1568, dur: 0.5, type: 'sine', gain: 0.1, attack: 0.002 });
      return;
    case 'over': // tape snaps, folder shuts
      s.noise({ dur: 0.05, gain: 0.26, freq: 3200, to: 900, q: 0.9 });
      s.tone({ freq: 110, to: 45, dur: 0.28, type: 'sine', gain: 0.4, at: 0.1, attack: 0.003 });
      return;
    case 'tick':
      s.noise({ dur: 0.025, gain: 0.16, freq: 2900, to: 1900, q: 2.5 });
  }
}
