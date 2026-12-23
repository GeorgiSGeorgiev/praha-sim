// Gothic buttress strips ending in pinnacles on a composed wall (`pinnacles`), and a gilt star on a ball
// and rod over a porch (`star`): the Maisel Synagogue. Own plain shapes in proportions read off photos.
import { shade } from '../geom';
import type { LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { pairs, type Look } from './roofs';
import { GOLD } from './tiers';
import { pt, type Wall } from './wall';

export function pinnacles(G: LandmarkGeoms, p: LandmarkPart, w: Wall, y0: number, look: Look): void {
  const g = G.main;
  const base = y0 - (p.base ?? 0);
  const turn = { fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx };
  for (const [at, from, shoulder, tip, width] of p.pinnacles ?? []) {
    const q = pt(w, at * w.L, 0.12, 0);
    const f = { x: q.x, z: q.z, ...turn };
    const [a, b, c] = [base + from, base + shoulder, base + tip];
    const h = c - b;
    g.box(f, width, width, a, b, look.trim);
    // small gables on its four sides, then the spire with its crockets and a bud
    g.box(f, width * 1.18, width * 1.18, b - 0.12, b + 0.05, shade(look.trim, 0.85));
    g.lathe(f, 4, width, width, [[1, b], [0.82, b + 0.12 * h], [0.62, b + 0.18 * h], [0.1, b + 0.9 * h]], look.trim); // prettier-ignore
    for (const t of [0.3, 0.48, 0.66]) {
      const s = 0.62 - (0.52 * (t - 0.18)) / 0.72 + 0.22;
      g.lathe(f, 4, width * s, width * s, pairs([0.6, b + (t - 0.05) * h, 1, b + t * h, 0.6, b + (t + 0.05) * h]), shade(look.trim, 1.08)); // prettier-ignore
    }
    g.lathe(f, 6, width * 0.5, width * 0.5, pairs([0.3, b + 0.86 * h, 1, b + 0.93 * h, 0, c]), look.trim); // prettier-ignore
  }
  if (!p.star) return;
  const [at, back, foot, r, rays] = p.star;
  const y = base + foot;
  const q = pt(w, at * w.L, -back, 0);
  const f = { x: q.x, z: q.z, ...turn };
  g.beam(pt(w, at * w.L, -back, y - 0.4), pt(w, at * w.L, -back, y + 3 * r), 0.08, GOLD);
  g.lathe(f, 10, r, r, pairs([0.2, y, 1, y + 0.35 * r, 1, y + 0.65 * r, 0.2, y + r]), GOLD);
  const cy = y + 2.4 * r;
  if (rays) {
    // a gilt cloud with rays instead of the star
    g.lathe(f, 10, 1.5 * r, 1.5 * r, pairs([0.1, cy - 0.7 * r, 0.8, cy - 0.45 * r, 1, cy, 0.8, cy + 0.45 * r, 0.1, cy + 0.7 * r]), GOLD); // prettier-ignore
    for (let k = 0; k < rays; k++) {
      const a = (2 * Math.PI * k) / rays;
      const l = k % 2 ? 1.25 : 1.6;
      g.beam(
        { ...f, y: cy },
        pt(w, at * w.L + l * r * Math.sin(a), -back, cy + l * r * Math.cos(a)),
        0.1,
        GOLD,
      );
    }
    return;
  }
  const corner = (k: number) =>
    pt(w, at * w.L + r * Math.sin((Math.PI * k) / 3), -back, cy + r * Math.cos((Math.PI * k) / 3));
  for (let k = 0; k < 6; k++) g.beam(corner(k), corner(k + 2), 0.09, GOLD);
}
