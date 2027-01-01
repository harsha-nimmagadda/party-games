/** The gym: whistle, rubber floor, coach's wood block, final buzzer. Made with the shared synth. */
import { sfx } from '../../shell/sfx';

export type Cue = 'got' | 'pass' | 'three' | 'two' | 'one' | 'go' | 'low' | 'end' | 'swap' | 'ready';

/** A pea whistle: two close high notes with a quick flutter. */
function whistle(at: number, dur: number, gain: number): void {
  const s = sfx.synth;
  const step = 0.034;
  for (let t = 0; t < dur; t += step) {
    const f = (Math.round(t / step) % 2 ? 2280 : 2420) + t * 120;
    s.tone({ freq: f, dur: step * 1.5, type: 'sine', gain, at: at + t, attack: 0.006 });
    s.tone({ freq: f * 1.06, dur: step * 1.5, type: 'sine', gain: gain * 0.5, at: at + t, attack: 0.006 });
  }
  s.noise({ dur, gain: gain * 0.35, freq: 2600, to: 3000, q: 3, at });
}

const whoosh = (gain: number): void => sfx.synth.noise({ dur: 0.26, gain, freq: 500, to: 2600, q: 0.7 });

/** `soft`: for the phones around the table, so that a room full of them does not whistle all at once. */
export function play(cue: Cue, soft = false): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const block = (freq: number) => {
    s.tone({ freq, to: freq * 0.8, dur: 0.12, type: 'triangle', gain: 0.3, attack: 0.002 });
    s.noise({ dur: 0.04, gain: 0.14, freq: freq * 2.4, q: 2 });
  };
  switch (cue) {
    case 'got':
      whoosh(soft ? 0.07 : 0.2);
      if (!soft) {
        whistle(0.05, 0.1, 0.13);
        whistle(0.19, 0.2, 0.15);
      }
      return;
    case 'pass': // a medicine ball lands on the mat
      whoosh(soft ? 0.05 : 0.14);
      if (!soft) {
        s.tone({ freq: 150, to: 46, dur: 0.3, type: 'sine', gain: 0.5, at: 0.08, attack: 0.003 });
        s.noise({ dur: 0.09, gain: 0.22, freq: 320, to: 140, q: 0.8, at: 0.08 });
      }
      return;
    case 'three':
      return block(520);
    case 'two':
      return block(620);
    case 'one':
      return block(740);
    case 'go':
      return whistle(0, 0.42, soft ? 0.05 : 0.15);
    case 'low':
      s.tone({ freq: 880, to: 700, dur: 0.07, type: 'triangle', gain: soft ? 0.06 : 0.16, attack: 0.002 });
      return;
    case 'end': // the scoreboard horn
      for (const f of [196, 247, 294]) s.tone({ freq: f, dur: 0.7, type: 'sawtooth', gain: soft ? 0.025 : 0.07, attack: 0.02 });
      return;
    case 'swap': // sneaker squeak
      s.tone({ freq: 900, to: 1500, dur: 0.07, type: 'triangle', gain: 0.1 });
      return;
    case 'ready':
      whistle(0, 0.09, 0.08);
  }
}
