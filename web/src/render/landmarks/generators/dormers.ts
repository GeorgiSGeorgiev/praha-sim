// Part type `dormers`: a row of dormers, roof windows or chimneys on the measured roof of the landmark's own
// building. Each sits on the roof at its place, whatever the slope, and runs back into it.
import { shade, type Rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import { fan } from './tiers';
import { block, face, pt, type Wall } from './wall';

type Sampler = (x: number, z: number) => number | null;

/** Height of the drawn roof over a point (the highest face), null beside the building. */
export function roofSampler(lm: Landmark): Sampler {
  const tris: number[][] = [];
  for (const p of lm.parts)
    if (p.type === 'body') for (const q of [p, ...(p.areas ?? [])]) tris.push(...(q.roofTris ?? []));
  return (x, z) => {
    let best: number | null = null;
    for (const t of tris) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t as [number, number, number, number, number, number, number, number, number]; // prettier-ignore
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = u * ay + v * by + (1 - u - v) * cy;
      if (best === null || y > best) best = y;
    }
    return best;
  };
}

export function dormers(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  if (p.x0 === undefined || p.z0 === undefined || p.x1 === undefined || p.z1 === undefined) return;
  const roof = roofSampler(lm);
  const [nx, nz] = [p.nx ?? 0, p.nz ?? 1];
  const n = p.count ?? 1;
  const [w, h] = [p.dw ?? 1.2, p.dh ?? 1.4];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const [x, z] = [p.x0 + (p.x1 - p.x0) * t, p.z0 + (p.z1 - p.z0) * t];
    const y = roof(x, z);
    if (y === null) continue;
    if (p.form === 'chimney') {
      const [d, top] = [p.dd ?? 0.8, y + h];
      const f = { x, z, fx: nx, fz: nz, rx: -nz, rz: nx };
      G.main.box(f, w, d, y - 2, top, look.wall);
      G.main.box(f, w + 0.24, d + 0.24, top - 0.3, top + 0.06, look.trim);
      continue;
    }
    // how far back until the roof reaches the dormer's top
    let back = 0.6;
    while (back < 5 && (roof(x - nx * back, z - nz * back) ?? 1e9) < y + h) back += 0.3;
    // wall frame through the dormer's front: s across, o outwards (the front stands at o = 0)
    const wall: Wall = { ax: x + nz * (w / 2), az: z - nx * (w / 2), ux: -nz, uz: nx, nx, nz, L: w };
    one(G, wall, p.form ?? 'gable', y, w, h, back, look);
  }
}

function one(
  G: LandmarkGeoms,
  wall: Wall,
  form: string,
  y: number,
  w: number,
  h: number,
  back: number,
  look: Look,
): void {
  const g = G.main;
  const m = w / 2;
  const at = (s: number, o: number, v: number) => pt(wall, s, o, v);
  const glass: Rgb = look.dark;
  const lo = y - 0.6;
  if (form === 'skylight') {
    // a pane lying just over the roof
    const a = at(0, 0, y + 0.12);
    const b = at(w, 0, y + 0.12);
    g.quad(a, b, at(w, -0.55 * back, y + 0.12 + 0.55 * h), at(0, -0.55 * back, y + 0.12 + 0.55 * h), glass);
    return;
  }
  if (form === 'eyebrow') {
    // a low arched window under a roof that swells over it
    const n = 8;
    const arc = (k: number): [number, number] => {
      const a = Math.PI * (1 - k / n);
      return [m + m * Math.cos(a), y - 0.1 + h * Math.sin(a)];
    };
    fan(G, wall, m, 0.0, y - 0.1, m, h, look.trim);
    fan(G, wall, m, 0.05, y, m * 0.78, h * 0.72, glass);
    for (let k = 0; k < n; k++) {
      const [s0, v0] = arc(k);
      const [s1, v1] = arc(k + 1);
      g.quad(at(s0, 0.15, v0), at(s1, 0.15, v1), at(s1, -back, v1), at(s0, -back, v0), look.roof);
    }
    return;
  }
  const eave = form === 'triangle' ? y : y + 0.62 * h;
  const top = y + h;
  const c = look.wall;
  if (form !== 'triangle') {
    block(
      g,
      { ...wall, ax: wall.ax - wall.nx * back, az: wall.az - wall.nz * back },
      0,
      w,
      back,
      lo,
      eave,
      c,
    );
    face(g, wall, 0.2 * w, 0.8 * w, 0.05, y + 0.08 * h, eave - 0.06 * h, glass);
    face(G.near, wall, m - 0.04, m + 0.04, 0.08, y + 0.08 * h, eave - 0.06 * h, look.trim);
  }
  g.tri(at(0, 0, eave), at(w, 0, eave), at(m, 0, top), c);
  if (form === 'triangle') {
    face(g, wall, 0, w, 0, lo, eave, c);
    g.tri(
      at(0.22 * w, 0.05, y + 0.08 * h),
      at(0.78 * w, 0.05, y + 0.08 * h),
      at(m, 0.05, y + 0.72 * h),
      glass,
    );
  }
  // the two slopes, a hand over the front
  const e = 0.12;
  g.quad(at(-e, e, eave - e), at(m, e, top + 0.05), at(m, -back, top + 0.05), at(-e, -back, eave - e), look.roof); // prettier-ignore
  g.quad(at(m, e, top + 0.05), at(w + e, e, eave - e), at(w + e, -back, eave - e), at(m, -back, top + 0.05), look.roof); // prettier-ignore
  g.quad(at(-e, e, eave - e - 0.1), at(m, e, top - 0.08), at(m, e, top + 0.05), at(-e, e, eave - e), shade(look.trim, 0.9)); // prettier-ignore
  g.quad(at(m, e, top - 0.08), at(w + e, e, eave - e - 0.1), at(w + e, e, eave - e), at(m, e, top + 0.05), shade(look.trim, 0.9)); // prettier-ignore
}
