/** The station at night: whistle, flap board, station clock, ticket stamp, platform chime. Made with the shared synth. */
import { sfx } from '../../shell/sfx';

export type Cue = 'whistle' | 'flaps' | 'flap' | 'tock' | 'stamp' | 'chime' | 'lastcall' | 'paper' | 'halt' | 'depart';

/** One flap falling on the next. */
function flap(at: number, gain: number, pitch = 1): void {
  const s = sfx.synth;
  s.noise({ dur: 0.022, gain, freq: 2100 * pitch, to: 1300 * pitch, q: 2.2, at });
  s.tone({ freq: 340 * pitch, to: 210 * pitch, dur: 0.028, type: 'triangle', gain: gain * 0.7, attack: 0.002, at });
}

/** Steam whistle: three notes a little out of tune, sliding up into place, with breath around them. */
function whistle(at: number, dur: number, gain: number): void {
  const s = sfx.synth;
  for (const [f, g] of [[587, 1], [740, 0.8], [882, 0.6]] as const) {
    s.tone({ freq: f * 0.94, to: f, dur: 0.12, type: 'triangle', gain: gain * g, attack: 0.05, at });
    s.tone({ freq: f, to: f * 0.985, dur, type: 'triangle', gain: gain * g, attack: 0.04, at: at + 0.06 });
  }
  s.noise({ dur: dur + 0.1, gain: gain * 0.5, freq: 1500, to: 1100, q: 0.8, at });
}

/** The same sounds for every seat: nothing here may depend on a role. */
export function play(cue: Cue): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (cue) {
    case 'whistle':
      whistle(0, 0.22, 0.12);
      return whistle(0.34, 0.75, 0.14);
    case 'flaps':
      for (let i = 0; i < 26; i++) flap(i * 0.042 + (i % 3) * 0.008, 0.1 + (i % 4) * 0.02, 0.85 + ((i * 7) % 5) * 0.08);
      return;
    case 'flap':
      return flap(0, 0.2);
    case 'tock':
      s.tone({ freq: 1150, to: 700, dur: 0.03, type: 'triangle', gain: 0.16, attack: 0.001 });
      s.tone({ freq: 190, to: 130, dur: 0.05, type: 'sine', gain: 0.2, attack: 0.002 });
      return;
    case 'stamp':
      s.tone({ freq: 130, to: 48, dur: 0.18, type: 'sine', gain: 0.55, attack: 0.002 });
      s.noise({ dur: 0.07, gain: 0.3, freq: 480, to: 200, q: 0.8 });
      s.noise({ dur: 0.05, gain: 0.08, freq: 2400, q: 1.5, at: 0.13 });
      return;
    case 'chime': // platform announcement
      [659, 523, 587].forEach((f, i) => {
        s.tone({ freq: f, dur: 0.75, type: 'sine', gain: 0.17, attack: 0.006, at: i * 0.24 });
        s.tone({ freq: f * 2.76, dur: 0.3, type: 'sine', gain: 0.03, attack: 0.004, at: i * 0.24 });
      });
      return;
    case 'lastcall':
      [784, 659].forEach((f, i) => s.tone({ freq: f, dur: 0.55, type: 'sine', gain: 0.16, attack: 0.006, at: i * 0.2 }));
      return;
    case 'paper':
      s.noise({ dur: 0.09, gain: 0.08, freq: 3200, to: 5200, q: 0.8 });
      return;
    case 'halt': // the hand of the clock is caught
      s.tone({ freq: 240, to: 90, dur: 0.16, type: 'triangle', gain: 0.3, attack: 0.002 });
      return s.noise({ dur: 0.05, gain: 0.16, freq: 900, to: 500, q: 1.4 });
    case 'depart': // wheels over the rail joints, fading
      for (let i = 0; i < 4; i++) {
        for (const o of [0, 0.11]) s.noise({ dur: 0.07, gain: 0.2 - i * 0.04, freq: 320, to: 180, q: 1, at: 0.1 + i * 0.42 + o });
      }
      return whistle(0, 0.5, 0.08);
  }
}
