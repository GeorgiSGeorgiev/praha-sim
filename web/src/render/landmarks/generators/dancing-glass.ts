// The glass tower of the Dancing House: pinched at a waist, its skirt flaring out over the pavement on
// slanted legs, and the balcony between the two towers. The skirt is cut where it meets the round tower
// and the office block, so neither shows through the other (user 2026-12-23).
import { frame, rgb, shade } from '../geom';
import type { LandmarkGeoms } from './index';
import { pairs, prism, type Look } from './roofs';
import {
  backWall,
  cap,
  edge,
  GLASS,
  HEM_M,
  ring,
  STEEL,
  TAU,
  wound,
  type Dance,
  type Pt,
} from './dancing-kit';

/** Radius share at a height share (0 the skirt's hem, 1 the top). */
const WAIST = pairs([1.62, 0, 1.42, 0.09, 1.2, 0.2, 1.02, 0.32, 0.9, 0.45, 0.88, 0.55, 0.92, 0.72, 1.0, 1]);

function share(t: number): number {
  for (let i = 1; i < WAIST.length; i++) {
    const [s0, t0] = WAIST[i - 1]!;
    const [s1, t1] = WAIST[i]!;
    if (t <= t1) return s0 + ((s1 - s0) * (t - t0)) / (t1 - t0);
  }
  return 1;
}

/** The tower's axis and radius at a height share: the skirt leans out over the crossing. */
export function gingerAt(d: Dance, t: number): { x: number; z: number; r: number } {
  const lean = Math.max(0, 1 - t / 0.5) ** 2;
  return { x: d.ginger.x + 1.2 * lean, z: d.ginger.z - 0.8 * lean, r: (d.ginger.w / 2) * share(t) };
}

export function ginger(G: LandmarkGeoms, d: Dance, look: Look): void {
  const g = G.main;
  const { lm, fred } = d;
  const top = d.ginger.bodyTop ?? 34;
  const at = (t: number) => lm.ground + HEM_M + t * (top - HEM_M);
  const back = backWall(d) + 0.5;
  const n = 32;
  const m = 21; // three rows of panes a floor
  /** Point i of the ring at t, no further out than the round tower or the block behind it. */
  const q = (i: number, t: number, k = 0) => {
    const c = gingerAt(d, t);
    const a = (TAU * i) / n;
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    let r = c.r;
    const [fx, fz] = [fred.x - c.x, fred.z - c.z];
    const along = fx * ca + fz * sa;
    const off = Math.abs(fx * sa - fz * ca);
    const fr = (fred.w / 2) * 0.95;
    if (along > 0 && off < fr) r = Math.min(r, along - Math.sqrt(fr * fr - off * off));
    if (sa > 0) r = Math.min(r, (back - c.z) / sa);
    return ring(c.x, c.z, r + k, a, at(t));
  };
  const glass = rgb('#A9C2C6', '#A9C2C6');
  const slab = shade(look.wall, 0.92);
  for (let j = 0; j < m; j++) {
    const [t0, t1] = [j / m, (j + 1) / m];
    for (let i = 0; i < n; i++) {
      // the panes catch the sky differently; the floors show pale behind the glass
      const sky = 0.5 + 0.34 * (((i * 7 + j * 5) % 11) / 10);
      const c = j % 3 === 0 ? shade(slab, 0.62 + 0.12 * ((i + j) % 3)) : shade(glass, sky);
      g.quad(q(i + 1, t0), q(i, t0), q(i, t1), q(i + 1, t1), c);
      G.near.beam(q(i, t0, 0.04), q(i + 1, t0, 0.04), 0.06, STEEL);
      if (i % 2 === 0) (i % 4 ? G.near : g).beam(q(i, t0, 0.1), q(i, t1, 0.1), 0.11, STEEL);
    }
  }
  // the glass sheets and their posts run past the roof, which lies inside them
  const c1 = gingerAt(d, 1);
  const c0 = gingerAt(d, 0);
  for (let i = 0; i < n; i++) {
    const up = (v: { x: number; y: number; z: number }, h = 0.9) => ({ ...v, y: v.y + h });
    g.quad(q(i + 1, 1), q(i, 1), up(q(i, 1)), up(q(i + 1, 1)), shade(glass, 0.85));
    g.quad(q(i, 1, -0.08), q(i + 1, 1, -0.08), up(q(i + 1, 1)), up(q(i, 1)), shade(glass, 0.7));
    if (i % 2 === 0) G.near.beam(q(i, 1, 0.1), up(q(i, 1, 0.16), 1.5), 0.1, STEEL);
    g.tri({ x: c1.x, y: at(1), z: c1.z }, q(i + 1, 1), q(i, 1), look.roof);
    g.tri({ x: c0.x, y: at(0), z: c0.z }, q(i, 0), q(i + 1, 0), shade(look.wall, 0.45));
  }
  // the glazed lobby under it, set back at the wall, and the slanted concrete legs in pairs
  const y0 = d.ginger.y0;
  prism(g, frame(d.ginger.x, back - 1.4, 0), 16, 5, 5, y0 - 0.3, at(0), GLASS);
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI + 0.22 + (i * (Math.PI - 0.3)) / 7;
    const lean = (i % 2 ? 1 : -1) * 0.2;
    const foot = ring(c0.x, c0.z, 4.3 - 0.7 * (i % 2), a + lean, y0 - 0.3);
    const head = ring(c0.x, c0.z, 4.6, a, at(0) + 0.2);
    if (Math.hypot(foot.x - fred.x, foot.z - fred.z) < fred.w / 2 - 0.5) continue;
    g.beam(foot, head, 0.85, shade(look.wall, 0.96));
  }
}

