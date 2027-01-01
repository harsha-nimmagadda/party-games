/** The paint shop: brush, drip, tin lid, tap of a card, paint running down. Made with the shared synth, no files. */
import { sfx } from '../../shell/sfx';

export type Cue = 'chart' | 'lid' | 'brush' | 'dab' | 'talk' | 'vote' | 'drips' | 'blank' | 'run' | 'away' | 'named' | 'tick' | 'refuse';

/** One drop landing in paint. */
function drip(at: number, pitch = 1, gain = 0.2): void {
  const s = sfx.synth;
  s.tone({ freq: 420 * pitch, to: 980 * pitch, dur: 0.07, type: 'sine', gain, attack: 0.004, at });
  s.tone({ freq: 260 * pitch, to: 150 * pitch, dur: 0.09, type: 'sine', gain: gain * 0.7, attack: 0.004, at: at + 0.05 });
}

/** Bristles over plaster: soft, then drier. */
function brush(at: number, dur: number, gain: number): void {
  const s = sfx.synth;
  s.noise({ dur, gain, freq: 900, to: 2600, q: 0.7, at });
  s.noise({ dur: dur * 0.7, gain: gain * 0.5, freq: 3600, to: 5200, q: 1.4, at: at + dur * 0.35 });
}

/** Thin metal: a few notes that do not belong together. */
function tin(at: number, gain: number): void {
  const s = sfx.synth;
  for (const [f, g] of [[523, 1], [1361, 0.6], [2210, 0.35]] as const) s.tone({ freq: f, to: f * 0.985, dur: 0.22, type: 'triangle', gain: gain * g, attack: 0.002, at });
  s.noise({ dur: 0.04, gain: gain * 1.2, freq: 2600, q: 1, at });
}

/** The same sound for every seat: nothing here may depend on a role before the result. `n`: how many votes drip. */
export function play(cue: Cue, n = 1): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (cue) {
    case 'chart': // cards laid out
      for (let i = 0; i < 8; i++) s.noise({ dur: 0.035, gain: 0.13, freq: 1500 + (i % 3) * 260, to: 900, q: 1.6, at: i * 0.06 });
      return;
    case 'lid':
      return tin(0, 0.09);
    case 'brush':
      return brush(0, 0.38, 0.2);
    case 'dab':
      return brush(0, 0.12, 0.16);
    case 'talk': // stirring stick on the rim
      tin(0, 0.08);
      return tin(0.18, 0.06);
    case 'vote':
      drip(0, 0.8);
      return drip(0.16, 1.1);
    case 'drips':
      for (let i = 0; i < Math.min(n, 10); i++) drip(0.25 + i * 0.13, 0.85 + ((i * 5) % 4) * 0.12);
      return;
    case 'blank':
      return s.tone({ freq: 220, to: 165, dur: 0.35, type: 'triangle', gain: 0.16, attack: 0.02 });
    case 'run': // the odd colour runs down the wall
      s.tone({ freq: 620, to: 95, dur: 1.0, type: 'sine', gain: 0.2, attack: 0.03 });
      s.noise({ dur: 1.0, gain: 0.12, freq: 1300, to: 260, q: 0.8 });
      for (let i = 0; i < 5; i++) drip(0.55 + i * 0.14, 0.7 + i * 0.05, 0.14);
      return [392, 494, 587].forEach((f, i) => s.tone({ freq: f, dur: 0.5, type: 'triangle', gain: 0.12, attack: 0.01, at: 1.0 + i * 0.1 }));
    case 'away':
      brush(0, 0.3, 0.16);
      brush(0.26, 0.3, 0.16);
      return [466, 415, 349].forEach((f, i) => s.tone({ freq: f, dur: 0.4, type: 'triangle', gain: 0.12, attack: 0.01, at: 0.5 + i * 0.16 }));
    case 'named':
      tin(0, 0.1);
      return [523, 659, 622].forEach((f, i) => s.tone({ freq: f, dur: 0.35, type: 'triangle', gain: 0.12, attack: 0.01, at: 0.2 + i * 0.14 }));
    case 'tick':
      return s.tone({ freq: 980, to: 620, dur: 0.035, type: 'triangle', gain: 0.14, attack: 0.001 });
    case 'refuse':
      s.noise({ dur: 0.12, gain: 0.16, freq: 420, to: 260, q: 1 });
      return s.tone({ freq: 196, to: 174, dur: 0.16, type: 'triangle', gain: 0.16, attack: 0.004 });
  }
}
