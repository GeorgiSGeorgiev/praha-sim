// Roof kits on the real LOD2 roof faces: gabled dormers along each pitched face's eave (count from
// the record's dormer style), and chimneys on the ridge (era detail list). Faces come in tile-local
// metres (x, z) with y above the tile base.
import { KIT_KIND as K } from '../../buildings/facade-shader';
import { BAND, type Frame, type KitOut } from './kit-out';
import { DORMER_ROOFS, KIT_EXTRA, kitHash, type FacadeRec } from './facade-rec';

const MIN_NY = 0.4; // steeper than ~66°: drawn as a wall (massing.ts VERTICAL_NY), no dormers
const MAX_NY = 0.94; // flatter than ~20°: no dormers
const EAVE_TOL = 0.3;
const fr: Frame = { ox: 0, oz: 0, tx: 0, tz: 0, nx: 0, nz: 0 };

/** Running ridge of one building (the longest edge at the building's highest roof level). */
export interface Ridge {
  y: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  len: number;
}

export function resetRidge(r: Ridge): void {
  r.y = -Infinity;
  r.len = 0;
}

/** Dormers on one roof face (exterior ring xs/zs/ys, n points); also tracks the ridge. */
export function faceKits(
  o: KitOut,
  r: FacadeRec,
  xs: number[],
  zs: number[],
  ys: number[],
  n: number,
  faceNo: number,
  ridge: Ridge,
): void {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let ymin = Infinity;
  let ymax = -Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    nx += (ys[i]! - ys[j]!) * (zs[i]! + zs[j]!);
    ny += (zs[i]! - zs[j]!) * (xs[i]! + xs[j]!);
    nz += (xs[i]! - xs[j]!) * (ys[i]! + ys[j]!);
    ymin = Math.min(ymin, ys[i]!);
    ymax = Math.max(ymax, ys[i]!);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  nx /= l;
  ny /= l;
  nz /= l;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const len = Math.hypot(xs[j]! - xs[i]!, zs[j]! - zs[i]!);
    if (ys[i]! > ymax - 0.2 && ys[j]! > ymax - 0.2 && ymax > ridge.y - 0.2 && len > ridge.len) {
      ridge.y = ymax;
      ridge.x0 = xs[i]!;
      ridge.z0 = zs[i]!;
      ridge.x1 = xs[j]!;
      ridge.z1 = zs[j]!;
      ridge.len = len;
    }
  }
  if (!r.dormers || !DORMER_ROOFS.has(r.roofMaterial) || ny < MIN_NY || ny > MAX_NY) return;
  const hl = Math.hypot(nx, nz);
  const hx = -nx / hl; // upslope, horizontal
  const hz = -nz / hl;
  const slope = hl / ny;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (ys[i]! > ymin + EAVE_TOL || ys[j]! > ymin + EAVE_TOL) continue;
    const le = Math.hypot(xs[j]! - xs[i]!, zs[j]! - zs[i]!);
    if (le < 4) continue;
    fr.ox = xs[i]!;
    fr.oz = zs[i]!;
    fr.tx = (xs[j]! - xs[i]!) / le;
    fr.tz = (zs[j]! - zs[i]!) / le;
    fr.nx = hx; // "d" runs up the roof here
    fr.nz = hz;
    let depth = 0; // how far the face reaches inward from this eave
    for (let k = 0; k < n; k++) depth = Math.max(depth, (xs[k]! - fr.ox) * hx + (zs[k]! - fr.oz) * hz);
    const spacing = r.dormers >= 2 ? 3.2 : 6.5;
    const count = Math.max(r.dormers >= 2 || le > 7 ? 1 : 0, Math.floor((le - 2.5) / spacing));
    const start = (le - (count - 1) * spacing) / 2;
    // per building: gabled or shed dormers, and a width spread, so neighbouring roofs differ
    const shed = kitHash(r.seed, 21) < 0.35;
    const width = (r.dormers >= 2 ? 1.2 : 1.5) * (0.85 + 0.35 * kitHash(r.seed, 22));
    for (let k = 0; k < count; k++) {
      if (kitHash(r.seed, faceNo * 31 + i, k) < 0.12) continue; // the odd missing dormer
      dormer(o, fr, start + k * spacing, ys[i]!, slope, depth, width, shed);
    }
  }
}

