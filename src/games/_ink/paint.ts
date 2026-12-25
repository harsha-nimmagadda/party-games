/**
 * INK, part 2: how a stroke looks. A look (InkLook) names the colours, the widths and the material of each colour;
 * nothing here knows about a game. A stroke only stores points, so "pressure" is made up from the line itself: soft ends
 * and a slow swell along the way, seeded by its first point. Every screen therefore shows the very same picture.
 */
import { COORD_MAX, type Stroke } from '../../party/draw';

export type Material = 'charcoal' | 'paint' | 'crayon';

export interface InkColor {
  name: string;
  ink: string;
  material: Material;
}

export interface InkLook {
  /** At most 10 entries (the encoding stores the index). */
  colors: readonly InkColor[];
  /** Index that rubs out instead of drawing, or -1. */
  eraser: number;
  /** Three brush widths in units of the 1024 wide sheet. */
  widths: readonly [number, number, number];
  /** Height of the sheet in the same units (default 1024 = square). The width is always 1024. */
  height?: number;
}

export const SHEET = COORD_MAX + 1;
export const sheetHeight = (look: InkLook): number => look.height ?? SHEET;

/** cover: how much of the grain is filled; speck: grain size in units; swell / rough: change of width; ends: width at the tips. */
const MATERIAL: Record<Material, { cover: number; speck: number; shade: number; swell: number; rough: number; ends: number }> = {
  charcoal: { cover: 0.8, speck: 2.6, shade: 0.1, swell: 0.3, rough: 0.16, ends: 0.55 },
  paint: { cover: 0.985, speck: 5, shade: 0.09, swell: 0.16, rough: 0.05, ends: 0.8 },
  crayon: { cover: 0.7, speck: 4.2, shade: 0.12, swell: 0.12, rough: 0.12, ends: 0.85 },
};

// ---- grain tiles ---------------------------------------------------------------------------------

const TILE = 192;
const tiles = new Map<string, HTMLCanvasElement>();

function hash(x: number, y: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
/** Smooth noise that repeats every `per` cells. */
function noise(x: number, y: number, per: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const at = (a: number, b: number) => hash(((a % per) + per) % per, ((b % per) + per) % per);
  return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
}

function tile(ink: string, material: Material): HTMLCanvasElement | null {
  const key = `${ink}|${material}`;
  const old = tiles.get(key);
  if (old) return old;
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const m = MATERIAL[material];
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, TILE, TILE);
  const img = ctx.getImageData(0, 0, TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const i = (y * TILE + x) * 4;
      const fine = noise(x / 2, y / 2, TILE / 2) * 0.6 + hash(x, y) * 0.4;
      const broad = noise(x / 16, y / 16, TILE / 16);
      const n = fine * 0.72 + broad * 0.28;
      // Holes where the tooth of the paper stays empty; a soft edge keeps it from sparkling.
      const a = Math.max(0, Math.min(1, (m.cover - n) / 0.14 + 0.5));
      const shade = 1 + (broad - 0.5) * 2 * m.shade;
      for (let k = 0; k < 3; k++) img.data[i + k] = Math.max(0, Math.min(255, img.data[i + k]! * shade + (shade - 1) * 40));
      img.data[i + 3] = Math.round(255 * (0.12 + 0.88 * a));
    }
  }
  ctx.putImageData(img, 0, 0);
  if (tiles.size > 24) tiles.clear();
  tiles.set(key, c);
  return c;
}

const patterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();
function patternFor(ctx: CanvasRenderingContext2D, col: InkColor): CanvasPattern | string {
  let own = patterns.get(ctx);
  if (!own) patterns.set(ctx, (own = new Map()));
  const key = `${col.ink}|${col.material}`;
  let p = own.get(key);
  if (!p) {
    const t = tile(col.ink, col.material);
    const made = t && ctx.createPattern(t, 'repeat');
    if (!made) return col.ink;
    p = made;
    p.setTransform?.(new DOMMatrix().scale(MATERIAL[col.material].speck / 2));
    own.set(key, p);
  }
  return p;
}

// ---- the line --------------------------------------------------------------------------------------

/** A stroke as closely spaced points with a width and the distance from the start. */
export interface Line {
  x: number[];
  y: number[];
  w: number[];
  at: number[];
  length: number;
}

