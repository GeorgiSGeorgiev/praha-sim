// The blocks a staircase is built of (core/staircases.ts): a stone for every tread, low walls beside the flights,
// handrails on posts. All are one unit box, turned, stretched and slanted, so all staircases are one draw.
import { STAIR, type Staircase } from '../../core/staircases';

/** Numbers per block: the three axes of the box and its middle (12), and its colour (3). */
export const BLOCK = 15;
/** How far a tread's stone reaches down (m), and its nose out over the riser. */
const DEEP = 0.22;
const NOSE = 0.02;
const WALL_W = 0.2;
const WALL_UP = 0.05;
const RAIL_H = 0.95;
const RAIL_T = 0.045;
const POST_M = 1.6;
/** Risers nearer than this are one flight (m). */
const FLIGHT = 0.7;

type RGB = readonly [number, number, number];
const TREADS: RGB[] = [
  [0.46, 0.43, 0.37],
  [0.42, 0.42, 0.41],
  [0.3, 0.21, 0.13],
  [0.24, 0.25, 0.26],
  [0.4, 0.2, 0.14],
];
const WALLS: RGB[] = [
  [0.38, 0.35, 0.3],
  [0.38, 0.38, 0.37],
  [0.24, 0.17, 0.1],
  [0.18, 0.19, 0.2],
  [0.36, 0.18, 0.13],
];
const IRON: RGB = [0.05, 0.055, 0.06];

/** A box from (x0, y0, z0) to (x1, y1, z1) along its middle, `wide` across, `high` up, its top on that line. */
function beam(
  out: number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  wide: number,
  high: number,
  c: RGB,
  shade = 1,
): void {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(dx, dz) || 1e-6;
  out.push(dx, dy, dz, 0, high, 0, (-dz / l) * wide, 0, (dx / l) * wide);
  out.push((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - high / 2, (a[2] + b[2]) / 2);
  out.push(c[0] * shade, c[1] * shade, c[2] * shade);
}

/** Corners of the way between a and b (m), with both ends. */
function cuts(q: Staircase, a: number, b: number): number[] {
  return [a, ...[...q.cum].filter((s) => s > a + 0.01 && s < b - 0.01), b];
}

/** A place on the leg of the way between a and b, whichever side of a corner s is. */
function on(q: Staircase, s: number, mid: number, v: number): [number, number] {
  const [x, z, h] = q.at(mid, v);
  return [x + Math.cos(h) * (s - mid), z + Math.sin(h) * (s - mid)];
}

/** How far a tread goes on round the outside of the corner at s. */
function round(q: Staircase, s: number): number {
  const k = q.cum.findIndex((c) => Math.abs(c - s) < 0.02);
  if (k <= 0 || k >= q.cum.length - 1) return 0;
  const turn = q.at(q.cum[k]! + 0.01)[2] - q.at(q.cum[k]! - 0.01)[2];
  const t = Math.abs(turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI)));
  return Math.min((q.width / 2) * Math.tan(Math.min(t, 2.4) / 2), 2);
}

export function blocks(q: Staircase): number[] {
  const out: number[] = [];
  const n = q.risers.length;
  const stone = TREADS[q.material] ?? TREADS[0]!;
  for (let k = 0; k < n; k++) {
    const y = q.foot + (k + 1) * q.rise;
    const c = cuts(q, q.risers[k]!, k + 1 < n ? q.risers[k + 1]! : q.length);
    // (no two stones are quite alike)
    const shade = 0.95 + 0.1 * (((k * 7 + Math.round(q.foot * 100)) % 11) / 11);
    for (let j = 0; j + 1 < c.length; j++) {
      const [a, b] = [c[j]!, c[j + 1]!];
      if (b - a < 0.005) continue;
      const mid = (a + b) / 2;
      const p = on(q, a - (j ? round(q, a) : NOSE), mid, 0);
      const r = on(q, b + (j + 2 < c.length ? round(q, b) : 0.01), mid, 0);
      beam(out, [p[0], y, p[1]], [r[0], y, r[1]], q.width, q.rise + DEEP, stone, shade);
    }
  }
  if (n < 2) return out;
  // the line over the noses: the ends of every flight, and the corners of the way between
  const line: [number, number, boolean][] = [];
  for (let k = 0; k < n; k++) {
    const first = k === 0 || q.risers[k]! - q.risers[k - 1]! > FLIGHT;
    const last = k === n - 1 || q.risers[k + 1]! - q.risers[k]! > FLIGHT;
    if (first || last) line.push([q.risers[k]!, q.foot + (k + 1) * q.rise, !first]);
  }
  const wall = WALLS[q.material] ?? WALLS[0]!;
  const sides: [number, boolean][] = [
    [-1, (q.flags & STAIR.left) !== 0],
    [1, (q.flags & STAIR.right) !== 0],
  ];
  if (q.flags & STAIR.middle) sides.push([0, true]);
  for (let i = 0; i + 1 < line.length; i++) {
    const [s0, y0] = line[i]!;
    const [s1, y1, flight] = line[i + 1]!;
    const c = cuts(q, s0, s1);
    const h = (s: number): number => y0 + ((y1 - y0) * (s - s0)) / Math.max(s1 - s0, 1e-6);
    for (let j = 0; j + 1 < c.length; j++) {
      const [a, b] = [c[j]!, c[j + 1]!];
      if (b - a < 0.02) continue;
      const mid = (a + b) / 2;
      for (const [side, rail] of sides) {
        if (side && flight && q.material !== 3) {
          const v = side * (q.width / 2 + WALL_W / 2);
          const [p, r] = [on(q, a - 0.1, mid, v), on(q, b + 0.1, mid, v)];
          beam(out, [p[0], h(a) + WALL_UP, p[1]], [r[0], h(b) + WALL_UP, r[1]], WALL_W, 0.7, wall);
        }
        if (!rail) continue;
        const v = side * (q.width / 2 - 0.07);
        const [p, r] = [on(q, a, mid, v), on(q, b, mid, v)];
        beam(out, [p[0], h(a) + RAIL_H, p[1]], [r[0], h(b) + RAIL_H, r[1]], RAIL_T, RAIL_T, IRON);
        const posts = Math.max(1, Math.round((b - a) / POST_M));
        for (let m = j ? 1 : 0; m <= posts; m++) {
          const s = a + ((b - a) * m) / posts;
          const [x, z] = on(q, s, mid, v);
          beam(out, [x - 0.02, h(s) + RAIL_H, z], [x + 0.02, h(s) + RAIL_H, z], 0.04, RAIL_H + 0.15, IRON);
        }
      }
    }
  }
  return out;
}
