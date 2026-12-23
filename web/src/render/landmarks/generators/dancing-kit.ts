// Pieces of the Dancing House shared by its towers and its office block: colours, prisms over a drawn
// outline, the framed windows and the waving grooves of the plaster.
import * as THREE from 'three';
import { shade, type Geom, type Rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { block, face, outward, type Wall } from './wall';

export const GLASS: Rgb = [0.05, 0.085, 0.095];
export const FRAME: Rgb = [0.13, 0.155, 0.18];
export const STEEL: Rgb = [0.4, 0.42, 0.43];
export const TAU = 2 * Math.PI;
/** The open ground floor under the block, and the hems of the two towers over the pavement. */
export const OPEN_M = 4.6;
export const HEM_M = 6;
/** Windows: the first row, the step between rows. */
export const ROW0_M = 5.5;
export const STEP_M = 3.72;

export type Pt = [number, number];

export const ring = (x: number, z: number, r: number, a: number, y: number) => ({
  x: x + r * Math.cos(a),
  y,
  z: z + r * Math.sin(a),
});

const area2 = (p: readonly Pt[]): number =>
  p.reduce((s, [x, z], i) => s + x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * z, 0);

/** The outline so that (-dz, dx) of every edge points outwards. */
export const wound = (p: Pt[]): Pt[] => (area2(p) < 0 ? p : [...p].reverse());

/** A flat cap over an outline, seen from above or from below. */
export function cap(g: Geom, p: readonly Pt[], y: number, col: Rgb, down = false): void {
  const v = p.map(([x, z]) => new THREE.Vector2(x, z));
  for (const t of THREE.ShapeUtils.triangulateShape(v, [])) {
    const [a, b, c] = t.map((i) => ({ x: p[i!]![0], y, z: p[i!]![1] })) as [
      THREE.Vector3Like,
      THREE.Vector3Like,
      THREE.Vector3Like,
    ];
    const up = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0;
    if (up !== down) g.tri(a, b, c, col);
    else g.tri(a, c, b, col);
  }
}

/** Every edge of an outline moved inwards by its own distance. */
export function inset(p: readonly Pt[], d: readonly number[]): Pt[] {
  const n = p.length;
  const line = (i: number) => {
    const [a, b] = [p[i]!, p[(i + 1) % n]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return { x: a[0] + uz * d[i]!, z: a[1] - ux * d[i]!, ux, uz };
  };
  return p.map((q, i) => {
    const [l, m] = [line((i + n - 1) % n), line(i)];
    const det = l.ux * m.uz - l.uz * m.ux;
    if (Math.abs(det) < 0.05) return [m.x, m.z];
    const s = ((m.x - l.x) * m.uz - (m.z - l.z) * m.ux) / det;
    const at: Pt = [l.x + s * l.ux, l.z + s * l.uz];
    return Math.hypot(at[0] - q[0], at[1] - q[1]) > 6 ? [m.x, m.z] : at;
  });
}

/** The frame of the edge a-b of a wound outline, facing outwards. */
export function edge(a: Pt, b: Pt): Wall {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ux, uz] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  return { ax: a[0], az: a[1], ux, uz, nx: -uz, nz: ux, L };
}

/** The wall frame of a window `w` wide on a round tower at angle `a`. */
export function chord(p: { x: number; z: number }, r: number, a: number, w: number): Wall {
  const [nx, nz] = [Math.cos(a), Math.sin(a)];
  const [ux, uz] = [nz, -nx];
  return { ax: p.x + r * nx - (w / 2) * ux, az: p.z + r * nz - (w / 2) * uz, ux, uz, nx, nz, L: w };
}

/** A window in a frame standing out of the wall. */
export function boxWindow(G: LandmarkGeoms, w: Wall, s: number, y0: number, d: number): void {
  const [hw, h] = [0.85, 2.35];
  outward(G, w, () => {
    block(G.main, w, s - hw, s + hw, d, y0, y0 + h, FRAME);
    face(G.main, w, s - hw + 0.22, s + hw - 0.22, d + 0.03, y0 + 0.22, y0 + h - 0.22, GLASS);
    face(G.near, w, s - 0.05, s + 0.05, d + 0.06, y0 + 0.22, y0 + h - 0.22, FRAME);
    face(G.near, w, s - hw + 0.22, s + hw - 0.22, d + 0.06, y0 + 1.72, y0 + 1.8, FRAME);
  });
}

/** One groove of the plaster along a stretch of wall, waving from height ya to yb. */
export function groove(g: Geom, w: Wall, ya: number, yb: number, wall: Rgb): void {
  const at = (s: number, y: number) => ({
    x: w.ax + w.ux * s + w.nx * 0.025,
    y,
    z: w.az + w.uz * s + w.nz * 0.025,
  });
  const c = shade(wall, 0.62);
  if (-w.uz * w.nx + w.ux * w.nz > 0) g.quad(at(0, ya), at(w.L, yb), at(w.L, yb + 0.09), at(0, ya + 0.09), c);
  else g.quad(at(w.L, yb), at(0, ya), at(0, ya + 0.09), at(w.L, yb + 0.09), c);
}

export interface Dance {
  lm: Landmark;
  fred: LandmarkPart;
  ginger: LandmarkPart;
  outline: Pt[];
}

/** The street wall of the block behind the glass tower (z of the outline there). */
export function backWall(d: Dance): number {
  const near = d.outline.filter(([x]) => Math.abs(x - d.ginger.x) < 8.5).map(([, z]) => z);
  return near.length ? Math.min(...near) : d.ginger.z + 3;
}
