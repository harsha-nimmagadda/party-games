/** Studio artwork, all drawn in code: paint splats, the demo picture and small guide scenes. */
import type { Stroke } from '../../party/draw';

/** Splat paints with the text colour that reads on them. */
const PAINT: readonly [string, string][] = [
  ['#c43a1e', '#fff'],
  ['#2b6593', '#fff'],
  ['#f2b21b', '#23252b'],
  ['#2f7a3c', '#fff'],
  ['#8a3f7c', '#fff'],
  ['#8a4f2a', '#fff'],
];
export const paintOf = (seat: number): readonly [string, string] => PAINT[seat % PAINT.length]!;

export function svg(viewBox: string, body: string, cls = ''): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  s.innerHTML = body;
  return s;
}

/** A blot with a few arms and loose drops (100 x 70). `seed` picks its shape. */
export function splat(seed: number, color: string): SVGSVGElement {
  let r = (seed * 2654435761 + 12345) >>> 0;
  const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  const n = 20;
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const k = i % 2 === 0 ? 0.86 + rnd() * 0.3 : 0.76 + rnd() * 0.1;
    return [50 + Math.cos(a) * 43 * k, 35 + Math.sin(a) * 29 * k] as const;
  });
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = pts[i]!, b = pts[(i + 1) % n]!;
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    d += i === 0 ? `M${m[0]!.toFixed(1)} ${m[1]!.toFixed(1)}` : '';
    const c = pts[(i + 2) % n]!;
    d += `Q${b[0].toFixed(1)} ${b[1].toFixed(1)} ${((b[0] + c[0]) / 2).toFixed(1)} ${((b[1] + c[1]) / 2).toFixed(1)}`;
  }
  const drops = Array.from({ length: 4 }, () => {
    const a = rnd() * Math.PI * 2;
    return `<circle cx="${(50 + Math.cos(a) * 47).toFixed(1)}" cy="${(35 + Math.sin(a) * 33).toFixed(1)}" r="${(1.4 + rnd() * 2).toFixed(1)}"/>`;
  }).join('');
  return svg('0 0 100 70', `<g fill="${color}"><path d="${d}z"/>${drops}</g>`, 'sr-blot');
}

const curve = (n: number, f: (t: number) => [number, number]): number[] => Array.from({ length: n + 1 }, (_, i) => f(i / n)).flat().map((v) => Math.round(v));

/** A red umbrella in the rain, as strokes: the start screen draws it. */
export function umbrella(): Stroke[] {
  const zig: number[] = [];
  for (let y = 258, k = 0; y <= 470; y += 38, k++) {
    const w = 300 * Math.sqrt(1 - ((490 - y) / 285) ** 2) - 34;
    zig.push(...(k % 2 ? [512 + w, y, 512 - w, y + 6] : [512 - w, y, 512 + w, y + 6]).map(Math.round));
  }
  const bumps = curve(48, (t) => [214 + 596 * t, 494 - Math.abs(Math.sin(t * Math.PI * 4)) * 46]);
  const rain = [[170, 210], [120, 420], [250, 120], [838, 180], [900, 380], [780, 90]] as const;
  return [
    { c: 1, s: 2, p: zig },
    { c: 0, s: 1, p: curve(30, (t) => [512 - 300 * Math.cos(t * Math.PI), 494 - 290 * Math.sin(t * Math.PI)]) },
    { c: 0, s: 1, p: bumps },
    { c: 0, s: 1, p: [512, 208, 512, 140] },
    { c: 0, s: 1, p: [512, 452, 513, 600, 511, 790, ...curve(10, (t) => [446 + 65 * Math.cos(t * Math.PI), 790 + 62 * Math.sin(t * Math.PI)])] },
    ...rain.map(([x, y]) => ({ c: 4, s: 1, p: [x, y, x - 24, y + 64] })),
  ];
}
