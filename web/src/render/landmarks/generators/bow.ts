// A bowed bay standing in front of a composed wall (`bow`): a shallow curve of flat facets with window
// bays between pilasters, cornices running round it, a walk with piers on top and a columned doorway
// with oval windows at its foot; and iron balconies on brackets (`balconies`). First made for the
// Goethe-Institut; plain shapes of our own, no ornament or lettering is copied.
import { rgb, shade, type Rgb } from '../geom';
import type { LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import { GOLD, paintTiers } from './tiers';
import { block, column, face, pt, type Wall } from './wall';

const COPPER: Rgb = rgb('#6FA79A', '#6FA79A');
const BRONZE: Rgb = rgb('#7A5A30', '#7A5A30');
const IRON: Rgb = [0.03, 0.034, 0.036];
/** Width of a pilaster facet against a window facet. */
const SLIM = 0.32;

/** An upright ellipse on a wall, `rx` × `ry`, middle at (s, y). */
function oval(G: LandmarkGeoms, w: Wall, s: number, o: number, y: number, rx: number, ry: number, c: Rgb) {
  const n = 20;
  const at = (i: number) => {
    const a = (2 * Math.PI * i) / n;
    return pt(w, s + rx * Math.cos(a), o, y + ry * Math.sin(a));
  };
  for (let i = 0; i < n; i++) G.main.tri(pt(w, s, o, y), at(i), at(i + 1), c);
}

export function bow(G: LandmarkGeoms, p: LandmarkPart, w: Wall, y0: number, look: Look): void {
  const b = p.bow;
  if (!b) return;
  const g = G.main;
  const base = y0 - (p.base ?? 0);
  const top = base + b.top;
  const m = w.L / 2;
  const hw = b.w / 2;
  const R = (hw * hw + b.depth * b.depth) / (2 * b.depth);
  const A = Math.asin(Math.min(1, hw / R));
  const bays = b.bays ?? 3;
  // facets: a slim one at both ends and between the bays
  const parts = Array.from({ length: 2 * bays + 1 }, (_, i) => (i % 2 ? 1 : SLIM));
  const sum = parts.reduce((q, v) => q + v, 0);
  const cuts = [0];
  for (const v of parts) cuts.push(cuts[cuts.length - 1]! + v / sum);
  /** Point k of the curve, pushed out by `d`: along the wall and out of it. */
  const at = (k: number, d = 0): [number, number] => {
    const a = -A + 2 * A * cuts[k]!;
    return [m + (R + d) * Math.sin(a), Math.max(0, (R + d) * Math.cos(a) - (R - b.depth))];
  };
  const p3 = (k: number, d: number, y: number) => {
    const [s, o] = at(k, d);
    return pt(w, s, o, y);
  };
  const facet = (k: number): Wall => {
    const [a, c] = [p3(k, 0, 0), p3(k + 1, 0, 0)];
    const L = Math.hypot(c.x - a.x, c.z - a.z);
    const [ux, uz] = [(c.x - a.x) / L, (c.z - a.z) / L];
    const s = w.ux * w.nz - w.uz * w.nx > 0 ? 1 : -1;
    return { ax: a.x, az: a.z, ux, uz, nx: -uz * s, nz: ux * s, L };
  };
  const n = parts.length;
  /** A band round the bay: front, top and underside. */
  const band = (lo: number, hi: number, d: number, c: Rgb): void => {
    for (let k = 0; k < n; k++) {
      g.quad(p3(k, d, lo), p3(k + 1, d, lo), p3(k + 1, d, hi), p3(k, d, hi), c);
      g.quad(p3(k, d, hi), p3(k + 1, d, hi), p3(k + 1, 0, hi), p3(k, 0, hi), shade(c, 1.05));
      g.quad(p3(k, 0, lo), p3(k + 1, 0, lo), p3(k + 1, d, lo), p3(k, d, lo), shade(c, 0.75));
    }
  };
  const foot = base + (b.foot ?? 6.6);
  for (let k = 0; k < n; k++) {
    const f = facet(k);
    face(g, f, 0, f.L, 0, y0 - 0.5, top, look.wall);
    g.tri(pt(w, m, 0, top), p3(k, 0, top), p3(k + 1, 0, top), shade(look.trim, 0.8)); // the walk on top
    for (let y = base + 1.3; y < foot - 0.6; y += 0.6)
      face(G.near, f, 0, f.L, 0.03, y - 0.04, y + 0.03, shade(look.wall, 0.66));
    if (k % 2) paintTiers(G, f, base, p.bow!.tiers ?? [], look);
    else block(g, f, 0.06, f.L - 0.06, 0.13, foot + 0.05, top - 0.75, shade(look.wall, 1.05));
  }
  band(base - 0.5, base + 1.15, 0.12, shade(look.wall, 0.8));
  band(foot - 0.45, foot, 0.32, look.trim);
  band(top - 0.75, top - 0.4, 0.2, shade(look.trim, 0.9));
  band(top - 0.4, top + 0.02, 0.42, look.trim);
  // the walk on top: stone piers over the pilasters with an iron railing between them
  for (let k = 0; k < n; k++) {
    const [y1, y2] = [top + 0.35, top + 1.15];
    if (k % 2 === 0) {
      const f = facet(k);
      const back: Wall = { ...f, ax: f.ax - f.nx * 0.45, az: f.az - f.nz * 0.45 };
      block(g, back, -0.05, f.L + 0.05, 0.5, top, top + 1.5, look.trim);
      block(g, back, -0.15, f.L + 0.15, 0.6, top + 1.5, top + 1.72, shade(look.trim, 0.7));
      continue;
    }
    for (const y of [y1, y2]) g.beam(p3(k, -0.12, y), p3(k + 1, -0.12, y), 0.07, COPPER);
    const f = facet(k);
    for (let s = 0.2; s < f.L; s += 0.28)
      G.near.beam(pt(f, s, -0.12, top), pt(f, s, -0.12, y2), 0.045, COPPER);
  }
  if (b.door) door(G, w, m, b.depth, base, y0, facet, bays, look);
}

/** The doorway: two round columns under an entablature, a bronze door under a gilt fan, oval windows. */
function door(
  G: LandmarkGeoms,
  w: Wall,
  m: number,
  o: number,
  base: number,
  y0: number,
  facet: (k: number) => Wall,
  bays: number,
  look: Look,
): void {
  const g = G.main;
  const stone = shade(look.trim, 0.82);
  const mid = bays; // the facet in the middle (bays is odd)
  for (const k of [mid - 2, mid + 2]) {
    const f = facet(k);
    oval(G, f, f.L / 2, 0.06, base + 3.3, 0.82, 1.4, look.trim);
    oval(G, f, f.L / 2, 0.1, base + 3.3, 0.64, 1.2, IRON);
  }
  const wide: Wall = { ...w, ax: w.ax + w.nx * o, az: w.az + w.nz * o };
  block(g, wide, m - 1.05, m + 1.05, 0.08, y0 - 0.3, base + 4.7, stone);
  face(g, wide, m - 0.85, m + 0.85, 0.12, y0 + 0.25, base + 3.1, BRONZE);
  face(G.near, wide, m - 0.03, m + 0.03, 0.15, y0 + 0.25, base + 3.1, IRON);
  face(g, wide, m - 0.85, m + 0.85, 0.12, base + 3.25, base + 4.45, IRON);
  for (let i = 0; i <= 12; i++) {
    const a = (Math.PI * i) / 12;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    G.near.beam(
      pt(wide, m + 0.2 * c, 0.18, base + 3.32 + 0.2 * s),
      pt(wide, m + 0.78 * c, 0.18, base + 3.32 + 1.02 * s),
      0.055,
      GOLD,
    );
  }
  block(g, wide, m - 2, m + 2, 1.35, y0 - 0.4, y0 + 0.14, stone);
  for (const s of [m - 1.42, m + 1.42]) {
    const f: Wall = { ...wide, ax: wide.ax + w.nx * 0.45, az: wide.az + w.nz * 0.45 };
    block(g, f, s - 0.42, s + 0.42, 0.8, y0, y0 + 0.9, stone);
    column(g, f, s, 0.33, y0 + 0.9, base + 4.55, stone);
    block(G.near, f, s - 0.42, s + 0.42, 0.8, base + 4.45, base + 4.7, stone);
  }
  block(g, wide, m - 1.95, m + 1.95, 1.3, base + 4.7, base + 5.75, stone);
  block(g, wide, m - 2.3, m + 2.3, 1.65, base + 5.75, base + 6.1, shade(stone, 0.8));
  block(g, wide, m - 1.1, m + 1.1, 1.2, base + 6.1, base + 6.75, stone);
  for (const s of [m - 1.35, m + 1.35]) block(g, wide, s - 0.25, s + 0.25, 1.25, base + 6.1, base + 7, stone);
  // a line of gilt strokes where the name stands
  for (let i = 0; i < 14; i++) {
    const s = m - 1.45 + i * 0.223;
    face(G.near, wide, s - 0.06, s + 0.06, 1.33, base + 5.08, base + 5.4, GOLD);
  }
}

/** Balconies with a copper-green railing on stone brackets. */
export function balconies(G: LandmarkGeoms, p: LandmarkPart, w: Wall, y0: number, look: Look): void {
  const g = G.main;
  for (const [at, width, h, depth = 1.2, proud = 0] of p.balconies ?? []) {
    const y = y0 - (p.base ?? 0) + h;
    const s0 = Math.max(0.1, at * w.L - width / 2);
    const s1 = Math.min(w.L - 0.1, at * w.L + width / 2);
    const d = depth + proud;
    block(g, w, s0, s1, d, y - 0.28, y, shade(look.trim, 0.8));
    const m = Math.max(2, Math.round((s1 - s0) / 2.2));
    for (let i = 0; i <= m; i++) {
      const s = s0 + 0.3 + ((s1 - s0 - 0.6) * i) / m;
      block(g, w, s - 0.16, s + 0.16, d * 0.75, y - 0.8, y - 0.28, shade(look.trim, 0.72));
      block(g, w, s - 0.13, s + 0.13, proud + depth * 0.4, y - 1.4, y - 0.8, shade(look.trim, 0.68));
    }
    const rail = (sa: number, oa: number, sb: number, ob: number): void => {
      for (const k of [0.12, 1]) g.beam(pt(w, sa, oa, y + k), pt(w, sb, ob, y + k), 0.07, COPPER);
      const n = Math.max(1, Math.round(Math.hypot(sb - sa, ob - oa) / 0.26));
      for (let i = 0; i <= n; i++) {
        const [s, o] = [sa + ((sb - sa) * i) / n, oa + ((ob - oa) * i) / n];
        G.near.beam(pt(w, s, o, y), pt(w, s, o, y + 1), 0.04, COPPER);
      }
    };
    rail(s0 + 0.06, d - 0.06, s1 - 0.06, d - 0.06);
    rail(s0 + 0.06, proud, s0 + 0.06, d - 0.06);
    rail(s1 - 0.06, d - 0.06, s1 - 0.06, proud);
  }
}