/** The balcony between the towers, a white tray on two slanted struts (its plan as in the IPR model). */
export function balcony(G: LandmarkGeoms, d: Dance, look: Look): void {
  const g = G.main;
  const y = d.lm.ground + 17.6;
  const [f, n] = [d.fred, d.ginger];
  const plan: Pt[] = wound([
    [f.x + 4.4, f.z - 3.2],
    [f.x + 3.3, f.z - 7.6],
    [n.x - 1.9, n.z - 4.7],
    [n.x - 0.6, n.z - 2.2],
  ]);
  for (let i = 0; i < plan.length; i++) {
    const [a, b] = [plan[i]!, plan[(i + 1) % plan.length]!];
    const w = edge(a, b);
    const p = (s: number, o: number, h: number) => ({ x: w.ax + w.ux * s + w.nx * o, y: h, z: w.az + w.uz * s + w.nz * o }); // prettier-ignore
    g.quad(p(0, 0, y), p(w.L, 0, y), p(w.L, 0, y + 1.5), p(0, 0, y + 1.5), look.wall);
    g.quad(p(w.L, -0.15, y + 0.6), p(0, -0.15, y + 0.6), p(0, 0, y + 1.5), p(w.L, 0, y + 1.5), shade(look.wall, 0.9)); // prettier-ignore
    G.near.beam(p(0, -0.1, y + 1.8), p(w.L, -0.1, y + 1.8), 0.07, STEEL);
  }
  cap(g, plan, y + 0.6, shade(look.wall, 0.75));
  cap(g, plan, y, shade(look.wall, 0.8), true);
  const foot = gingerAt(d, 0.2);
  for (const [k, u] of [
    [0.25, 0.9],
    [0.8, 0.2],
  ] as const) {
    // prettier-ignore
    const a = { x: f.x + 3.3 + k * (n.x - 5.2 - f.x), y: y + 0.1, z: f.z - 7.2 + k * (n.z + 2.9 - f.z) };
    g.beam(a, { x: foot.x - 3.2 - u, y: y - 5.2, z: foot.z - 1.2 }, 0.5, look.wall);
  }
}
