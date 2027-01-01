/**
 * The room: laughter that grows with the share of the votes, a rimshot, a neon tube. All made with Web Audio.
 * A laugh is a handful of soft voices saying "ha ha ha": a sawtooth through two vowel filters, each a little falling in
 * pitch. Nothing here plays before the votes are public, so no sound gives a secret away.
 */
import { sfx } from '../../shell/sfx';

const live = new Set<GainNode>();

/** share 0..1: from one quiet chuckle to the whole room. */
export function laugh(share: number, pan = 0): void {
  if (sfx.muted || !sfx.synth.ready || share <= 0) return;
  const ctx = sfx.synth.context;
  const out = sfx.synth.output;
  if (!ctx || !out) return;
  const people = 1 + Math.round(share * 7);
  const room = ctx.createGain();
  room.gain.value = (0.1 + 0.16 * share) / Math.sqrt(people);
  let end: AudioNode = room;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    end = room.connect(p);
  }
  end.connect(out);
  live.add(room);
  let last: OscillatorNode | null = null;
  let lastEnd = 0;
  for (let v = 0; v < people; v++) {
    const t0 = ctx.currentTime + 0.02 + Math.random() * 0.22 + v * 0.03;
    const high = v % 2 === 0;
    const pitch = high ? 235 + Math.random() * 90 : 125 + Math.random() * 45;
    const has = 3 + Math.round(share * 4 + Math.random());
    const pace = 0.15 + Math.random() * 0.05;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t0);
    for (let i = 0; i < has; i++) {
      const t = t0 + i * pace;
      const loud = 1 - (i / has) * 0.65;
      osc.frequency.setValueAtTime(pitch * (1.22 - 0.05 * i), t);
      osc.frequency.linearRampToValueAtTime(pitch * (1.02 - 0.05 * i), t + pace * 0.8);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(loud, t + 0.025);
      env.gain.exponentialRampToValueAtTime(0.001, t + pace * 0.85);
    }
    for (const [freq, q, g] of [[high ? 880 : 720, 5, 1], [high ? 1480 : 1180, 7, 0.55], [2600, 5, 0.1]] as const) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq * (0.94 + Math.random() * 0.12);
      f.Q.value = q;
      const a = ctx.createGain();
      a.gain.value = g * 2.2;
      osc.connect(f).connect(a).connect(env);
    }
    env.connect(room);
    const stop = t0 + has * pace + 0.05;
    osc.start(t0);
    osc.stop(stop);
    if (stop > lastEnd) {
      lastEnd = stop;
      last = osc;
    }
  }
  if (last)
    last.onended = () => {
      room.disconnect();
      if (end !== room) end.disconnect();
      live.delete(room);
    };
}

export type Cue = 'lights' | 'lit' | 'tap' | 'send' | 'rimshot' | 'neon' | 'tick' | 'round';

export function play(cue: Cue): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (cue) {
    case 'lights': // the big switch at the side of the stage
      s.noise({ dur: 0.05, gain: 0.22, freq: 900, to: 400, q: 1 });
      s.tone({ freq: 120, to: 62, dur: 0.3, type: 'sine', gain: 0.18 });
      return;
    case 'lit': // a spotlight comes on
      s.noise({ dur: 0.03, gain: 0.16, freq: 2100, to: 1300, q: 2 });
      s.tone({ freq: 300, to: 330, dur: 0.22, type: 'sine', gain: 0.05, attack: 0.03, at: 0.03 });
      return;
    case 'tap': // a tap on the microphone
      s.tone({ freq: 170, to: 80, dur: 0.1, type: 'sine', gain: 0.3 });
      s.noise({ dur: 0.04, gain: 0.08, freq: 700, to: 400, q: 1 });
      return;
    case 'send': // the card goes into the hat
      s.noise({ dur: 0.1, gain: 0.1, freq: 2400, to: 900, q: 0.8 });
      s.tone({ freq: 392, dur: 0.14, type: 'triangle', gain: 0.1, at: 0.06 });
      s.tone({ freq: 587, dur: 0.2, type: 'triangle', gain: 0.1, at: 0.14 });
      return;
    case 'rimshot': // ba-dum, tss
      for (const at of [0, 0.13]) {
        s.noise({ dur: 0.09, gain: 0.26, freq: 1500, to: 800, q: 0.8, at });
        s.tone({ freq: at ? 150 : 200, to: 90, dur: 0.12, type: 'triangle', gain: 0.26, at });
      }
      s.noise({ dur: 0.55, gain: 0.11, freq: 7600, to: 6200, q: 0.5, at: 0.34 });
      return;
    case 'neon': // the tube catches
      for (const at of [0, 0.34]) s.noise({ dur: 0.05, gain: 0.07, freq: 4200, to: 3600, q: 3, at });
      s.tone({ freq: 118, to: 120, dur: 1.1, type: 'triangle', gain: 0.07, attack: 0.25, at: 0.5 });
      [523, 659, 784, 1047].forEach((freq, i) => s.tone({ freq, dur: 0.5, type: 'triangle', gain: 0.08, at: 0.55 + i * 0.09, attack: 0.01 }));
      return;
    case 'tick':
      s.tone({ freq: 880, dur: 0.05, type: 'sine', gain: 0.08 });
      return;
    case 'round': // a walking bass
      [98, 123, 147, 165, 196].forEach((freq, i) => s.tone({ freq, dur: 0.2, type: 'triangle', gain: 0.2, at: i * 0.16, attack: 0.01 }));
  }
}

/** Leaving the club: nobody keeps laughing. */
export function hush(): void {
  for (const g of live) g.disconnect();
  live.clear();
}
