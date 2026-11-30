// Kit pieces along one windowed footprint edge: cornice, string course, sills, hoods, pediments,
// pilasters, balconies, loggias, shop fascias and canopies. Which pieces a building gets comes from
// its record (kit bits from the era's researched detail list, ornament, ground-floor type); the
// window positions follow the LOD1 shader exactly (facade-rec.ts windowRect).
import { KIT_KIND as K } from '../../buildings/facade-shader';
import { BAND, type Frame, type KitOut } from './kit-out';
import {
  GROUND,
  KIT,
  KIT_EXTRA,
  ROLE,
  kitHash,
  windowRect,
  type FacadeRec,
  type WindowRect,
} from './facade-rec';

export interface WallEdge {
  f: Frame;
  len: number;
  role: number;
  bays: number;
  ground: number; // ground-floor id of this edge (street edges only)
  entrance: number; // entrance bay, -1 = none
  index: number; // edge number within the building (hash input)
  extendStart: boolean; // continue the cornice round a corner at u = 0
  extendEnd: boolean;
}

const win: WindowRect = { ww: 0, wh: 0, sill: 0 };
const CUBIST = 7; // era id of E07 cubism and rondocubism

/** Wall levels in tile y: plinth top (ground-floor level), ground-floor top, top of the last storey. */
export interface Levels {
  y0: number;
  gfTop: number;
  top: number;
  eave: number; // min(top, wall top)
}

export function levels(r: FacadeRec, wallBottom: number, wallTop: number, out: Levels): Levels {
  out.y0 = wallBottom + r.plinth;
  out.gfTop = out.y0 + r.groundH;
  out.top = out.gfTop + (r.floors - 1) * r.storeyH;
  out.eave = Math.min(out.top, wallTop);
  return out;
}

export function wallKits(o: KitOut, r: FacadeRec, e: WallEdge, lv: Levels, wallTop: number): void {
  const { f, len, role } = e;
  const street = role === ROLE.street;
  const court = role === ROLE.courtyard;
  const orn = court ? 0 : r.ornament;
  const bw = len / e.bays;
  // cornice under the eave (half depth on courtyard sides) --------------------------------------
  if (r.kit & KIT.cornice && lv.eave - lv.gfTop > 1.5) {
    const d = (0.22 + 0.075 * orn) * (court ? 0.5 : 1);
    const u0 = e.extendStart ? -d : 0;
    const u1 = e.extendEnd ? len + d : len;
    o.band = BAND.mid;
    o.k = K.trim;
    o.box(f, u0, u1, lv.eave - 0.24, lv.eave, 0, d);
    o.box(
      f,
      u0 + (e.extendStart ? d * 0.55 : 0),
      u1 - (e.extendEnd ? d * 0.55 : 0),
      lv.eave - 0.55,
      lv.eave - 0.24,
      0,
      d * 0.45,
    );
  }
  if (street && r.kit & KIT.stringCourse && lv.top - lv.gfTop > 2) {
    o.band = BAND.mid;
    o.k = K.trim;
    o.box(f, 0, len, lv.gfTop, lv.gfTop + 0.2, 0, 0.12);
  }
  // shopfront fascia and entrance canopy -----------------------------------------------------------
  if (street && e.ground === GROUND.shopfront && len > 3) {
    o.band = BAND.mid;
    o.k = K.metal;
    o.box(f, 0.25, len - 0.25, lv.gfTop - 0.5, lv.gfTop - 0.14, 0, 0.12);
  }
  if (street && r.extra & KIT_EXTRA.canopy && (e.ground === GROUND.lobby || e.ground === GROUND.shopfront)) {
    const c = e.entrance >= 0 ? (e.entrance + 0.5) * bw : len / 2;
    const half = Math.min(2.5, len / 2 - 0.3);
    o.band = BAND.mid;
    o.k = K.metal;
    o.box(f, c - half, c + half, lv.gfTop - 0.4, lv.gfTop - 0.22, 0, 1.6);
  }
  if (r.floors < 2) return;
  const loggia = r.kit & KIT.loggia;
  const panel = r.era === 11 || r.era === 12;
  // continuous slab balconies belong to functionalism and later; older "loggia" entries stay flat
  const ribbon = r.era === 8 || r.era === 9 || r.era === 13 || r.era === 14;
  for (let fl = 1; fl < r.floors; fl++) {
    const fy = lv.gfTop + (fl - 1) * r.storeyH;
    if (fy + r.storeyH > wallTop + 0.3) break;
    windowRect(r.window, bw, r.storeyH, win);
    const wTop = fy + win.sill + win.wh;
    // continuous balconies (functionalist and later residential) span the edge on every floor
    if (loggia && ribbon && len > 6 && kitHash(r.seed, e.index, 99) < 0.6) {
      o.band = BAND.mid;
      o.k = K.trim;
      o.box(f, bw * 0.5, len - bw * 0.5, fy - 0.05, fy + 0.12, 0, 1.0);
      o.k = K.metal;
      o.box(f, bw * 0.5, len - bw * 0.5, fy + 0.12, fy + 1.0, 0.95, 1.0);
    }
    for (let k = 0; k < e.bays; k++) {
      const c = (k + 0.5) * bw;
      const half = win.ww / 2;
      if (r.kit & KIT.sill && win.ww < bw - 0.15) {
        o.band = BAND.near;
        o.k = K.trim;
        o.box(f, c - half - 0.1, c + half + 0.1, fy + win.sill - 0.1, fy + win.sill, 0, 0.14);
      }
      if (r.kit & KIT.surround && orn >= 2 && wTop + 0.5 < fy + r.storeyH + 0.2) {
        const sur = 0.08 + 0.025 * orn;
        const hy = wTop + sur * (orn >= 5 ? 2.4 : 1);
        o.band = BAND.near;
        o.k = K.trim;
        if (r.era === CUBIST) {
          prism(o, f, c, half + 0.25, wTop + 0.08, 0.55, 0.28); // crystalline hood
          prism(o, f, c, half + 0.15, fy + win.sill - 0.42, 0.4, 0.2); // and a faceted apron below
        } else if (r.kit & KIT.pediment && fl === 1 && street)
          pediment(o, f, c, half + 0.3, hy, (k & 1) === 0 ? 0.5 : 0.32);
        else o.box(f, c - half - 0.16, c + half + 0.16, hy, hy + 0.13, 0, 0.12);
      }
      if (panel && loggia && k % 3 === 1 && bw > 1.8) {
        o.band = BAND.mid;
        o.k = K.trim;
        const a = k * bw + 0.1;
        const b = (k + 1) * bw - 0.1;
        o.box(f, a, b, fy - 0.04, fy + 0.14, 0, 1.2);
        o.box(f, a, b, fy + 0.14, fy + 1.05, 1.08, 1.2);
        o.box(f, a - 0.1, a, fy - 0.04, fy + r.storeyH - 0.04, 0, 1.2);
        o.box(f, b, b + 0.1, fy - 0.04, fy + r.storeyH - 0.04, 0, 1.2);
      }
      if (r.kit & KIT.balcony && street && balconyAt(r, e, fl, k)) {
        const a = c - half - 0.35;
        const b = c + half + 0.35;
        o.band = BAND.mid;
        o.k = K.trim;
        o.box(f, a, b, fy - 0.04, fy + 0.13, 0, 0.8);
        o.k = K.metal;
        o.box(f, a, b, fy + 0.13, fy + 1.0, 0.76, 0.8);
        o.box(f, a, a + 0.04, fy + 0.13, fy + 1.0, 0, 0.76, false);
        o.box(f, b - 0.04, b, fy + 0.13, fy + 1.0, 0, 0.76, false);
      }
    }
  }
  if (r.kit & KIT.pilaster && street && e.bays >= 3 && lv.top - lv.gfTop > 3) {
    o.band = BAND.near;
    o.k = K.trim;
    for (let k = 1; k < e.bays; k++) {
      const u = k * bw;
      o.box(f, u - 0.2, u + 0.2, lv.gfTop + 0.2, lv.eave - 0.6, 0, 0.09);
    }
  }
}

