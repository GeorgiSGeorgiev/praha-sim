// The crown of an Art Nouveau corner front (`crown`): an attic over the middle with an arched gable whose
// body runs back into the roof (no thin panel standing in the air), copper figures at its feet, a gilt
// sun on top, brick chimneys behind and scrolled stones at the corners. Own plain shapes.
import { rgb, shade, type Rgb } from '../geom';
import type { LandmarkPart } from '../types';
import { gableOutline } from './facade-crown';
import type { LandmarkGeoms } from './index';
import { pairs, type Look } from './roofs';
import { statueFigure } from './statue';
import { fan, GLASS, GOLD } from './tiers';
import { block, face, pt, type Wall } from './wall';

const COPPER: Rgb = rgb('#4F7F74', '#4F7F74');
const BRICK: Rgb = rgb('#6B4234', '#6B4234');
const DARK: Rgb = [0.03, 0.035, 0.035];

export function crown(G: LandmarkGeoms, p: LandmarkPart, w: Wall, top: number, look: Look): void {
  const c = p.crown;
  if (!c) return;
  const g = G.main;
  const m = w.L / 2;
  const front = c.proud ?? 0.4;
  const back = -(c.back ?? 6);
  const y = top + (c.attic ?? 2);
  const [s0, s1] = [m - c.w / 2, m + c.w / 2];
  /** A box from `back` to `front` across the wall line. */
  const deep: Wall = { ...w, ax: w.ax + w.nx * back, az: w.az + w.nz * back };
  block(g, deep, s0, s1, front - back, top - 0.4, y, look.wall);
  block(g, deep, s0 - 0.2, s1 + 0.2, front - back + 0.3, y, y + 0.32, look.trim);
  block(g, w, s0 + 1.6, s1 - 1.6, front + 0.12, top + 0.5, y - 0.35, shade(look.trim, 0.95));
  // the gable: its outline drawn through to the roof
  const pts = gableOutline('arch', c.w * 0.92, c.h, 0);
  const at = (i: number, o: number) => pt(w, m + pts[i]![0], o, y + 0.32 + pts[i]![1]);
  for (let i = 0; i + 1 < pts.length; i++) {
    g.tri(pt(w, m, front, y + 0.32), at(i + 1, front), at(i, front), look.wall);
    g.tri(pt(w, m, back, y + 0.32), at(i, back), at(i + 1, back), look.wall);
    g.quad(at(i, front), at(i + 1, front), at(i + 1, back), at(i, back), look.roof);
    // a moulding along the arch, a hand proud of the field
    const out = (j: number, k: number, o: number) => pt(w, m + pts[j]![0] * k, o, y + 0.32 + pts[j]![1] * k);
    g.quad(out(i + 1, 1.05, front + 0.2), out(i, 1.05, front + 0.2), out(i, 0.93, front + 0.2), out(i + 1, 0.93, front + 0.2), look.trim); // prettier-ignore
    g.quad(out(i, 1.05, front + 0.2), out(i + 1, 1.05, front + 0.2), out(i + 1, 1.05, back), out(i, 1.05, back), shade(look.trim, 0.9)); // prettier-ignore
    g.quad(out(i + 1, 0.93, front + 0.2), out(i, 0.93, front + 0.2), out(i, 0.93, front), out(i + 1, 0.93, front), shade(look.trim, 0.8)); // prettier-ignore
  }
  // the window in three parts under one arch
  const wy = y + 0.5;
  const wh = c.h * 0.62;
  const r = wh * 1.05;
  fan(G, w, m, front + 0.06, wy, r + 0.2, wh + 0.2, look.trim);
  fan(G, w, m, front + 0.1, wy, r, wh, GLASS);
  for (const s of [-1, 1])
    block(
      g,
      w,
      m + s * r * 0.42 - 0.13,
      m + s * r * 0.42 + 0.13,
      front + 0.16,
      wy,
      wy + wh * 0.93,
      look.trim,
    );
  face(G.near, w, m - r * 0.4, m + r * 0.4, front + 0.14, wy + wh * 0.6, wy + wh * 0.66, look.trim);
  if (c.figure)
    for (const s of [-1, 1]) {
      const q = pt(w, m + s * (c.w / 2 - 0.35), front - 0.5, 0);
      const f = { x: q.x, z: q.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx };
      statueFigure(g, f, 'standing', y + 0.32, c.figure, { ...look, roof: COPPER });
    }
  if (c.sun) {
    const [r0, cy] = [c.sun, y + 0.32 + c.h + c.sun * 0.55];
    const o = front - 0.1;
    const f = pt(w, m, o, cy);
    for (let i = 0; i < 18; i++) {
      const a = (2 * Math.PI * i) / 18;
      const [cs, sn] = [Math.cos(a), Math.sin(a)];
      const len = i % 2 ? 1.9 : 1.55;
      g.beam(f, pt(w, m + r0 * len * cs, o, cy + r0 * len * sn), 0.1, GOLD);
    }
    const turn = { x: f.x, z: f.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx };
    g.lathe(turn, 14, 2 * r0, 1, pairs([0.05, cy - r0, 0.7, cy - 0.7 * r0, 1, cy, 0.7, cy + 0.7 * r0, 0, cy + r0]), GOLD); // prettier-ignore
  }
  for (const s of c.chimneys ? [-1, 1] : []) {
    const a: Wall = { ...w, ax: w.ax - w.nx * 4.2, az: w.az - w.nz * 4.2 };
    const u = m + s * c.w * 0.36;
    block(g, a, u - 0.6, u + 0.6, 1.2, top, y + c.h + 2.2, BRICK);
    face(g, { ...a, nx: -a.nx, nz: -a.nz }, u + 0.6, u - 0.6, 0, top, y + c.h + 2.2, BRICK);
    const k: Wall = { ...a, ax: a.ax - w.nx * 0.2, az: a.az - w.nz * 0.2 };
    block(g, k, u - 0.8, u + 0.8, 1.6, y + c.h + 2.2, y + c.h + 2.7, DARK);
    face(g, { ...k, nx: -k.nx, nz: -k.nz }, u + 0.8, u - 0.8, 0, y + c.h + 2.2, y + c.h + 2.7, DARK);
  }
}

/** Scrolled stones with a dark copper head, standing on the cornice at shares of the wall (`knobs`). */
export function knobs(G: LandmarkGeoms, p: LandmarkPart, w: Wall, top: number, look: Look): void {
  const g = G.main;
  for (const [at, h] of p.knobs ?? []) {
    const q = pt(w, at * w.L, -0.35, 0);
    const f = { x: q.x, z: q.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx };
    const y = (t: number) => top - 0.1 + t * h;
    g.lathe(f, 8, 0.62 * h, 0.5 * h, pairs([1, y(0), 1, y(0.16), 0.72, y(0.24), 0.82, y(0.42), 1.02, y(0.55), 0.7, y(0.66)]), look.wall); // prettier-ignore
    g.lathe(f, 8, 0.44 * h, 0.44 * h, pairs([0.7, y(0.64), 1, y(0.76), 0.92, y(0.9), 0.4, y(1)]), COPPER);
  }
}
