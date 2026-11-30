// Corner oriels and turrets on rich street corners (record corner id, edge corner flag). Their outer
// faces are kind-0 walls with a one-bay edge record, so the LOD1 shader draws their windows.
import { KIT_KIND as K } from '../../buildings/facade-shader';
import { BAND, type Frame, type KitOut } from './kit-out';
import { ROLE, kitHash, type FacadeRec } from './facade-rec';
import type { Levels } from './walls';

const WALL = 0;

/** A vertical face from (u0, d0) to (u1, d1) in frame f, y0..y1, facing (nx, nz); windows if `windowed`. */
function face(
  o: KitOut,
  f: Frame,
  u0: number,
  d0: number,
  u1: number,
  d1: number,
  y0: number,
  y1: number,
  nx: number,
  nz: number,
  windowed: boolean,
): void {
  const w = Math.hypot(u1 - u0, d1 - d0);
  if (windowed) {
    o.k = WALL;
    o.e = [ROLE.street, 1, 0, 0];
    o.eLen = w;
  } else {
    o.k = K.wall;
  }
  o.at(0, f, u0, y0, d0);
  o.at(1, f, u1, y0, d1);
  o.at(2, f, u1, y1, d1);
  o.at(3, f, u0, y1, d0);
  o.poly(4, nx, 0, nz, [0, w, w, 0]);
  o.e = [0, 0, 0, 0];
  o.eLen = 0;
}

/** Oriel straddling the corner at u = 0 of a street edge (assumes a roughly right-angled corner). */
export function oriel(o: KitOut, r: FacadeRec, f: Frame, bw: number, lv: Levels): void {
  const dep = 0.9;
  const w = Math.min(Math.max(bw * 1.1, 2.2), 3.4);
  const y0 = lv.gfTop;
  const y1 = lv.eave - 0.1;
  if (y1 - y0 < 3) return;
  const a = -dep;
  const b = w - dep;
  const c = -(w - dep);
  o.band = BAND.mid;
  face(o, f, a, dep, b, dep, y0, y1, f.nx, f.nz, true); // front (along the edge)
  face(o, f, a, c, a, dep, y0, y1, -f.tx, -f.tz, true); // front on the previous edge's street
  face(o, f, b, 0, b, dep, y0, y1, f.tx, f.tz, false);
  face(o, f, a, c, 0, c, y0, y1, -f.nx, -f.nz, false);
  // corbel underneath and a low hipped roof
  o.k = K.trim;
  o.at(0, f, a, y0, c);
  o.at(1, f, b, y0, c);
  o.at(2, f, b, y0, dep);
  o.at(3, f, a, y0, dep);
  o.poly(4, 0, -1, 0);
  o.k = K.roof;
  const um = (a + b) / 2;
  const dm = (c + dep) / 2;
  const peak = y1 + 0.6 + 0.4 * kitHash(r.seed, 3);
  const corners: [number, number][] = [
    [a, dep],
    [b, dep],
    [b, c],
    [a, c],
  ];
  for (let i = 0; i < 4; i++) pyramidSide(o, f, corners[i]!, corners[(i + 1) % 4]!, y1, um, dm, peak);
}

/** Octagonal turret at the corner, rising above the eave with a cone (copper or the roof colour). */
export function turret(o: KitOut, r: FacadeRec, f: Frame, lv: Levels): void {
  const R = 1.7;
  const cu = -0.5;
  const cd = 0.5;
  const y0 = lv.gfTop;
  const y1 = lv.eave + 0.7 * r.storeyH;
  if (lv.eave - y0 < 3) return;
  o.band = BAND.mid;
  const pts: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const t = ((i + 0.5) / 8) * Math.PI * 2;
    pts.push([cu + R * Math.cos(t), cd + R * Math.sin(t)]);
  }
  for (let i = 0; i < 8; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % 8]!;
    const mu = (p[0] + q[0]) / 2 - cu;
    const md = (p[1] + q[1]) / 2 - cd;
    const l = Math.hypot(mu, md);
    const nx = (f.tx * mu + f.nx * md) / l;
    const nz = (f.tz * mu + f.nz * md) / l;
    face(o, f, p[0], p[1], q[0], q[1], y0, y1, nx, nz, true);
  }
  o.k = K.trim;
  for (let i = 0; i < 8; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % 8]!;
    o.at(0, f, cu, y0, cd);
    o.at(1, f, p[0], y0, p[1]);
    o.at(2, f, q[0], y0, q[1]);
    o.poly(3, 0, -1, 0);
  }
  o.k = kitHash(r.seed, 4) < 0.5 ? K.copper : K.roof;
  const peak = y1 + 2.6 * R;
  for (let i = 0; i < 8; i++) pyramidSide(o, f, pts[i]!, pts[(i + 1) % 8]!, y1, cu, cd, peak);
}

/** One triangle of a pyramid roof from base edge p→q (frame u, d) at height y to the apex. */
function pyramidSide(
  o: KitOut,
  f: Frame,
  p: [number, number],
  q: [number, number],
  y: number,
  au: number,
  ad: number,
  peak: number,
): void {
  o.at(0, f, p[0], y, p[1]);
  o.at(1, f, q[0], y, q[1]);
  o.at(2, f, au, peak, ad);
  // normal: outward horizontal (midpoint − apex) tilted up by the slope
  const mu = (p[0] + q[0]) / 2 - au;
  const md = (p[1] + q[1]) / 2 - ad;
  const l = Math.hypot(mu, md) || 1;
  const h = peak - y;
  const s = Math.hypot(l, h);
  const nx = ((f.tx * mu + f.nx * md) / l) * (h / s);
  const nz = ((f.tz * mu + f.nz * md) / l) * (h / s);
  o.poly(3, nx, l / s, nz);
}
