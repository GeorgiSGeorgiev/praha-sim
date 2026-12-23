// Gilding of a big roof (part type `crest`): a railing round its flat top and rows of small gilt
// lozenges on its steep sides. The places come from the measured roof faces (pipeline
// landmarks/fronts.py), so they lie on the roof that is drawn.
import { rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { GOLD } from './tiers';

const RAIL_H = 1.5;
const POST_M = 1.1;

export function crest(G: LandmarkGeoms, _lm: Landmark, p: LandmarkPart): void {
  const c = p.colours?.trim ? rgb(p.colours.trim, '#c9a227') : GOLD;
  for (const line of p.lines ?? [])
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az, ay] = line[i]!;
      const [bx, bz, by] = line[i + 1]!;
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const at = (t: number, h: number) => ({
        x: ax + (bx - ax) * t,
        y: ay + (by - ay) * t + h,
        z: az + (bz - az) * t,
      });
      G.main.beam(at(0, 0.1), at(1, 0.1), 0.22, c);
      G.main.beam(at(0, RAIL_H * 0.75), at(1, RAIL_H * 0.75), 0.14, c);
      const n = Math.max(1, Math.round(L / POST_M));
      for (let k = 0; k <= n; k++) {
        G.main.beam(at(k / n, 0), at(k / n, k % 3 ? RAIL_H : RAIL_H * 1.35), k % 3 ? 0.09 : 0.2, c);
        if (k < n) G.near.beam(at(k / n, 0.1), at((k + 1) / n, RAIL_H * 0.75), 0.06, c);
      }
    }
  for (const [x, z, y, nx, ny, nz] of (p.studs ?? []) as [number, number, number, number, number, number][]) {
    // two axes in the roof plane: along the eave, and up the slope
    const l = Math.hypot(nx, nz) || 1;
    const [ex, ez] = [-nz / l, nx / l];
    const [ux, uy, uz] = [-ny * ez, nx * ez - nz * ex, ny * ex];
    const s = uy < 0 ? -1 : 1;
    const q = (a: number, b: number, o: number) => ({
      x: x + ex * a + ux * s * b + nx * o,
      y: y + uy * s * b + ny * o,
      z: z + ez * a + uz * s * b + nz * o,
    });
    G.main.quad(q(0, -0.62, 0.12), q(0.4, 0, 0.12), q(0, 0.62, 0.12), q(-0.4, 0, 0.12), c);
  }
}
