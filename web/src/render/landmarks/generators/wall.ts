// Wall helpers of the facade generator: a frame along a wall line (s along, o outwards, y up), flat
// faces with arched tops, blocks standing out of the wall, round shafts, and the risalit depth.
import { shade, type Geom, type Rgb } from '../geom';
import type { LandmarkPart } from '../types';

/** Wall frame: s along the wall from its start, o outwards, y up. */
export interface Wall {
  ax: number;
  az: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  L: number;
}

/** Runs `draw` with the flat pieces turned so that they face outwards whichever way the wall runs. */
export function outward(g: { main: Geom; near: Geom; far: Geom }, w: Wall, draw: () => void): void {
  const was = g.main.mirror;
  g.main.mirror = g.near.mirror = g.far.mirror = -w.uz * w.nx + w.ux * w.nz < 0;
  draw();
  g.main.mirror = g.near.mirror = g.far.mirror = was;
}

export const pt = (w: Wall, s: number, o: number, y: number) => ({
  x: w.ax + s * w.ux + o * w.nx,
  y,
  z: w.az + s * w.uz + o * w.nz,
});

/** A flat rectangle facing out at offset o, from s0 to s1 and y0 to y1 (arch raises the middle of the top). */
export function face(
  g: Geom,
  w: Wall,
  s0: number,
  s1: number,
  o: number,
  y0: number,
  y1: number,
  c: Rgb,
  arch = 0,
): void {
  g.quad(pt(w, s0, o, y0), pt(w, s1, o, y0), pt(w, s1, o, y1), pt(w, s0, o, y1), c);
  if (arch > 0) {
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a0 = (Math.PI * i) / n;
      const a1 = (Math.PI * (i + 1)) / n;
      const r = (s1 - s0) / 2;
      const m = (s0 + s1) / 2;
      g.tri(
        pt(w, m, o, y1),
        pt(w, m + r * Math.cos(a0), o, y1 + arch * Math.sin(a0)),
        pt(w, m + r * Math.cos(a1), o, y1 + arch * Math.sin(a1)),
        c,
      );
    }
  }
}

/** A box standing out of the wall: along s0..s1, depth 0..d outwards, y0..y1 (front, sides, top). */
export function block(
  g: Geom,
  w: Wall,
  s0: number,
  s1: number,
  d: number,
  y0: number,
  y1: number,
  c: Rgb,
): void {
  face(g, w, s0, s1, d, y0, y1, c);
  g.quad(pt(w, s0, 0, y0), pt(w, s0, d, y0), pt(w, s0, d, y1), pt(w, s0, 0, y1), shade(c, 0.9));
  g.quad(pt(w, s1, d, y0), pt(w, s1, 0, y0), pt(w, s1, 0, y1), pt(w, s1, d, y1), shade(c, 0.9));
  g.quad(pt(w, s0, 0, y1), pt(w, s0, d, y1), pt(w, s1, d, y1), pt(w, s1, 0, y1), shade(c, 1.05));
  g.quad(pt(w, s0, d, y0), pt(w, s0, 0, y0), pt(w, s1, 0, y0), pt(w, s1, d, y0), shade(c, 0.8));
}

/** A round shaft (column) standing in front of the wall at s, radius r, y0..y1. */
export function column(g: Geom, w: Wall, s: number, r: number, y0: number, y1: number, c: Rgb): void {
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a0 = (2 * Math.PI * i) / n;
    const a1 = (2 * Math.PI * (i + 1)) / n;
    const p = (a: number, y: number) => pt(w, s + r * Math.cos(a), r * 1.05 + r * Math.sin(a), y);
    g.quad(p(a1, y0), p(a0, y0), p(a0, y1), p(a1, y1), c);
    g.tri(p(0, y1), p(a1, y1), p(a0, y1), shade(c, 1.05));
  }
}

/** Projection depth of the wall at position s (risalits stand out). */
export function proudAt(p: LandmarkPart, w: Wall, s: number): number {
  const r = p.risalit;
  if (!r) return 0;
  const half = (r.w ?? w.L / 4) / 2;
  const d = r.protrude ?? 0.8;
  const at = r.at ?? 'centre';
  const inCentre = Math.abs(s - w.L / 2) <= half;
  const inEnds = s <= 2 * half || s >= w.L - 2 * half;
  return (at === 'centre' || at === 'both') && inCentre
    ? d
    : (at === 'ends' || at === 'both') && inEnds
      ? d
      : 0;
}
