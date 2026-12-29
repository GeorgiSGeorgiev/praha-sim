// What stands on the very top of some churches: a free cross, and a ribbed copper ball under one (the
// Sacred Heart church). Plain shapes in the proportions seen in photos.
import type { Look } from './roofs';
import { shade, type Frame, type Geom, type Rgb } from '../geom';

/** A cross with widened ends from y0 to y1, its arms along the front of the frame. */
export function cross(g: Geom, f: Frame, y0: number, y1: number, col: Rgb): void {
  const h = y1 - y0;
  const t = Math.max(0.12, 0.045 * h);
  const at = (u: number, y: number) => ({ x: f.x + u * f.rx, y, z: f.z + u * f.rz });
  const ya = y0 + 0.62 * h;
  const arm = 0.36 * h;
  g.beam(at(0, y0), at(0, y1), t, col);
  g.beam(at(-arm, ya), at(arm, ya), t, col);
  g.beam(at(0, y1 - 0.05 * h), at(0, y1), 2.2 * t, col);
  for (const s of [-1, 1]) g.beam(at(s * arm * 0.9, ya), at(s * arm, ya), 2.2 * t, col);
}

/** A ball `w` wide standing on y0, with raised seams. */
export function orb(g: Geom, f: Frame, w: number, y0: number, y1: number, col: Rgb): void {
  const [n, m] = [16, 10];
  const [r, h] = [w / 2, (y1 - y0) / 2];
  const at = (i: number, k: number, grow = 1) => {
    const a = (2 * Math.PI * i) / n;
    const t = Math.PI * (0.08 + (0.92 * k) / m);
    const s = r * Math.sin(t) * grow;
    return { x: f.x + s * Math.cos(a), y: y0 + h - h * Math.cos(t) * grow, z: f.z + s * Math.sin(a) };
  };
  for (let k = 0; k < m; k++)
    for (let i = 0; i < n; i++) {
      g.quad(at(i + 1, k), at(i, k), at(i, k + 1), at(i + 1, k + 1), shade(col, i % 2 ? 0.9 : 1.05));
      if (i % 2 === 0) g.beam(at(i, k, 1.01), at(i, k + 1, 1.01), 0.05 * w, shade(col, 0.7));
    }
}

/** A riveted steel sphere from y1 to y2 on `n` legs that stand under its widest ring (the Libeň gasholder). */
export function tank(
  g: Geom,
  f: Frame,
  w: number,
  n: number,
  y0: number,
  y1: number,
  y2: number,
  look: Look,
): void {
  const [r, h, cy] = [w / 2, (y2 - y1) / 2, (y1 + y2) / 2];
  const [sides, rings] = [32, 16];
  const at = (i: number, k: number, grow = 0) => {
    const [a, t] = [(2 * Math.PI * i) / sides, (Math.PI * k) / rings];
    const s = (r + grow) * Math.sin(t);
    return { x: f.x + s * Math.cos(a), y: cy - (h + grow) * Math.cos(t), z: f.z + s * Math.sin(a) };
  };
  for (let k = 0; k < rings; k++)
    for (let i = 0; i < sides; i++) {
      // (plates laid like bricks: a hair lighter and darker)
      const c = shade(look.roof, 0.96 + 0.04 * (((i >> 1) + k) % 3));
      if (k === 0) g.tri(at(0, 0), at(i, 1), at(i + 1, 1), c);
      else if (k === rings - 1) g.tri(at(i + 1, k), at(i, k), at(0, rings), c);
      else g.quad(at(i + 1, k), at(i, k), at(i, k + 1), at(i + 1, k + 1), c);
      if (k % 4 === 0 && k) g.beam(at(i, k, 0.03), at(i + 1, k, 0.03), 0.12, shade(look.trim, 0.8));
    }
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * (i + 0.5)) / n;
    const [x, z] = [f.x + 0.93 * r * Math.cos(a), f.z + 0.93 * r * Math.sin(a)];
    const top = cy - h * Math.sqrt(1 - 0.93 ** 2) + 0.4;
    g.lathe({ ...f, x, z }, 6, 1.1, 1.1, [[1.5, y0 - 0.5], [1.5, y0 + 0.5], [1, y0 + 0.9], [1, top]], look.wall); // prettier-ignore
  }
}

/** A ridge turret: a flaring foot, an open lantern of eight posts behind a small balustrade, an onion and
 * a spike (the Municipal Court; proportions read off photos). */
