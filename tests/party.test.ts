import { describe, expect, it } from 'vitest';
import { cleanText, normalizeWord, sameWord } from '../src/games/util';
import { COORD_MAX, decodeStrokes, encodeStrokes, simplify, type Stroke } from '../src/party/draw';
import { classifyTilt } from '../src/party/tilt';
import { initials } from '../src/party/avatar';
import { makeRng } from '../src/games/rng';

describe('free text helpers', () => {
  it('cleanText strips controls, zero-width and bidi chars, collapses spaces and caps length', () => {
    expect(cleanText('  hello\u0000  world\n\t! ', 50)).toBe('hello world !');
    expect(cleanText('a​b‮c', 50)).toBe('abc');
    expect(cleanText('x'.repeat(100), 10)).toBe('x'.repeat(10));
    expect(cleanText('😀'.repeat(5), 3)).toBe('😀😀😀'); // code points, no broken surrogates
    expect(cleanText('   ', 10)).toBeNull();
    expect(cleanText(42, 10)).toBeNull();
    expect(cleanText('line1\r\nline2\n\n\n\nline3', 50, { multiline: true })).toBe('line1\nline2\n\nline3');
  });

  it('normalizeWord / sameWord ignore case, accents, punctuation, articles and (optionally) plurals', () => {
    expect(normalizeWord('The Eiffel-Tower!')).toBe('eiffeltower');
    expect(normalizeWord('Café')).toBe('cafe');
    expect(normalizeWord('rock & roll')).toBe('rockandroll');
    expect(sameWord('Cats', 'cat')).toBe(true);
    expect(sameWord('boxes', 'Box')).toBe(true);
    expect(sameWord('berries', 'berry')).toBe(true);
    expect(sameWord('bus', 'bu')).toBe(false);
    expect(sameWord('glass', 'glas')).toBe(false);
    expect(sameWord('cats', 'cat', { plural: false })).toBe(false);
    expect(sameWord('', '')).toBe(false);
    expect(sameWord('an apple', 'Apple')).toBe(true);
  });

  it('initials', () => {
    expect(initials('mia wong')).toBe('MW');
    expect(initials('zed')).toBe('Z');
    expect(initials('  ')).toBe('?');
  });
});

/** A plausible hand-drawn sketch: `n` wobbly strokes of ~`len` points. */
function sketch(n: number, len: number, seed = 1): Stroke[] {
  const r = makeRng(seed);
  const out: Stroke[] = [];
  for (let i = 0; i < n; i++) {
    let x = 100 + r.int(800),
      y = 100 + r.int(800);
    let a = r.next() * Math.PI * 2;
    const p: number[] = [x, y];
    for (let k = 1; k < len; k++) {
      a += (r.next() - 0.5) * 0.6;
      x = Math.max(0, Math.min(COORD_MAX, Math.round(x + Math.cos(a) * 9)));
      y = Math.max(0, Math.min(COORD_MAX, Math.round(y + Math.sin(a) * 9)));
      p.push(x, y);
    }
    out.push({ c: r.int(10), s: r.int(3), p });
  }
  return out;
}

describe('drawing encoding', () => {
  it('round-trips exactly', () => {
    const s = sketch(20, 40);
    const enc = encodeStrokes(s);
    expect(/^[A-Za-z0-9_-]*$/.test(enc)).toBe(true);
    expect(decodeStrokes(enc)).toEqual(s);
    expect(decodeStrokes('')).toEqual([]);
    const dot: Stroke[] = [{ c: 0, s: 2, p: [0, COORD_MAX] }];
    expect(decodeStrokes(encodeStrokes(dot))).toEqual(dot);
  });

  it('a typical simplified sketch stays well under 6 KB', () => {
    const raw = sketch(25, 60, 3);
    const simple = raw.map((st) => ({ ...st, p: simplify(st.p) }));
    const enc = encodeStrokes(simple);
    expect(enc.length).toBeLessThan(6 * 1024);
    // simplification keeps the shape close (end points kept)
    for (let i = 0; i < raw.length; i++) {
      expect(simple[i]!.p.slice(0, 2)).toEqual(raw[i]!.p.slice(0, 2));
      expect(simple[i]!.p.slice(-2)).toEqual(raw[i]!.p.slice(-2));
    }
    // and the raw one is still small thanks to 1-byte deltas
    expect(encodeStrokes(raw).length).toBeLessThan(25 * 60 * 3);
  });

  it('decode rejects junk, out-of-range and oversize input', () => {
    expect(decodeStrokes('***')).toBeNull();
    expect(decodeStrokes(42)).toBeNull();
    expect(decodeStrokes('_____')).toBeNull(); // bad header/varints
    const big = encodeStrokes(sketch(50, 200));
    expect(decodeStrokes(big, { maxPoints: 1000 })).toBeNull();
    expect(decodeStrokes(encodeStrokes(sketch(5, 5)), { maxStrokes: 4 })).toBeNull();
    // a delta walking off the canvas
    const enc = encodeStrokes([{ c: 0, s: 0, p: [COORD_MAX, 0, COORD_MAX, 0] }]);
    const bytes = Buffer.from(enc.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    bytes[bytes.length - 2] = 2; // dx = +1 (zigzag) beyond 1023
    const tampered = bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(decodeStrokes(tampered)).toBeNull();
  });

  it('encode clamps bad values', () => {
    const out = decodeStrokes(encodeStrokes([{ c: 99, s: -1, p: [-5, 5000, 3.7, 2] }]))!;
    expect(out).toEqual([{ c: 9, s: 0, p: [0, COORD_MAX, 4, 2] }]);
  });
});

describe('tilt', () => {
  it('landscape: upright, face down (correct), face up (pass)', () => {
    expect(classifyTilt(0, 88, 90)).toBe('upright');
    expect(classifyTilt(178, -80, 270)).toBe('upright');
    expect(classifyTilt(175, 20, 90)).toBe('down');
    expect(classifyTilt(-170, -15, -90)).toBe('down');
    expect(classifyTilt(5, 25, 90)).toBe('up');
    expect(classifyTilt(5, 55, 90)).toBe('between');
  });
  it('portrait: beta ~90 upright, ~180 down, ~0 up', () => {
    expect(classifyTilt(90, 0, 0)).toBe('upright');
    expect(classifyTilt(160, 0, 0)).toBe('down');
    expect(classifyTilt(-170, 0, 0)).toBe('down');
    expect(classifyTilt(20, 0, 0)).toBe('up');
    expect(classifyTilt(-90, 0, 180)).toBe('upright');
  });
});