/** Iron balconies: the middle bay of the first upper floor, and its neighbours on wide fronts. */
function balconyAt(r: FacadeRec, e: WallEdge, fl: number, k: number): boolean {
  if (e.bays < 3) return false;
  const mid = Math.floor(e.bays / 2);
  const firstUpper = fl === 1 || (fl === 2 && r.floors >= 5 && kitHash(r.seed, e.index, 7) < 0.4);
  if (!firstUpper) return false;
  if (k === mid) return true;
  return e.bays >= 7 && (k === 1 || k === e.bays - 2) && kitHash(r.seed, e.index, 8) < 0.5;
}

/** Triangular pediment over a window: a shallow prism in front of the wall. */
function pediment(o: KitOut, f: Frame, c: number, half: number, y: number, h: number): void {
  const d = 0.14;
  o.box(f, c - half, c + half, y, y + 0.1, 0, d);
  const yt = y + 0.1;
  o.at(0, f, c - half, yt, d);
  o.at(1, f, c + half, yt, d);
  o.at(2, f, c, yt + h, d);
  o.poly(3, f.nx, 0, f.nz);
  const sl = Math.hypot(half, h);
  for (const s of [-1, 1]) {
    o.at(0, f, c + s * half, yt, 0);
    o.at(1, f, c + s * half, yt, d);
    o.at(2, f, c, yt + h, d);
    o.at(3, f, c, yt + h, 0);
    // outward-up normal of the sloped side: s·t·h + up·half, normalised
    o.poly(4, (s * f.tx * h) / sl, half / sl, (s * f.tz * h) / sl);
  }
}

/**
 * Cubist prism: a horizontal wedge whose ridge stands `depth` out from the wall at mid height, with
 * pyramidal ends, so the light breaks on four facets like the crystalline reliefs of Prague cubism.
 */
function prism(o: KitOut, f: Frame, c: number, half: number, y: number, h: number, depth: number): void {
  const ym = y + h / 2;
  const inset = Math.min(half * 0.45, h * 0.8);
  // upper and lower facets, from the wall edge to the ridge
  for (const [ya, s] of [
    [y + h, 1],
    [y, -1],
  ] as const) {
    o.at(0, f, c - half, ya, 0);
    o.at(1, f, c + half, ya, 0);
    o.at(2, f, c + half - inset, ym, depth);
    o.at(3, f, c - half + inset, ym, depth);
    const l = Math.hypot(depth, h / 2);
    o.poly(4, (f.nx * (h / 2)) / l, (s * depth) / l, (f.nz * (h / 2)) / l);
  }
  // pyramidal end facets (one triangle each side)
  for (const s of [-1, 1]) {
    o.at(0, f, c + s * half, y, 0);
    o.at(1, f, c + s * half, y + h, 0);
    o.at(2, f, c + s * (half - inset), ym, depth);
    const l = Math.hypot(depth, inset);
    o.poly(3, (s * f.tx * depth + f.nx * inset) / l, 0, (s * f.tz * depth + f.nz * inset) / l);
  }
}
