// The top of a tower whose four sides end in gables under a steep spire (roof `gabled-spire`): neo-Gothic
// and neo-Romanesque church towers. Two crossing roofs behind the gables, a slim octagonal spire through
// their middle with small dormers, optional pinnacles at the corners. Sizes come from the record
// (`gable_h_m`, `pin_h_m`, `spire_w_m`); the forms are our own.
import { shade, shifted, type Frame, type Geom, type Rgb } from '../geom';
import type { LandmarkPart } from '../types';
import { pairs, prism, type Look } from './roofs';

const GILT: Rgb = [0.74, 0.47, 0.09];

export function gabledSpire(g: Geom, f: Frame, p: LandmarkPart, y0: number, top: number, look: Look): void {
  const gh = p.extra?.gable_h_m ?? 0.7 * p.w;
  const pin = p.extra?.pin_h_m ?? 0;
  const sw = p.extra?.spire_w_m ?? 0.72 * Math.min(p.w, p.d);
  const at = (u: number, v: number, y: number) => ({
    x: f.x + u * f.rx + v * f.fx,
    y,
    z: f.z + u * f.rz + v * f.fz,
  });
  const [hw, hd] = [p.w / 2, p.d / 2];
  const mid = at(0, 0, y0 + gh);
  // corners counter-clockwise seen from above; each side: its two corners and the gable's apex
  const c: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  for (let i = 0; i < 4; i++) {
    const [a, b] = [c[i]!, c[(i + 1) % 4]!];
    const m: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const l = Math.hypot(...m);
    const out = (q: [number, number], o: number, y: number) =>
      at(q[0] + (m[0] / l) * o, q[1] + (m[1] / l) * o, y);
    const [A, B, M] = [out(a, 0, y0), out(b, 0, y0), out(m, 0, y0 + gh)];
    for (const [x, y, z, col] of [
      [B, A, M, look.wall],
      [A, mid, M, look.roof],
      [mid, B, M, look.roof],
    ] as const) {
      // wound to face up or outwards, whichever way the frame runs
      const n = (y.x - x.x) * (z.z - x.z) - (y.z - x.z) * (z.x - x.x);
      const side = (x.x + y.x + z.x) / 3 - f.x;
      const deep = (x.z + y.z + z.z) / 3 - f.z;
      const nx = (y.y - x.y) * (z.z - x.z) - (y.z - x.z) * (z.y - x.y);
      const nz = (y.x - x.x) * (z.y - x.y) - (y.y - x.y) * (z.x - x.x);
      const ok = col === look.wall ? nx * side + nz * deep > 0 : -n > 0;
      if (ok) g.tri(x, y, z, col);
      else g.tri(x, z, y, col);
    }
    const [ra, rb, rm] = [out(a, 0.12, y0), out(b, 0.12, y0), out(m, 0.12, y0 + gh + 0.1)];
    g.beam(ra, rm, 0.34, look.trim);
    g.beam(rb, rm, 0.34, look.trim);
    g.beam(rm, { ...rm, y: rm.y + 0.13 * gh + 0.4 }, 0.26, look.trim);
    if (pin > 0) {
      const q = shifted(f, a[0] * 0.93, a[1] * 0.93);
      const w = Math.max(0.7, 0.13 * p.w);
      prism(g, q, 4, w, w, y0 - 0.5, y0 + 0.45 * pin, look.wall);
      g.lathe(q, 4, w, w, pairs([1.25, y0 + 0.45 * pin, 0, y0 + pin]), look.trim);
    }
  }
  const h = top - y0;
  g.lathe(f, 8, sw, sw, pairs([1.04, y0, 0.94, y0 + 0.62 * gh, 0, top]), look.roof);
  // small dormers low on the spire, turned to the four sides
  const y = y0 + 0.4 * h;
  const r = (sw / 2) * 0.94 * (1 - (y - y0 - 0.62 * gh) / (h - 0.62 * gh));
  if (r > 0.5)
    for (const [u, v] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ] as const) {
      // prettier-ignore
      const q = shifted(f, u * r, v * r);
      prism(g, q, 4, 0.7, 0.7, y - 0.6, y + 0.8, shade(look.roof, 0.6));
      g.lathe(q, 4, 1, 1, pairs([1, y + 0.8, 0, y + 2]), look.trim);
    }
  g.lathe(f, 6, 0.6, 0.6, pairs([0, top - 0.9, 1, top - 0.5, 0, top]), GILT);
}
