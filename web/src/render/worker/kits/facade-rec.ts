// Decoded facade record (tile section 2, docs/schemas.md) and the window layout the LOD1 shader uses,
// so kit pieces (sills, hoods, balconies) sit exactly on the shader's windows.
// Keep windowRect in sync with facadeShade() in render/buildings/facade-shader.ts.
import { FACADE_BYTES } from '../../../data/tile';

export const KIT = {
  cornice: 1,
  stringCourse: 2,
  surround: 4,
  sill: 8,
  balcony: 16,
  loggia: 32,
  pediment: 64,
  pilaster: 128,
} as const;
export const KIT_EXTRA = { chimney: 1, canopy: 2 } as const;
export const CORNER = { oriel: 2, turret: 3 } as const;
export const ROLE = { street: 1, courtyard: 2, open: 3, party: 4 } as const;
export const GROUND = { shopfront: 2, portal: 3, garage: 5, lobby: 7 } as const;
/** Roof materials that carry dormers (codes.py ROOF_MATERIALS + 1: tile, slate, sheet, copper). */
export const DORMER_ROOFS = new Set([1, 2, 3, 4]);

export interface FacadeRec {
  era: number;
  floors: number;
  groundH: number;
  storeyH: number;
  ornament: number;
  corner: number;
  roofMaterial: number;
  dormers: number;
  plinth: number;
  window: number;
  extra: number;
  kit: number;
  seed: number;
}

export function readRecord(f: Uint8Array, b: number, out: FacadeRec): FacadeRec {
  const o = b * FACADE_BYTES;
  out.era = f[o]!;
  out.floors = Math.max(1, f[o + 7]!);
  out.groundH = Math.max(2.2, f[o + 8]! / 10);
  out.storeyH = Math.max(2.2, f[o + 9]! / 10);
  out.corner = f[o + 12]!;
  out.ornament = f[o + 13]!;
  out.roofMaterial = f[o + 14]!;
  out.dormers = f[o + 15]! & 15;
  out.plinth = f[o + 25]! / 10;
  out.window = f[o + 26]! & 15;
  out.extra = f[o + 26]! >> 4;
  out.kit = f[o + 27]!;
  out.seed = (f[o + 28]! | (f[o + 29]! << 8) | (f[o + 30]! << 16)) >>> 0;
  return out;
}

export function emptyRecord(): FacadeRec {
  return {
    era: 0,
    floors: 1,
    groundH: 3,
    storeyH: 3,
    ornament: 0,
    corner: 0,
    roofMaterial: 0,
    dormers: 0,
    plinth: 0,
    window: 0,
    extra: 0,
    kit: 0,
    seed: 0,
  };
}

export interface WindowRect {
  ww: number;
  wh: number;
  sill: number;
}

/** Upper-floor window of a bay `bw` wide in a storey `fh` high (shader: facadeShade, non-ground). */
export function windowRect(shape: number, bw: number, fh: number, out: WindowRect): WindowRect {
  if (shape === 6) {
    out.ww = bw * 0.94;
    out.wh = fh * 0.42;
    out.sill = fh * 0.32;
  } else if (shape === 8) {
    out.ww = bw - 0.1;
    out.wh = fh - 0.3;
    out.sill = 0.15;
  } else if (shape === 7) {
    out.ww = bw * 0.5;
    out.wh = fh * 0.48;
    out.sill = fh * 0.32;
  } else if (shape === 9) {
    out.ww = bw * 0.72;
    out.wh = fh * 0.62;
    out.sill = fh * 0.22;
  } else if (shape === 4) {
    out.ww = bw * 0.42;
    out.wh = fh * 0.7;
    out.sill = fh * 0.18;
  } else if (shape === 5) {
    out.ww = bw * 0.45;
    out.wh = out.ww;
    out.sill = fh * 0.4;
  } else {
    out.ww = Math.min(bw * 0.5, 1.35);
    out.wh = fh * 0.56;
    out.sill = fh * 0.3;
  }
  return out;
}

/** Deterministic 0..1 hash from the building seed and small integers (no Math.random in kits). */
export function kitHash(seed: number, a: number, b = 0): number {
  let h = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
