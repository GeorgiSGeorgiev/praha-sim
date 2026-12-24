// Gothic wall pieces of the composed tiers (tiers.ts): stepped buttresses with pinnacles, flying
// buttresses over the side chapels, a rose window and a deep pointed portal. All plain shapes of our own,
// placed and sized from the curated record; no tracery or sculpture is copied.
import { shade, type Geom, type Rgb } from '../geom';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import { block, face, pt, type Wall } from './wall';

/** Height of a pointed arch at u (−1 … 1 across the opening), as a share of its rise. */
export const pointed = (u: number): number => Math.pow(Math.max(0, 1 - Math.abs(u)), 0.62);

/** A slim square pinnacle: shaft, a little gabled collar and a spire, standing at (s, o) from the wall. */
export function pinnacle(
  g: Geom,
  w: Wall,
  s: number,
  o: number,
  y: number,
  h: number,
  r: number,
  c: Rgb,
): void {
  const at = pt(w, s, o, 0);
  const f = { x: at.x, z: at.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx };
  g.lathe(
    f,
    4,
    2 * r,
    2 * r,
    [
      [1, y],
      [1, y + 0.36 * h],
      [1.35, y + 0.38 * h],
      [0.8, y + 0.46 * h],
      [0, y + h],
    ],
    c,
  );
}

/** A buttress at s: deep below, set back above, ending in a pinnacle over the wall's top. */
export function buttress(
  g: Geom,
  w: Wall,
  s: number,
  r: number,
  o: number,
  y0: number,
  y1: number,
  pin: number,
  wall: Rgb,
  dark: Rgb,
): void {
  const h = y1 - y0;
  const step = y0 + 0.62 * h;
  const d0 = o + 2.6 * r;
  const d1 = o + 1.7 * r;
  block(g, w, s - r, s + r, d0, y0, step, wall);
  // a sloped weathering on the set-back
  g.quad(
    pt(w, s - r, d0, step),
    pt(w, s + r, d0, step),
    pt(w, s + r, d1, step + r),
    pt(w, s - r, d1, step + r),
    dark,
  );
  block(g, w, s - 0.8 * r, s + 0.8 * r, d1, step, y1, wall);
  if (pin > 0) pinnacle(g, w, s, o + 0.9 * r, y1, pin, 0.72 * r, dark);
}

/** Flying buttress at s: a pier standing `reach` metres out from the wall with a pinnacle, and two raking
 * struts back to the wall (from y0, the chapel roofs, to y1, the eave). */
export function flyer(
  g: Geom,
  w: Wall,
  s: number,
  reach: number,
  y0: number,
  y1: number,
  pin: number,
  wall: Rgb,
  dark: Rgb,
): void {
  const h = y1 - y0;
  const pier: Wall = { ...w, ax: w.ax + w.nx * (reach - 1.1), az: w.az + w.nz * (reach - 1.1) };
  const top = y0 + 0.52 * h;
  block(g, pier, s - 0.55, s + 0.55, 2.2, y0 - 6, top, wall);
  g.quad(
    pt(pier, s - 0.55, 0, y0 - 6),
    pt(pier, s - 0.55, 0, top),
    pt(pier, s + 0.55, 0, top),
    pt(pier, s + 0.55, 0, y0 - 6),
    wall,
  );
  pinnacle(g, pier, s, 1.1, top, pin, 0.62, dark);
  for (const [a, b] of [
    [0.3, 0.56],
    [0.62, 0.9],
  ] as const) {
    const n = 5;
    for (let i = 0; i < n; i++) {
      // the strut: a raking top, its underside curved like a half arch
      const p = (k: number): [number, number, number] => {
        const t = k / n;
        const up = y0 + h * (b + (a - b) * t);
        return [t * (reach - 0.6), up, up - 0.55 - 1.5 * t * t];
      };
      const [o0, t0, u0] = p(i);
      const [o1, t1, u1] = p(i + 1);
      const L = s - 0.28;
      const R = s + 0.28;
      g.quad(pt(w, L, o0, t0), pt(w, L, o1, t1), pt(w, R, o1, t1), pt(w, R, o0, t0), dark);
      g.quad(pt(w, L, o0, u0), pt(w, L, o1, u1), pt(w, L, o1, t1), pt(w, L, o0, t0), wall);
      g.quad(pt(w, R, o1, u1), pt(w, R, o0, u0), pt(w, R, o0, t0), pt(w, R, o1, t1), wall);
      g.quad(pt(w, R, o0, u0), pt(w, R, o1, u1), pt(w, L, o1, u1), pt(w, L, o0, u0), shade(wall, 0.6));
    }
  }
}

function ring(
  g: Geom,
  w: Wall,
  s: number,
  o: number,
  y: number,
  r0: number,
  r1: number,
  c: Rgb,
  n = 32,
): void {
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    const b = (2 * Math.PI * (i + 1)) / n;
    const p = (r: number, t: number) => pt(w, s + r * Math.cos(t), o, y + r * Math.sin(t));
    g.quad(p(r0, a), p(r1, a), p(r1, b), p(r0, b), c);
  }
}