export function lanternOnion(g: Geom, f: Frame, w: number, y0: number, y1: number, col: Rgb): void {
  const h = y1 - y0;
  const y = (t: number) => y0 + t * h;
  const light = shade(col, 1.5);
  const turn = (n: number, prof: number[], c: Rgb) =>
    g.lathe(f, n, w, w, Array.from({ length: prof.length / 2 }, (_, i): [number, number] => [prof[2 * i]!, y(prof[2 * i + 1]!)]), c); // prettier-ignore
  turn(8, [1.12, 0, 1.12, 0.02, 0.9, 0.06, 0.82, 0.13, 0.98, 0.15, 0.98, 0.17], col);
  const post = (r: number, t0: number, t1: number, k: number, c: Rgb) => {
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * (i + 0.5)) / 4;
      const q = { ...f, x: f.x + Math.cos(a) * r * w, z: f.z + Math.sin(a) * r * w };
      g.lathe(q, 6, k * w, k * w, [[1, y(t0)], [0.8, y((t0 + t1) / 2)], [1, y(t1)]], c); // prettier-ignore
    }
  };
  post(0.45, 0.17, 0.25, 0.09, light);
  turn(8, [0.4, 0.17, 0.4, 0.4], [0.02, 0.022, 0.025]);
  post(0.3, 0.17, 0.4, 0.13, light);
  turn(8, [0.8, 0.4, 0.92, 0.42, 0.92, 0.44, 0.7, 0.46], col);
  turn(14, [0.62, 0.45, 0.82, 0.5, 0.85, 0.54, 0.74, 0.6, 0.46, 0.67, 0.22, 0.73, 0.12, 0.79, 0.05, 0.86, 0, 1], col); // prettier-ignore
}

/** A dormer with a louvred opening on each side of a steep square roof (St Wenceslas). */
export function sideDormers(g: Geom, f: Frame, w: number, y0: number, y1: number, col: Rgb): void {
  const h = y1 - y0;
  const [lo, hi] = [y0 + 0.24 * h, y0 + 0.44 * h];
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI * i) / 2;
    const [u, v] = [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
    const q: Frame = {
      x: 0,
      z: 0,
      fx: u * f.rx + v * f.fx,
      fz: u * f.rz + v * f.fz,
      rx: u * f.fx - v * f.rx,
      rz: u * f.fz - v * f.rz,
    };
    const c = { ...q, x: f.x + q.fx * 0.24 * w, z: f.z + q.fz * 0.24 * w };
    g.box(c, 0.24 * w, 0.24 * w, lo, hi, shade(col, 0.95));
    g.lathe(c, 4, 0.28 * w, 0.28 * w, [[1, hi], [1, hi + 0.02 * h], [0, hi + 0.09 * h]], shade(col, 1.1)); // prettier-ignore
    const d = 0.12 * w;
    g.panel(c, 0, d + 0.03, 0, 1, 0.17 * w, lo + 0.03 * h, hi - 0.05 * h, [0.03, 0.035, 0.035], 0.03 * h);
  }
}

/** A Baroque copper cap on a square tower: two bell-cast steps, an open square lantern on four piers and
 * a small dome (St John on the Rock; proportions read off photos). */
export function squareLantern(g: Geom, f: Frame, w: number, y0: number, y1: number, col: Rgb): void {
  const h = y1 - y0;
  const steps = (n: number, prof: [number, number][], c: Rgb) =>
    g.lathe(f, n, w, w, prof.map(([s, t]): [number, number] => [s, y0 + t * h]), c); // prettier-ignore
  steps(4, [[1.14, 0], [1.14, 0.02], [0.92, 0.09], [0.78, 0.2], [0.76, 0.24], [0.84, 0.25], [0.84, 0.27], [0.68, 0.33], [0.62, 0.4]], col); // prettier-ignore
  steps(
    4,
    [
      [0.36, 0.38],
      [0.36, 0.7],
    ],
    [0.025, 0.028, 0.03],
  );
  const [a, b] = [y0 + 0.38 * h, y0 + 0.7 * h];
  for (const [u, v] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    // prettier-ignore
    const [p, q] = [u * 0.21 * w, v * 0.21 * w];
    const c = { ...f, x: f.x + p * f.rx + q * f.fx, z: f.z + p * f.rz + q * f.fz };
    g.box(c, 0.15 * w, 0.15 * w, a, b, shade(col, 1.08));
  }
  // round heads over the four openings
  g.box(f, 0.5 * w, 0.5 * w, y0 + 0.64 * h, b, shade(col, 1.04));
  steps(
    4,
    [
      [0.5, 0.69],
      [0.68, 0.7],
      [0.68, 0.72],
      [0.54, 0.75],
      [0.4, 0.8],
      [0.16, 0.84],
    ],
    col,
  );
  steps(
    10,
    [
      [0.14, 0.83],
      [0.12, 0.86],
      [0.26, 0.89],
      [0.26, 0.92],
      [0.12, 0.95],
      [0, 0.96],
    ],
    col,
  );
}

/** A low cone of tiles whose edge hangs a little over the round wall under it (the St Martin rotunda). */
export function tileCone(g: Geom, f: Frame, w: number, y0: number, y1: number, col: Rgb): void {
  const h = y1 - y0;
  g.lathe(f, 24, w, w, [[1, y0], [1.1, y0], [1.1, y0 + 0.05 * h], [0, y1]], col); // prettier-ignore
}