/** `open`: still being drawn, so the far end is not tapered yet. */
export function lineOf(st: Stroke, look: InkLook, open = false): Line {
  const m = MATERIAL[look.colors[st.c]?.material ?? 'paint'];
  const base = look.widths[st.s] ?? look.widths[0];
  const p = st.p;
  const n = p.length / 2;
  const out: Line = { x: [], y: [], w: [], at: [], length: 0 };
  const step = Math.max(3, base * 0.28);
  let lx = p[0]!, ly = p[1]!, dist = 0;
  const put = (x: number, y: number) => {
    dist += Math.hypot(x - lx, y - ly);
    lx = x;
    ly = y;
    out.x.push(x);
    out.y.push(y);
    out.at.push(dist);
  };
  put(lx, ly);
  // Quadratic curves through the midpoints, like the plain renderer, sampled every `step`.
  let sx = lx, sy = ly;
  for (let i = 1; i < n; i++) {
    const cx = p[i * 2]!, cy = p[i * 2 + 1]!;
    const last = i === n - 1;
    const ex = last ? cx : (cx + p[i * 2 + 2]!) / 2, ey = last ? cy : (cy + p[i * 2 + 3]!) / 2;
    const len = Math.hypot(cx - sx, cy - sy) + Math.hypot(ex - cx, ey - cy);
    const k = Math.max(1, Math.ceil(len / step));
    for (let j = 1; j <= k; j++) {
      const t = j / k, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
      put(a * sx + b * cx + c * ex, a * sy + b * cy + c * ey);
    }
    sx = ex;
    sy = ey;
  }
  out.length = dist;
  const seed = p[0]! * 31 + p[1]!;
  const tip = Math.min(base * 1.6, dist / 2);
  const erase = st.c === look.eraser;
  for (let i = 0; i < out.x.length; i++) {
    if (erase) {
      out.w.push(base);
      continue;
    }
    const d = out.at[i]!;
    const swell = 1 - m.swell * noise(d / 90 + seed, seed % 97, 1 << 20);
    const rough = 1 + (hash(i, seed) - 0.5) * 2 * m.rough;
    const near = Math.min(d, open ? 1e9 : dist - d);
    const end = tip > 0 && near < tip ? m.ends + (1 - m.ends) * (near / tip) : 1;
    out.w.push(Math.max(2.5, base * swell * rough * end));
  }
  return out;
}

function ribbon(l: Line, upTo: number): Path2D {
  const path = new Path2D();
  const n = l.x.length;
  const dot = (x: number, y: number, r: number) => {
    path.moveTo(x + r, y);
    path.arc(x, y, r, 0, Math.PI * 2);
  };
  dot(l.x[0]!, l.y[0]!, l.w[0]! / 2);
  for (let i = 1; i < n; i++) {
    let x = l.x[i]!, y = l.y[i]!;
    const ax = l.x[i - 1]!, ay = l.y[i - 1]!;
    const seg = l.at[i]! - l.at[i - 1]!;
    const over = l.at[i]! > upTo;
    if (over) {
      const t = seg > 0 ? Math.max(0, (upTo - l.at[i - 1]!) / seg) : 0;
      x = ax + (x - ax) * t;
      y = ay + (y - ay) * t;
    }
    const len = Math.hypot(x - ax, y - ay);
    const r0 = l.w[i - 1]! / 2, r1 = l.w[i]! / 2;
    if (len > 0.01) {
      // Same turning direction as the discs, or overlaps would cancel out.
      const nx = -(y - ay) / len, ny = (x - ax) / len;
      path.moveTo(ax - nx * r0, ay - ny * r0);
      path.lineTo(x - nx * r1, y - ny * r1);
      path.lineTo(x + nx * r1, y + ny * r1);
      path.lineTo(ax + nx * r0, ay + ny * r0);
      path.closePath();
      dot(x, y, r1);
    }
    if (over) break;
  }
  return path;
}

/** Paint a line (up to `upTo` units of its length). `ctx` must already be scaled so that the sheet is 1024 wide. */
export function paintLine(ctx: CanvasRenderingContext2D, st: Stroke, l: Line, look: InkLook, upTo = Infinity): void {
  const col = look.colors[st.c];
  const path = ribbon(l, upTo);
  if (st.c === look.eraser || !col) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    ctx.fill(path);
    ctx.globalCompositeOperation = 'source-over';
    return;
  }
  ctx.fillStyle = patternFor(ctx, col);
  ctx.fill(path);
  const base = look.widths[st.s] ?? 0;
  if (col.material !== 'paint' || base < 14 || l.length < base) return;
  // Bristle marks along a broad brush stroke.
  ctx.lineWidth = Math.max(1.2, base * 0.05);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [off, tone] of [[-0.3, '#fff'], [0.08, '#000'], [0.31, '#fff']] as const) {
    ctx.strokeStyle = tone;
    ctx.globalAlpha = tone === '#fff' ? 0.2 : 0.12;
    ctx.beginPath();
    let pen = false;
    for (let i = 1; i < l.x.length && l.at[i]! <= upTo; i++) {
      const dx = l.x[i]! - l.x[i - 1]!, dy = l.y[i]! - l.y[i - 1]!;
      const len = Math.hypot(dx, dy) || 1;
      const x = l.x[i]! - (dy / len) * off * l.w[i]!, y = l.y[i]! + (dx / len) * off * l.w[i]!;
      if (pen && hash(i, Math.round(off * 100)) > 0.06) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      pen = true;
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