/** A rose window of radius r: glass, a wide moulded rim, spokes and two rings of small circles. */
export function rose(
  G: LandmarkGeoms,
  w: Wall,
  s: number,
  o: number,
  y: number,
  r: number,
  look: Look,
  glass: Rgb,
): void {
  ring(G.main, w, s, o + 0.12, y, 0, 0.9 * r, glass);
  ring(G.main, w, s, o + 0.22, y, 0.88 * r, 1.08 * r, look.trim);
  ring(G.main, w, s, o + 0.3, y, 0.17 * r, 0.25 * r, look.trim, 16);
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI * i) / 6;
    const [u, v] = [Math.cos(a), Math.sin(a)];
    const b = 0.03 * r;
    const p = (rr: number, q: number) => pt(w, s + u * rr - v * q, o + 0.24, y + v * rr + u * q);
    G.main.quad(p(0.24 * r, -b), p(0.9 * r, -b), p(0.9 * r, b), p(0.24 * r, b), look.trim);
    const m = a + Math.PI / 12;
    ring(
      G.near,
      w,
      s + 0.68 * r * Math.cos(m),
      o + 0.26,
      y + 0.68 * r * Math.sin(m),
      0.1 * r,
      0.155 * r,
      look.trim,
      12,
    );
  }
}

/** A pointed niche with a standing figure (a plain draped shape) under a slim canopy. */
export function niche(
  G: LandmarkGeoms,
  w: Wall,
  s: number,
  o: number,
  y: number,
  ow: number,
  oh: number,
  look: Look,
  wall: Rgb,
): void {
  const g = G.main;
  const rise = 0.9 * ow;
  const spring = y + oh - rise;
  for (const [k, d, c] of [
    [1.24, 0.1, look.trim],
    [1, 0.16, shade(wall, 0.45)],
  ] as const) {
    const r = (ow / 2) * k;
    face(g, w, s - r, s + r, o + d, y, spring, c);
    for (let i = 0; i < 8; i++) {
      const a = -1 + i / 4;
      const b = a + 0.25;
      g.quad(
        pt(w, s + a * r, o + d, spring),
        pt(w, s + b * r, o + d, spring),
        pt(w, s + b * r, o + d, spring + rise * k * pointed(b)),
        pt(w, s + a * r, o + d, spring + rise * k * pointed(a)),
        c,
      );
    }
  }
  block(g, w, s - 0.4 * ow, s + 0.4 * ow, o + 0.55, y - 0.35, y, look.trim);
  const c = pt(w, s, o + 0.32, 0);
  const h = Math.min(0.72 * oh, 2.6);
  g.lathe(
    { x: c.x, z: c.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx },
    6,
    0.34 * h,
    0.26 * h,
    [
      [1, y],
      [0.72, y + 0.55 * h],
      [1.05, y + 0.76 * h],
      [0.4, y + 0.84 * h],
      [0.5, y + 0.93 * h],
      [0, y + h],
    ],
    shade(look.trim, 1.08),
  );
  pinnacle(g, w, s, o + 0.25, y + oh * 0.92, oh * 0.55, 0.13 * ow, look.trim);
}

/** A deep portal: receding orders, a carved field over the lintel, double doors; pointed under a steep gable,
 * or `round` (Romanesque) with a hood moulding and doors in the colour `door`. */
export function portal(
  G: LandmarkGeoms,
  w: Wall,
  s: number,
  o: number,
  y: number,
  ow: number,
  oh: number,
  look: Look,
  wall: Rgb,
  round = false,
  door: Rgb = [0.03, 0.04, 0.038],
): void {
  const g = G.main;
  const rise = (round ? 0.5 : 0.95) * ow;
  const curve = (t: number) => (round ? Math.sqrt(Math.max(0, 1 - t * t)) : pointed(t));
  const spring = y + oh - rise;
  const arch = (r: number, up: number, d: number, c: Rgb) => {
    face(g, w, s - r, s + r, d, y, spring, c);
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = -1 + (2 * i) / n;
      const b = -1 + (2 * (i + 1)) / n;
      g.quad(
        pt(w, s + a * r, d, spring),
        pt(w, s + b * r, d, spring),
        pt(w, s + b * r, d, spring + up * curve(b)),
        pt(w, s + a * r, d, spring + up * curve(a)),
        c,
      );
    }
  };
  // the steep gable behind the arch
  const gw = ow * 0.82;
  const top = y + oh + 0.62 * ow;
  if (!round) {
    g.tri(pt(w, s - gw, o + 0.1, spring), pt(w, s + gw, o + 0.1, spring), pt(w, s, o + 0.1, top), look.trim);
    g.tri(
      pt(w, s - gw * 0.86, o + 0.16, spring),
      pt(w, s + gw * 0.86, o + 0.16, spring),
      pt(w, s, o + 0.16, top - 0.2 * ow),
      wall,
    );
  } else arch((ow / 2) * 1.2, rise * 1.2, o + 0.18, shade(look.trim, 1.15));
  const orders = round ? 5 : 4;
  for (let i = 0; i < orders; i++) {
    const k = 1 - (round ? 0.085 : 0.1) * i;
    arch(
      (ow / 2) * k * 1.12,
      rise * k * 1.12,
      o + 0.24 + 0.05 * i,
      shade(i % 2 ? wall : look.trim, 1 - 0.16 * i),
    );
  }
  arch((ow / 2) * 0.7, rise * 0.7, o + 0.46, shade(wall, 0.5));
  // the doors under the lintel, a bronze-dark pair
  const dh = 0.62 * (spring - y) + 0.8;
  for (const e of [-1, 1])
    face(
      g,
      w,
      s + (e < 0 ? -0.62 : 0.06) * (ow / 2),
      s + (e < 0 ? -0.06 : 0.62) * (ow / 2),
      o + 0.52,
      y,
      y + dh,
      door,
    );
  block(G.near, w, s - 0.36 * ow, s + 0.36 * ow, o + 0.6, y + dh, y + dh + 0.35, look.trim);
}
