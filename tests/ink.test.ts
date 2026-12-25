import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyInk, EMPTY_INK, InkLink, inkGap, inkSize, packShare, packSmall, parseInk, unpackSmall, type InkLimits, type InkMsg, type InkState } from '../src/games/_ink/wire';
import { GAMES } from '../src/games/registry';
import { makeRng } from '../src/games/rng';
import { jsonSize } from '../src/games/util';
import { encodeStrokes, simplify, type Stroke } from '../src/party/draw';

const LIM: InkLimits = { chars: 12_000, strokes: 300, stroke: 2600, message: 3400 };

/** A hand that never stops: fast zigzags, some long, some short. */
class BusyHand {
  strokes: string[] = [];
  cur: number[] | null = null;
  private rng = makeRng(7);
  private x = 500;
  private y = 500;
  step(): void {
    this.x = Math.max(0, Math.min(1023, this.x + this.rng.int(121) - 60));
    this.y = Math.max(0, Math.min(1023, this.y + this.rng.int(121) - 60));
    if (!this.cur) this.cur = [this.x, this.y];
    else this.cur.push(this.x, this.y);
    const code = this.code()!;
    const full = inkSize(this.strokes, code) > LIM.chars - 60 || this.strokes.length >= LIM.strokes;
    if (full) this.cur = null;
    else if (code.length > LIM.stroke - 300 || this.rng.int(40) === 0) {
      this.strokes = [...this.strokes, code];
      this.cur = null;
    }
  }
  code(): string | null {
    return this.cur ? encodeStrokes([{ c: 1, s: 1, p: simplify(this.cur) }]) : null;
  }
}

describe('ink wire', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const session = (big: boolean, others: number, lossy: boolean, seconds: number) => {
    const rng = makeRng(3);
    const hand = new BusyHand();
    let host: InkState = EMPTY_INK;
    const sent: { at: number; size: number }[] = [];
    let refused = 0;
    const link: InkLink = new InkLink({
      pull: () => ({ strokes: hand.strokes, live: hand.code() }),
      gap: () => inkGap(big, others, inkSize(host.strokes, host.live)),
      limits: LIM,
      send: (m: InkMsg) => {
        const wire = JSON.parse(JSON.stringify({ t: 'ink', ...m }));
        sent.push({ at: Date.now(), size: jsonSize({ a: 'act', r: 1, x: wire }) });
        if (lossy && rng.int(5) === 0) return;
        setTimeout(() => {
          const ok = parseInk(wire, LIM);
          expect(ok).not.toBeNull();
          const next = applyInk(host, ok!, LIM);
          if (!next) refused++;
          else host = next;
          const seen = host;
          setTimeout(() => link.confirm(seen.strokes, seen.live, seen.seq), 60);
        }, 40 + (lossy ? rng.int(300) : 0));
      },
    });
    link.start([], 0);
    for (let t = 0; t < seconds * 1000; t += 16) {
      hand.step();
      if (rng.int(400) === 0 && hand.strokes.length > 3) hand.strokes = hand.strokes.slice(0, -2); // undo
      link.poke();
      vi.advanceTimersByTime(16);
    }
    if (hand.cur) hand.strokes = [...hand.strokes, hand.code()!];
    hand.cur = null;
    link.poke();
    vi.advanceTimersByTime(15_000);
    link.stop();
    return { hand, host, sent, refused };
  };

  it('100 seconds without a pause: complete picture, within action size, rate and upload', () => {
    for (const [big, others] of [[false, 15], [false, 1], [true, 49]] as const) {
      const { hand, host, sent, refused } = session(big, others, false, 100);
      expect(host.strokes).toEqual(hand.strokes);
      expect(host.live).toBeNull();
      expect(refused).toBe(0);
      expect(inkSize(host.strokes)).toBeLessThanOrEqual(LIM.chars);
      expect(Math.max(...sent.map((s) => s.size))).toBeLessThanOrEqual(4096);
      // Any one second: a mesh player may send 8 actions; leave room for others.
      const most = Math.max(...sent.map((s) => sent.filter((o) => o.at >= s.at && o.at < s.at + 1000).length));
      expect(most).toBeLessThanOrEqual(big ? 3 : 8);
      expect(sent.length / 100).toBeGreaterThan(1.5);
    }
  });

  it('repairs what a lossy mesh drops or delivers late', () => {
    const { hand, host } = session(true, 49, true, 60);
    expect(host.strokes).toEqual(hand.strokes);
    expect(host.live).toBeNull();
  });

  it('sends slower when more people watch a fuller sheet', () => {
    expect(inkGap(false, 1, 0)).toBe(140);
    expect(inkGap(false, 15, 3000)).toBeGreaterThan(200);
    expect(inkGap(false, 15, 12_000)).toBe(600);
    expect(inkGap(true, 49, 0)).toBe(500);
  });
});

describe('ink small copies', () => {
  const scribbles = (n: number, pts: number): Stroke[] => {
    const rng = makeRng(n);
    return Array.from({ length: n }, () => ({ c: rng.int(8), s: rng.int(3), p: Array.from({ length: pts * 2 }, () => rng.int(1024)) }));
  };
  it('fit their size and come back at full scale', () => {
    const one: Stroke[] = [{ c: 2, s: 1, p: [0, 0, 400, 1000, 1023, 40] }];
    const back = unpackSmall(packSmall(one, 500), 500)!;
    expect(back[0]).toMatchObject({ c: 2, s: 1 });
    back[0]!.p.forEach((v, i) => expect(Math.abs(v - one[0]!.p[i]!)).toBeLessThanOrEqual(4));
    for (const max of [300, 1000, 5000]) {
      const d = packSmall(scribbles(60, 30), max);
      expect(d.length).toBeLessThanOrEqual(max);
      expect(unpackSmall(d, max)!.length).toBeGreaterThan(0);
    }
    expect(packSmall([], 100)).toBe('');
    expect(unpackSmall('!!', 100)).toBeNull();
    expect(unpackSmall(encodeStrokes([{ c: 0, s: 0, p: [900, 900] }]), 100)).toBeNull();
  });
  it('share a budget: simple drawings leave room for busy ones', () => {
    const list = [one(), scribbles(40, 30), scribbles(50, 30)];
    const out = packShare(list, 6000);
    expect(out.join('').length).toBeLessThanOrEqual(6000);
    expect(out[0]).toBe(packSmall(list[0]!, 1e6));
    expect(out[1]!.length).toBeGreaterThan(2000);
    function one(): Stroke[] {
      return [{ c: 1, s: 0, p: [5, 5, 90, 90] }];
    }
  });
  it('the kit folder is not a game', () => {
    expect(GAMES.length).toBe(14);
    expect(GAMES.every((g) => g.id && !g.id.startsWith('_'))).toBe(true);
  });
});
