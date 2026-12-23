// Pieces of the Gothic gate towers (both ends of Charles Bridge, the Powder Tower): a pointed archway
// through the body, battlements round the walk on top, and the steep slate roofs that end in a short
// ridge with a gilt finial at each end. Plain shapes of our own; sizes come from the curated record.
import { shade, type Frame, type Geom, type Rgb } from '../geom';
import { pointed } from './gothic';
import { block, pt, type Wall } from './wall';

const GILT: Rgb = [0.72, 0.5, 0.12];
const STEPS = 16;

const at = (f: Frame, u: number, v: number, y: number) => ({
  x: f.x + u * f.rx + v * f.fx,
  y,
  z: f.z + u * f.rz + v * f.fz,
});

/** A square body with a pointed archway along the front axis: `pw` wide, its crown at `crown`. */
export function archedBody(
  g: Geom,
  f: Frame,
  w: number,
  d: number,
  pw: number,
  y0: number,
  crown: number,
  body: number,
  wall: Rgb,
  trim: Rgb,
  round = false,
): void {
  const h = pw / 2;
  const rise = Math.min((round ? 0.5 : 0.85) * pw, 0.7 * (crown - y0));
  const curve = (u: number): number => (round ? Math.sqrt(Math.max(0, 1 - u * u)) : pointed(u));
  const spring = crown - rise;
  const pier = w / 2 - h;
  for (const s of [-1, 1]) {
    const c = at(f, s * (h + pier / 2), 0, 0);
    g.box({ ...f, x: c.x, z: c.z }, pier, d, y0, body, wall);
  }
  const dark = shade(wall, 0.62);
  g.mirror = true; // the pieces below run along +r, which faces inwards
  for (let i = 0; i < STEPS; i++) {
    const a = -1 + (2 * i) / STEPS;
    const b = -1 + (2 * (i + 1)) / STEPS;
    const ya = spring + rise * curve(a);
    const yb = spring + rise * curve(b);
    for (const s of [-1, 1]) {
      const v = (s * d) / 2;
      const q = [
        at(f, a * h, v, ya),
        at(f, b * h, v, yb),
        at(f, b * h, v, body),
        at(f, a * h, v, body),
      ] as const;
      if (s > 0) g.quad(q[0], q[1], q[2], q[3], wall);
      else g.quad(q[1], q[0], q[3], q[2], wall);
      // the moulded edge of the arch, a hand in front of the wall
      const o = v + s * 0.12;
      const k = 1 + 0.11;
      const r = [
        at(f, a * h, o, ya),
        at(f, b * h, o, yb),
        at(f, b * h * k, o, spring + rise * k * curve(b)),
        at(f, a * h * k, o, spring + rise * k * curve(a)),
      ] as const;
      if (s > 0) g.quad(r[0], r[1], r[2], r[3], trim);
      else g.quad(r[1], r[0], r[3], r[2], trim);
    }
    // the vault of the passage, seen from below
    g.quad(
      at(f, a * h, d / 2, ya),
      at(f, a * h, -d / 2, ya),
      at(f, b * h, -d / 2, yb),
      at(f, b * h, d / 2, yb),
      dark,
    );
  }
  g.mirror = false;
}

/** Merlons along the walls of a tower's top or of a gate, standing on `y`. */
export function battlements(g: Geom, walls: readonly Wall[], y: number, h: number, c: Rgb): void {
  for (const w of walls) {
    const n = Math.max(2, Math.round(w.L / 1.9));
    const bay = w.L / n;
    // the closed foot of the parapet, then the merlons
    block(g, { ...w, ax: w.ax - w.nx * 0.45, az: w.az - w.nz * 0.45 }, 0, w.L, 0.5, y, y + 0.45 * h, c);
    for (let i = 0; i < n; i++) {
      const s = bay * (i + 0.5);
      const q: Wall = { ...w, ax: w.ax - w.nx * 0.45, az: w.az - w.nz * 0.45 };
      block(g, q, s - 0.3 * bay, s + 0.3 * bay, 0.52, y + 0.45 * h, y + h, c);
      g.quad(
        pt(q, s + 0.3 * bay, 0, y + 0.45 * h),
        pt(q, s - 0.3 * bay, 0, y + 0.45 * h),
        pt(q, s - 0.3 * bay, 0, y + h),
        pt(q, s + 0.3 * bay, 0, y + h),
        c,
      );
    }
  }
}

/** A steep roof ending in a short ridge across the front, with a gilt finial at each end. `flared`: a
 * low skirt first, then the steep part (the Judith Tower). */
export function wedge(
  g: Geom,
  f: Frame,
  w: number,
  d: number,
  y0: number,
  y1: number,
  col: Rgb,
  flared: boolean,
): void {
  const h = y1 - y0;
  const rings: [number, number, number][] = flared
    ? [
        [1.08, 1.08, 0],
        [0.8, 0.8, 0.16],
        [0.46, 0.2, 1],
      ]
    : [
        [0.76, 0.76, 0],
        [0.4, 0.1, 1],
      ];
  const ring = ([a, b, t]: [number, number, number]) =>
    (
      [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ] as const
    ).map(([u, v]) => at(f, (u * a * w) / 2, (v * b * d) / 2, y0 + t * h));
  for (let i = 0; i + 1 < rings.length; i++) {
    const p = ring(rings[i]!);
    const q = ring(rings[i + 1]!);
    for (let k = 0; k < 4; k++) {
      const m = (k + 1) % 4;
      g.quad(p[k]!, p[m]!, q[m]!, q[k]!, k % 2 ? shade(col, 0.93) : col);
    }
  }
  const top = ring(rings[rings.length - 1]!);
  g.quad(top[0]!, top[1]!, top[2]!, top[3]!, shade(col, 1.1));
  const a = rings[rings.length - 1]![0] * 0.46 * w;
  for (const s of [-1, 1]) {
    const c = at(f, s * a, 0, 0);
    const q = { ...f, x: c.x, z: c.z };
    g.lathe(
      q,
      6,
      0.5,
      0.5,
      [
        [0.35, y1 - 0.1],
        [0.2, y1 + 1.5],
        [0.95, y1 + 1.75],
        [0.95, y1 + 2.05],
        [0.2, y1 + 2.3],
        [0, y1 + 3.1],
      ],
      GILT,
    );
  }
}
