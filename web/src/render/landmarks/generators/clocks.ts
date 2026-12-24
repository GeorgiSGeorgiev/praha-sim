// The astronomical clock and its calendar plate: our own simple discs on a front.
import { shade, shifted, type Frame, type Geom, type Rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';

const GOLD = shade([0.62, 0.45, 0.12], 1);
const DIAL = [0.03, 0.06, 0.16] as Rgb;
const STONE = [0.45, 0.4, 0.32] as Rgb;

/** Clock dials on the front face (astronomical clock, calendar plate): our own simple discs. */
export function clocks(g: Geom, f: Frame, p: LandmarkPart, lm: Landmark): void {
  const e = p.extra;
  if (!e) return;
  dormerClocks(g, f, p, lm);
  // well in front of the wall, which the mapped body may place or turn slightly off: with less, the wall cut
  // through the plate (user 2026-12-24)
  const v = p.d / 2 + 0.6;
  for (const [dk, yk, face] of [
    ['clock_d_m', 'clock_y_m', DIAL],
    ['calendar_d_m', 'calendar_y_m', GOLD],
  ] as const) {
    const dm = e[dk];
    const ym = e[yk];
    if (dm === undefined || ym === undefined) continue;
    const y = lm.ground + ym;
    g.box(shifted(f, 0, v - 0.75), dm * 1.15, 1.4, y - dm * 0.58, y + dm * 0.58, STONE);
    g.disc(f, 0, v, 0, 1, y, dm / 2, GOLD);
    g.disc(f, 0, v + 0.04, 0, 1, y, dm * 0.44, face as Rgb);
    if (face !== DIAL) {
      g.disc(f, 0, v + 0.08, 0, 1, y, dm * 0.2, DIAL); // the calendar plate: gilt fields round a dark middle
      continue;
    }
    // the astrolabe: a sky-blue field over a warm horizon inside a gilt ring, one long hand with the sun
    g.disc(f, 0, v + 0.08, 0, 1, y, dm * 0.34, GOLD);
    g.disc(f, 0, v + 0.12, 0, 1, y, dm * 0.32, [0.06, 0.2, 0.42]);
    g.disc(f, 0, v + 0.16, 0, 1, y - dm * 0.13, dm * 0.18, [0.5, 0.2, 0.06]);
    g.disc(f, 0, v + 0.2, 0, 1, y, dm * 0.05, GOLD);
    const hand = (a: number, r: number) => {
      const c = shifted(f, Math.sin(a) * r, v + 0.24);
      return { x: c.x, y: y + Math.cos(a) * r, z: c.z };
    };
    g.beam(hand(0.9, -dm * 0.2), hand(0.9, dm * 0.42), 0.07, GOLD);
    g.disc(f, Math.sin(0.9) * dm * 0.25, v + 0.26, 0, 1, y + Math.cos(0.9) * dm * 0.25, dm * 0.05, GOLD);
  }
}

/** A clock in a small gabled dormer over the cornice on each side (Jindřišská tower). */
function dormerClocks(g: Geom, f: Frame, p: LandmarkPart, lm: Landmark): void {
  const [dm, ym] = [p.extra?.dormer_clock_d_m, p.extra?.dormer_clock_y_m];
  if (dm === undefined || ym === undefined) return;
  const y = lm.ground + ym;
  const copper: Rgb = [0.15, 0.32, 0.25];
  for (let i = 0; i < 4; i++) {
    const c = Math.round(Math.cos((i * Math.PI) / 2));
    const s = Math.round(Math.sin((i * Math.PI) / 2));
    const q: Frame = {
      ...f,
      fx: c * f.fx + s * f.rx,
      fz: c * f.fz + s * f.rz,
      rx: c * f.rx - s * f.fx,
      rz: c * f.rz - s * f.fz,
    };
    const v = (c !== 0 ? p.d : p.w) / 2 + 0.25;
    const h = dm * 0.62;
    g.box(shifted(q, 0, v - 1.6), 2 * h, 3.2, y - h, y + h, copper);
    const at = (u: number, w: number, t: number) => ({ ...shifted(q, u, w), y: t });
    const [a, b, tip] = [at(-h - 0.2, v, y + h), at(h + 0.2, v, y + h), at(0, v, y + h + 1.9)];
    const [a1, b1, tip1] = [
      at(-h - 0.2, v - 3.2, y + h),
      at(h + 0.2, v - 3.2, y + h),
      at(0, v - 3.2, y + h + 1.9),
    ];
    g.tri(b, a, tip, shade(copper, 1.2));
    g.quad(a, a1, tip1, tip, copper);
    g.quad(b1, b, tip, tip1, copper);
    g.tri(a1, b1, tip1, copper);
    g.disc(q, 0, v + 0.05, 0, 1, y, dm * 0.5, GOLD);
    g.disc(q, 0, v + 0.1, 0, 1, y, dm * 0.45, [0.02, 0.022, 0.025]);
    for (let k = 0; k < 12; k++) {
      const t = (k * Math.PI) / 6;
      g.disc(q, Math.sin(t) * dm * 0.36, v + 0.14, 0, 1, y + Math.cos(t) * dm * 0.36, dm * 0.045, GOLD, 6);
    }
    const hand = (t: number, r: number) => at(Math.sin(t) * r, v + 0.18, y + Math.cos(t) * r);
    g.beam(hand(0.9, 0), hand(0.9, dm * 0.38), 0.09, GOLD);
    g.beam(hand(-1.1, 0), hand(-1.1, dm * 0.26), 0.12, GOLD);
  }
}
