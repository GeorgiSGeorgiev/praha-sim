// Bands of a composed wall: a row of small arches under a cornice (Romanesque and Gothic revival), the
// same frieze climbing a gable, and a continuous ribbon window of functionalist fronts.
import { rgb, shade, type Rgb } from '../geom';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import type { Tier } from './tiers';
import { block, face, pt, type Wall } from './wall';

/** Little arches side by side under a moulding, `t.w` metres each (default 0.8). */
export function corbels(
  G: LandmarkGeoms,
  w: Wall,
  t: Tier,
  s0: number,
  s1: number,
  lo: number,
  hi: number,
  o: number,
  look: Look,
): void {
  const c = t.frame ? rgb(t.frame, '#b9aa8c') : look.trim;
  const n = Math.max(1, Math.round((s1 - s0) / (t.w ?? 0.8)));
  const k = (s1 - s0) / n;
  const h = hi - lo;
  block(G.main, w, s0, s1, o + 0.16, lo + 0.62 * h, hi, c);
  for (let i = 0; i <= n; i++) {
    const s = Math.min(Math.max(s0 + k * i, s0 + 0.12 * k), s1 - 0.12 * k);
    block(G.near, w, s - 0.12 * k, s + 0.12 * k, o + 0.16, lo, lo + 0.62 * h, c);
  }
  for (let i = 0; i < n; i++) {
    const s = s0 + k * (i + 0.5);
    face(G.near, w, s - 0.36 * k, s + 0.36 * k, o + 0.03, lo + 0.1 * h, lo + 0.34 * h, shade(c, 0.62), 0.28 * h); // prettier-ignore
  }
}

/** The frieze under the slopes of a gable: hanging stones every `step` metres along its outline. */
export function raking(
  G: LandmarkGeoms,
  w: Wall,
  m: number,
  d: number,
  top: number,
  pts: readonly [number, number][],
  step: number,
  c: Rgb,
): void {
  const high = (s: number): number => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i]!, pts[i + 1]!];
      if (a[0] <= s && s <= b[0] && b[0] > a[0]) return a[1] + ((b[1] - a[1]) * (s - a[0])) / (b[0] - a[0]);
    }
    return 0;
  };
  const half = Math.abs(pts[0]![0]);
  const n = Math.max(2, Math.round((2 * half) / step));
  for (let i = 0; i < n; i++) {
    const s = -half + (2 * half * (i + 0.5)) / n;
    const y = high(s);
    if (y < 1) continue;
    block(G.near, w, m + s - 0.2 * step, m + s + 0.2 * step, d + 0.2, top + y - 1.5 * step, top + y - 0.1, c);
  }
  // the moulding on the slope itself
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i]!, pts[i + 1]!];
    const p = (q: readonly [number, number], o: number, dy: number) =>
      pt(w, m + q[0], d + o, top + Math.max(0, q[1] - dy));
    G.main.quad(p(a, 0.3, 0.7), p(b, 0.3, 0.7), p(b, 0.3, 0), p(a, 0.3, 0), c);
    G.main.quad(p(a, 0.3, 0), p(b, 0.3, 0), p(b, 0, 0), p(a, 0, 0), shade(c, 1.05));
    G.main.quad(p(a, 0, 0.7), p(b, 0, 0.7), p(b, 0.3, 0.7), p(a, 0.3, 0.7), shade(c, 0.7));
  }
}

/** A window running along the whole wall, posts every `t.w` metres (default 1.3) and `panes[1]` rows. */
export function ribbon(
  G: LandmarkGeoms,
  w: Wall,
  t: Tier,
  s0: number,
  s1: number,
  lo: number,
  hi: number,
  o: number,
  look: Look,
): void {
  const y0 = lo + (t.sill ?? 0);
  const y1 = Math.min(hi, y0 + (t.h ?? hi - y0));
  const frame = t.frame ? rgb(t.frame, '#7d8a94') : look.trim;
  const glass = t.glass ? rgb(t.glass, '#22303a') : look.dark;
  face(G.main, w, s0, s1, o + 0.05, y0 - 0.12, y1 + 0.12, frame);
  face(G.main, w, s0 + 0.1, s1 - 0.1, o + 0.1, y0, y1, glass);
  const n = Math.max(1, Math.round((s1 - s0) / (t.w ?? 1.3)));
  for (let i = 1; i < n; i++) {
    const s = s0 + ((s1 - s0) * i) / n;
    const b = i % 3 === 0 ? 0.11 : 0.05;
    face(i % 3 === 0 ? G.main : G.near, w, s - b, s + b, o + 0.14, y0, y1, frame);
  }
  const rows = t.panes?.[1] ?? 3;
  for (let k = 1; k < rows; k++) {
    const y = y0 + ((y1 - y0) * k) / rows;
    face(G.near, w, s0 + 0.1, s1 - 0.1, o + 0.15, y - 0.045, y + 0.045, frame);
  }
}
