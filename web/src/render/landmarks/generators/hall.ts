// Hall generator (part type `hall`): a rectangular block with its roof (a nave, a station hall, an
// exhibition palace, a pavilion), an optional apse at the back and rows of windows on the long
// sides or a composed wall (`tiers`) on all four. The pipeline hides the generic massing inside the hall's rectangle.
import { frame, shade, shifted, type Geom } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { anyRoof, CAP_LIFT, pairs, type Look } from './roofs';
import { paintTiers } from './tiers';
import { towerWalls } from './tower';

const APSE_SIDES = 10; // segments of the half circle

/** Body top and roof top (absolute) of a hall. */
export function hallHeights(lm: Landmark, p: LandmarkPart): { body: number; top: number } {
  const g = lm.ground;
  const top = g + (p.roofTop ?? p.bodyTop ?? lm.height ?? 15);
  const body = p.bodyTop !== undefined ? g + p.bodyTop : g + 0.65 * (top - g);
  return { body: Math.max(body, p.y0 + 2), top: Math.max(top, body) };
}

function apse(g: Geom, lm: Landmark, p: LandmarkPart, body: number, look: Look): void {
  if (!p.apse) return;
  const [dia, topM] = p.apse;
  const r = dia / 2;
  const f = frame(p.x, p.z, p.az);
  const c = shifted(f, 0, -p.d / 2);
  const top = topM !== null && topM !== undefined ? lm.ground + topM : body + 0.4 * r;
  const at = (a: number, s: number, y: number) => {
    const u = Math.cos(a) * r * s;
    const v = -Math.sin(a) * r * s; // behind the back wall
    return { x: c.x + u * c.rx + v * c.fx, y, z: c.z + u * c.rz + v * c.fz };
  };
  const roofProf = pairs([1.04, body, 0.7, body + 0.55 * (top - body), 0, top]);
  for (let i = 0; i < APSE_SIDES; i++) {
    const a0 = (Math.PI * i) / APSE_SIDES;
    const a1 = (Math.PI * (i + 1)) / APSE_SIDES;
    g.quad(at(a0, 1, p.y0), at(a1, 1, p.y0), at(a1, 1, body), at(a0, 1, body), look.wall);
    for (let k = 0; k + 1 < roofProf.length; k++) {
      const [s0, y0] = roofProf[k]!;
      const [s1, y1] = roofProf[k + 1]!;
      if (s1 <= 1e-6) g.tri(at(a0, s0, y0), at(a1, s0, y0), at(0, 0, y1), look.roof);
      else g.quad(at(a0, s0, y0), at(a1, s0, y0), at(a1, s1, y1), at(a0, s1, y1), look.roof);
    }
  }
}

function windows(G: LandmarkGeoms, p: LandmarkPart, body: number, look: Look): void {
  if (!p.windows) return;
  const [rows, perSide, shape] = p.windows;
  const f = frame(p.x, p.z, p.az);
  const long = p.d >= p.w;
  const L = long ? p.d : p.w;
  const S = long ? p.w : p.d;
  const n = perSide > 0 ? perSide : Math.max(2, Math.round(L / 6));
  const h = body - p.y0;
  const rowH = h / Math.max(rows, 1);
  const ww = Math.min(0.5 * (L / n), 3);
  const arch = shape === 'arched' || shape === 'lancet' ? ww * (shape === 'lancet' ? 0.8 : 0.5) : 0;
  for (const side of [-1, 1]) {
    for (let r = 0; r < rows; r++) {
      const y0 = p.y0 + r * rowH + 0.25 * rowH;
      const y1 = p.y0 + r * rowH + 0.8 * rowH - arch;
      for (let i = 0; i < n; i++) {
        const t = -L / 2 + (L * (i + 0.5)) / n;
        // long sides: normal across the ridge axis
        if (long) G.near.panel(f, side * (S / 2 + 0.05), t, side, 0, ww, y0, y1, look.dark, arch);
        else G.near.panel(f, t, side * (S / 2 + 0.05), 0, side, ww, y0, y1, look.dark, arch);
      }
    }
  }
}

export function hall(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const f = frame(p.x, p.z, p.az);
  const { body, top } = hallHeights(lm, p);
  g.box(f, p.w, p.d, p.y0, body, look.wall);
  g.box(f, p.w * 1.01, p.d * 1.01, body - 0.5, body + CAP_LIFT, shade(look.trim, 0.95)); // eave band
  anyRoof(g, f, 4, p.w, p.d, body, top, p.roof, look.roof, look.wall);
  apse(g, lm, p, body, look);
  windows(G, p, body, look);
  if (p.tiers) for (const w of towerWalls(f, 4, p.w, p.d)) paintTiers(G, w, lm.ground, p.tiers, look);
}
