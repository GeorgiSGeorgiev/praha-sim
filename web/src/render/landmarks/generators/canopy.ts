// A canopy over an entrance: a glazed marquee on brackets and two posts, straight (a station front) or
// bowed (the Municipal House). Own plain shapes; sizes are estimates read off how it looks.
import { shade, type Rgb } from '../geom';
import type { LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { pt, type Wall } from './wall';

const STEEL: Rgb = [0.16, 0.27, 0.2];
const PANE: Rgb = [0.42, 0.52, 0.5];

export function canopy(G: LandmarkGeoms, p: LandmarkPart, w: Wall, y0: number): void {
  const c = p.canopy;
  if (!c) return;
  const half = Math.min(c.w ?? w.L / 2, w.L) / 2;
  const depth = c.depth ?? 3;
  const y = y0 + (c.y ?? 5);
  const m = w.L / 2;
  const n = c.round ? 12 : Math.max(4, Math.round((2 * half) / 1.6));
  // the outer edge: a half ellipse, or a straight line
  const edge = (i: number): [number, number] => {
    const u = -1 + (2 * i) / n;
    return [m + half * u, c.round ? depth * Math.sqrt(Math.max(0, 1 - 0.85 * u * u)) : depth];
  };
  const rise = c.round ? 0.9 : 0.5; // the panes climb to the wall
  const g = G.main;
  for (let i = 0; i < n; i++) {
    const [s0, d0] = edge(i);
    const [s1, d1] = edge(i + 1);
    const a = pt(w, s0, d0, y);
    const b = pt(w, s1, d1, y);
    const e = pt(w, s1, 0.05, y + rise);
    const f = pt(w, s0, 0.05, y + rise);
    g.quad(a, b, e, f, PANE);
    g.quad(f, e, b, a, shade(PANE, 0.55)); // seen from below
    // the valance
    const a1 = pt(w, s0, d0, y - 0.55);
    const b1 = pt(w, s1, d1, y - 0.55);
    g.quad(a1, b1, b, a, STEEL);
    g.quad(a, b, b1, a1, shade(STEEL, 0.7));
    G.near.beam(a, f, 0.1, STEEL);
  }
  for (const i of [0, n]) {
    const [s, d] = edge(i);
    g.tri(pt(w, s, 0.05, y - 0.55), pt(w, s, d, y - 0.55), pt(w, s, 0.05, y + rise), STEEL);
    g.tri(pt(w, s, d, y - 0.55), pt(w, s, 0.05, y - 0.55), pt(w, s, 0.05, y + rise), STEEL);
  }
  if (c.hung) {
    // an iron marquee on scrolled brackets, without posts
    const n = Math.max(2, Math.round((2 * half) / 4));
    for (let i = 0; i <= n; i++) {
      const s = m - half + 0.2 + ((2 * half - 0.4) * i) / n;
      g.beam(pt(w, s, 0.1, y - 1.9), pt(w, s, depth * 0.8, y - 0.5), 0.2, STEEL);
      g.beam(pt(w, s, 0.1, y - 0.6), pt(w, s, 0.1, y - 1.9), 0.2, STEEL);
    }
    return;
  }
  const k = c.round ? 0.62 : 0.94;
  for (const u of [-k, k]) {
    const d = (c.round ? depth * Math.sqrt(1 - 0.85 * u * u) : depth) - 0.25;
    g.beam(pt(w, m + half * u, d, y0), pt(w, m + half * u, d, y - 0.4), 0.3, STEEL);
  }
}
