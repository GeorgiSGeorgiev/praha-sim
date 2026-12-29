// What stands about in the yard of a technical works: containers, parked lorries, a loading crane, lamps, fences.
import { frame, rgb, shade, shifted, type Rgb } from '../geom';
import type { Works } from '../types';
import type { LandmarkGeoms } from './index';

const DARK: Rgb = [0.03, 0.032, 0.035];
const GREY: Rgb = [0.3, 0.31, 0.31];
const GLASS: Rgb = [0.05, 0.075, 0.09];

export function goods(G: LandmarkGeoms, w: Works): void {
  const g = G.main;
  for (const q of w.containers ?? []) {
    const f = frame(q.at[0], q.at[1], q.az);
    const c = rgb(q.colour, '#3F7FB4');
    const l = q.l ?? 6.06;
    const h = q.open ? 1.7 : 2.6;
    g.box(f, 2.44, l, q.y - 0.2, q.y + h, c);
    // an open one is dark inside
    if (q.open) g.box(f, 2.2, l - 0.25, q.y + h, q.y + h + 0.02, DARK);
    else g.box(f, 2.2, l - 0.25, q.y + h, q.y + h + 0.02, shade(c, 1.12));
    for (let s = -l / 2 + 0.6; s < l / 2; s += 1.2)
      G.near.box(shifted(f, 0, s), 2.52, 0.12, q.y + 0.1, q.y + h - 0.05, shade(c, 0.78));
  }
  for (const q of w.trucks ?? []) {
    const f = frame(q.at[0], q.at[1], q.az);
    const c = rgb(q.colour, '#3F7FB4');
    g.box(f, 1.1, 8.2, q.y + 0.65, q.y + 1.05, DARK);
    g.box(shifted(f, 0, 3.0), 2.45, 2.1, q.y + 0.75, q.y + 3.0, rgb('#E4E6E6', '#E4E6E6'));
    g.panel(shifted(f, 0, 3.0), 0, 1.07, 0, 1, 2.2, q.y + 1.75, q.y + 2.7, GLASS);
    g.box(shifted(f, 0, -1.2), 2.45, 5.9, q.y + 1.05, q.y + 2.7, c);
    for (const v of [2.9, -1.6, -3.1])
      for (const u of [-1.02, 1.02]) g.box(shifted(f, u, v), 0.36, 1.0, q.y, q.y + 1.0, DARK);
  }
  for (const q of w.cranes ?? []) {
    const c = rgb(q.colour, '#C8452E');
    const f = frame(q.at[0], q.at[1], 0);
    g.box(f, 1.3, 1.3, q.y - 0.3, q.y + 0.6, GREY);
    const top = { x: q.at[0], y: q.y + 3.2, z: q.at[1] };
    const p = (v: [number, number, number]) => ({ x: v[0], y: v[2], z: v[1] });
    g.beam({ x: top.x, y: q.y + 0.4, z: top.z }, top, 0.55, c);
    g.beam(top, p(q.elbow), 0.42, c);
    g.beam(p(q.elbow), p(q.tip), 0.3, c);
    const t = p(q.tip);
    g.beam(t, { x: t.x, y: t.y - 1.2, z: t.z }, 0.12, DARK);
    g.box(frame(t.x, t.z, 0), 0.9, 0.9, t.y - 2.0, t.y - 1.2, DARK);
  }
  for (const q of w.lamps ?? []) {
    const h = q.h ?? 8;
    const [x, z] = q.at;
    G.near.beam({ x, y: q.y - 0.3, z }, { x, y: q.y + h, z }, 0.13, GREY);
    G.near.beam({ x, y: q.y + h, z }, { x, y: q.y + h + 0.25, z: z - 1.4 }, 0.1, GREY);
    G.near.box(frame(x, z - 1.6, 0), 0.32, 0.7, q.y + h + 0.17, q.y + h + 0.32, [0.6, 0.6, 0.55]);
  }
  for (const q of w.fences ?? []) {
    const h = q.h ?? 2;
    q.line.forEach(([x, z, y], i) => {
      const a = { x: x!, y: y!, z: z! };
      G.near.beam({ ...a, y: a.y - 0.3 }, { ...a, y: a.y + h }, 0.07, GREY);
      const n = q.line[i + 1];
      if (!n) return;
      const b = { x: n[0]!, y: n[2]!, z: n[1]! };
      // a mesh is mostly air: a few wires stand for it
      for (const k of [0.1, 0.4, 0.7, 1])
        G.near.beam({ ...a, y: a.y + k * h }, { ...b, y: b.y + k * h }, 0.03, GREY);
    });
  }
}
