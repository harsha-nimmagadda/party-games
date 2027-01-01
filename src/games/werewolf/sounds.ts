/** Bell, owl, wind, paper, door knock: made with the shared synth. */
import { sfx } from '../../shell/sfx';

export type Cue = 'paper' | 'knock' | 'nightfall' | 'toll' | 'morning' | 'lantern' | 'bell' | 'arrow' | 'howl' | 'tock' | 'sleep';

/** A bronze bell: partials that are not quite in tune, the high ones die first. */
function bell(freq: number, gain: number, dur: number, at = 0): void {
  const s = sfx.synth;
  for (const [m, g, d] of [[0.5, 0.5, 1], [1, 1, 0.8], [1.19, 0.5, 0.6], [1.5, 0.35, 0.5], [2, 0.45, 0.4], [2.74, 0.2, 0.25]] as const) s.tone({ freq: freq * m, dur: dur * d, type: 'sine', gain: gain * g, attack: 0.004, at });
  s.noise({ dur: 0.04, gain: gain * 0.5, freq: freq * 5, q: 1.5, at });
}

function owl(at: number, gain = 0.13): void {
  const s = sfx.synth;
  s.tone({ freq: 350, to: 395, dur: 0.2, type: 'sine', gain, attack: 0.06, at });
  s.tone({ freq: 400, to: 335, dur: 0.55, type: 'sine', gain, attack: 0.09, at: at + 0.34 });
  s.noise({ dur: 0.5, gain: gain * 0.18, freq: 420, q: 4, at: at + 0.34 });
}

function wind(at: number, dur: number, gain: number): void {
  const s = sfx.synth;
  s.noise({ dur, gain, freq: 260, to: 620, q: 2.2, at });
  s.noise({ dur: dur * 0.8, gain: gain * 0.8, freq: 640, to: 240, q: 2.2, at: at + dur * 0.5 });
}

const slide = (at = 0): void => {
  sfx.synth.noise({ dur: 0.34, gain: 0.1, freq: 2100, to: 4200, q: 0.7, at });
  sfx.synth.noise({ dur: 0.1, gain: 0.08, freq: 900, to: 500, q: 1, at: at + 0.3 });
};

/** The same for every seat: nothing here may depend on a role. */
export function play(cue: Cue): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (cue) {
    case 'paper':
      return s.noise({ dur: 0.1, gain: 0.08, freq: 2800, to: 4600, q: 0.8 });
    case 'knock':
      for (const at of [0, 0.15, 0.3]) {
        s.tone({ freq: 185, to: 92, dur: 0.09, type: 'triangle', gain: 0.3, attack: 0.002, at });
        s.noise({ dur: 0.03, gain: 0.12, freq: 620, to: 320, q: 1.4, at });
      }
      return;
    case 'sleep': // a shutter falls to
      s.tone({ freq: 150, to: 75, dur: 0.12, type: 'triangle', gain: 0.25, attack: 0.003 });
      return s.noise({ dur: 0.05, gain: 0.08, freq: 500, to: 260, q: 1.2, at: 0.02 });
    case 'nightfall':
      slide();
      wind(0.2, 1.6, 0.09);
      return owl(1.1);
    case 'toll':
      slide();
      bell(196, 0.24, 2.6, 0.5);
      return bell(196, 0.18, 2.8, 1.7);
    case 'morning': {
      slide();
      // Two small birds.
      for (const [at, f] of [[0.5, 2300], [0.66, 2700], [0.95, 2450], [1.25, 2900], [1.38, 2500]] as const) s.tone({ freq: f, to: f * 1.18, dur: 0.09, type: 'sine', gain: 0.07, attack: 0.012, at });
      return;
    }
    case 'lantern':
      s.tone({ freq: 1320, to: 1260, dur: 0.16, type: 'sine', gain: 0.1, attack: 0.002 });
      return s.tone({ freq: 2210, dur: 0.07, type: 'sine', gain: 0.04, attack: 0.002 });
    case 'bell': // the small bell of the town crier
      bell(523, 0.14, 0.9);
      return bell(523, 0.12, 1.1, 0.28);
    case 'arrow':
      s.tone({ freq: 170, to: 120, dur: 0.28, type: 'triangle', gain: 0.25, attack: 0.002 });
      s.noise({ dur: 0.22, gain: 0.14, freq: 1500, to: 3600, q: 1.6, at: 0.03 });
      return s.tone({ freq: 210, to: 80, dur: 0.1, type: 'triangle', gain: 0.3, attack: 0.002, at: 0.27 });
    case 'howl':
      wind(0, 1.8, 0.07);
      for (const [f, at, g] of [[330, 0.2, 0.15], [392, 0.9, 0.09]] as const) {
        s.tone({ freq: f * 0.7, to: f * 1.5, dur: 0.6, type: 'triangle', gain: g, attack: 0.2, at });
        s.tone({ freq: f * 1.5, to: f * 1.1, dur: 1.2, type: 'triangle', gain: g, attack: 0.25, at: at + 0.42 });
      }
      return;
    case 'tock':
      return s.tone({ freq: 620, to: 430, dur: 0.05, type: 'triangle', gain: 0.14, attack: 0.002 });
  }
}