/** One gabled dormer; frame d runs upslope, the roof surface is y = yE + slope·d. */
function dormer(
  o: KitOut,
  f: Frame,
  u: number,
  yE: number,
  slope: number,
  depth: number,
  w: number,
  shed: boolean,
): void {
  const a0 = 0.9;
  const hd = 1.35;
  const yF = yE + slope * a0;
  const yT = yF + hd;
  const aB = a0 + hd / slope;
  const yR = yT + 0.5;
  const aR = a0 + (hd + 0.5) / slope;
  if (aR + 0.4 > depth) return;
  const half = w / 2;
  o.band = BAND.far;
  // front wall (wall colour) with its gable, and the glass
  o.k = K.wall;
  o.at(0, f, u - half, yF, a0);
  o.at(1, f, u + half, yF, a0);
  o.at(2, f, u + half, yT, a0);
  o.at(3, f, u - half, yT, a0);
  o.poly(4, -f.nx, 0, -f.nz);
  if (!shed) {
    o.at(0, f, u - half, yT, a0);
    o.at(1, f, u + half, yT, a0);
    o.at(2, f, u, yR, a0);
    o.poly(3, -f.nx, 0, -f.nz);
  }
  o.k = K.glass;
  o.at(0, f, u - half + 0.22, yF + 0.2, a0 - 0.03);
  o.at(1, f, u + half - 0.22, yF + 0.2, a0 - 0.03);
  o.at(2, f, u + half - 0.22, yT - 0.15, a0 - 0.03);
  o.at(3, f, u - half + 0.22, yT - 0.15, a0 - 0.03);
  o.poly(4, -f.nx, 0, -f.nz);
  // cheeks (clad like the roof): triangles from the front down to where the dormer top meets the roof
  o.k = K.roof;
  for (const s of [-1, 1]) {
    o.at(0, f, u + s * half, yF, a0);
    o.at(1, f, u + s * half, yT, a0);
    o.at(2, f, u + s * half, yT, aB);
    o.poly(3, s * f.tx, 0, s * f.tz);
  }
  const ov = 0.14;
  o.k = K.roof;
  if (shed) {
    // shed dormer: one flatter slope from just above the front back into the main roof
    const aS = aB + 0.35;
    const yS = yE + slope * aS;
    const yf = yT - 0.02; // sits on the front wall, no gap
    const run = half + ov;
    const dd = aS - (a0 - ov);
    const dy = yS - yf;
    const l = Math.hypot(dd, dy);
    o.at(0, f, u - run, yf, a0 - ov);
    o.at(1, f, u + run, yf, a0 - ov);
    o.at(2, f, u + run, yS, aS);
    o.at(3, f, u - run, yS, aS);
    o.poly(4, (-f.nx * dy) / l, dd / l, (-f.nz * dy) / l);
    return;
  }
  // gabled roof: two slopes from the ridge line down to the eaves, slight overhang at the front
  const run = half + ov;
  const rise = yR - (yT - 0.06);
  const sl = Math.hypot(run, rise);
  const aE = a0 + (hd - 0.06) / slope;
  for (const s of [-1, 1]) {
    o.at(0, f, u, yR, a0 - ov);
    o.at(1, f, u + s * run, yT - 0.06, a0 - ov);
    o.at(2, f, u + s * run, yT - 0.06, aE);
    o.at(3, f, u, yR, aR);
    o.poly(4, (s * f.tx * rise) / sl, run / sl, (s * f.tz * rise) / sl);
  }
}

/** Chimneys on the ridge (one or two, positions seeded). */
export function chimneys(o: KitOut, r: FacadeRec, ridge: Ridge): void {
  if (!(r.extra & KIT_EXTRA.chimney) || ridge.len < 3 || !Number.isFinite(ridge.y)) return;
  fr.ox = ridge.x0;
  fr.oz = ridge.z0;
  fr.tx = (ridge.x1 - ridge.x0) / ridge.len;
  fr.tz = (ridge.z1 - ridge.z0) / ridge.len;
  fr.nx = -fr.tz;
  fr.nz = fr.tx;
  const count = ridge.len > 12 && kitHash(r.seed, 11) < 0.6 ? 2 : 1;
  o.band = BAND.far;
  for (let k = 0; k < count; k++) {
    const t = count === 1 ? 0.3 + 0.4 * kitHash(r.seed, 12) : k === 0 ? 0.22 : 0.78;
    const u = t * ridge.len;
    const side = (kitHash(r.seed, 13, k) - 0.5) * 2.0;
    const top = ridge.y + 0.7 + 0.5 * kitHash(r.seed, 14, k);
    o.k = K.wall;
    o.box(fr, u - 0.45, u + 0.45, ridge.y - 1.5, top, side - 0.35, side + 0.35);
    // the back face (d0) is skipped by box(): add it, the chimney stands free
    o.at(0, fr, u - 0.45, ridge.y - 1.5, side - 0.35);
    o.at(1, fr, u + 0.45, ridge.y - 1.5, side - 0.35);
    o.at(2, fr, u + 0.45, top, side - 0.35);
    o.at(3, fr, u - 0.45, top, side - 0.35);
    o.poly(4, -fr.nx, 0, -fr.nz);
    o.k = K.metal;
    o.box(fr, u - 0.5, u + 0.5, top, top + 0.08, side - 0.4, side + 0.4);
  }
}
