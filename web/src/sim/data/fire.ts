// fire.bin.gz decoder (docs/schemas.md, "Simulation globals"; pack/sim_fire.py): the buildings a fire
// can start in or spread to (inside the area, footprint >= 15 m²), with their centroid, height,
// footprint and whether people live there, and the neighbours they share a wall with (from 04's
// adjacency.csv, shared walls >= 2 m, both directions).
import { decodeContainer, type TypedArray } from '../../data/decode';
import { xzToMetres } from './transit';

export const FIRE_RESIDENTIAL = 1;

export interface FireData {
  /** building_id per building (sorted ascending: the tile attrs id). */
  id: Uint32Array;
  x: Float32Array;
  z: Float32Array;
  /** Height above ground (m; 0 unknown) and footprint (m²). */
  height: Float32Array;
  area: Float32Array;
  flags: Uint8Array;
  /** Neighbours (CSR): building indices and the shared wall (m). */
  nbStart: Uint32Array;
  nb: Uint32Array;
  shared: Float32Array;
  /**
   * Outlines (v2; CSR, empty in v1 data): corners relative to the centroid (m), counter-clockwise in
   * (x, z), so the outward normal of edge (dx, dz) is (dz, -dx); at most 12 per building.
   */
  oStart: Uint32Array;
  oxz: Float32Array;
  /** People (v2; 0 in v1 data): residents (census), workers and visitors at the weekday peak (estimate). */
  residents: Uint16Array;
  workers: Uint16Array;
  /** Workers' hourly profile code (row of `profiles`; 0 none: homes). */
  profile: Uint8Array;
  /** Profile table (occupancy.yaml via pack/occupancy.py): 25 bytes a row, the weekday share present at
   * hours 0–23 and the weekend factor, each × 100; empty in v1 data. */
  profiles: Uint8Array;
}

function sec(c: Map<number, TypedArray[]>, id: number): TypedArray[] {
  const s = c.get(id);
  if (!s) throw new Error(`fire.bin: missing section ${id}`);
  return s;
}

export function decodeFire(buf: ArrayBuffer): FireData {
  const c = decodeContainer(buf);
  if (c.kind !== 6) throw new Error(`fire.bin: kind ${c.kind}`);
  const meta = sec(c.sections, 0)[0] as Int32Array;
  const v = meta[0]!;
  if (v !== 1 && v !== 2) throw new Error(`fire.bin: version ${v}`);
  const [id, xz, hDm, area, flags] = sec(c.sections, 1) as [
    Uint32Array,
    Int32Array,
    Uint16Array,
    Uint16Array,
    Uint8Array,
  ];
  const [nbStart, nb, sharedDm] = sec(c.sections, 2) as [Uint32Array, Uint32Array, Uint16Array];
  const [x, z] = xzToMetres(xz);
  const areaM2 = Float32Array.from(area);
  if (v < 2) return fireExtras(id, x, z, hDm, areaM2, flags, nbStart, nb, sharedDm);
  const [oStart, oxz] = sec(c.sections, 3) as [Uint32Array, Int16Array];
  const [residents, workers, profile] = sec(c.sections, 4) as [Uint16Array, Uint16Array, Uint8Array];
  const profiles = sec(c.sections, 5)[0] as Uint8Array;
  return {
    id,
    x,
    z,
    height: Float32Array.from(hDm, (v) => v / 10),
    area: areaM2,
    flags,
    nbStart,
    nb,
    shared: Float32Array.from(sharedDm, (s) => s / 10),
    oStart,
    oxz: Float32Array.from(oxz, (d) => d / 10),
    residents,
    workers,
    profile,
    profiles,
  };
}

/** v1 data (no outlines nor people): square outlines of the footprint's area, residents from it. */
function fireExtras(
  id: Uint32Array,
  x: Float32Array,
  z: Float32Array,
  hDm: Uint16Array,
  area: Float32Array,
  flags: Uint8Array,
  nbStart: Uint32Array,
  nb: Uint32Array,
  sharedDm: Uint16Array,
): FireData {
  const height = Float32Array.from(hDm, (v) => v / 10);
  return withSquares({
    id,
    x,
    z,
    height,
    area,
    flags,
    nbStart,
    nb,
    shared: Float32Array.from(sharedDm, (s) => s / 10),
  });
}

/** The v1 fields of FireData. */
export type FireCore = Omit<FireData, 'oStart' | 'oxz' | 'residents' | 'workers' | 'profile' | 'profiles'>;

/**
 * Completes v1-style data (and test fixtures): each outline a square of the footprint's area, residents
 * about one per 35 m² of floor (floors from the height) where people live, no workers.
 */
export function withSquares(d: FireCore): FireData {
  const n = d.id.length;
  const oStart = new Uint32Array(n + 1);
  const oxz = new Float32Array(n * 8);
  const residents = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    oStart[i + 1] = (i + 1) * 4;
    const h = Math.sqrt(Math.max(d.area[i]!, 15)) / 2;
    oxz.set([-h, -h, h, -h, h, h, -h, h], i * 8);
    if (d.flags[i]! & FIRE_RESIDENTIAL)
      residents[i] = Math.max(1, Math.round((d.area[i]! * Math.max(1, Math.floor(d.height[i]! / 3.2))) / 35));
  }
  return {
    ...d,
    oStart,
    oxz,
    residents,
    workers: new Uint16Array(n),
    profile: new Uint8Array(n),
    profiles: new Uint8Array(0),
  };
}

/** Building index of `id` (binary search over the sorted ids), or -1. */
export function fireIndex(d: FireData, id: number): number {
  let lo = 0;
  let hi = d.id.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    const v = d.id[m]!;
    if (v === id) return m;
    if (v < id) lo = m + 1;
    else hi = m - 1;
  }
  return -1;
}

/** Building index nearest (x, z) within maxD m (a linear scan: only on a user command), or -1. */
export function fireNearest(d: FireData, x: number, z: number, maxD = 60): number {
  let best = maxD * maxD;
  let bi = -1;
  for (let i = 0; i < d.id.length; i++) {
    const dx = d.x[i]! - x;
    const dz = d.z[i]! - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < best) {
      best = d2;
      bi = i;
    }
  }
  return bi;
}

/**
 * People in building b now (an estimate): its residents at home and its workers and visitors present
 * (occupancy.yaml profiles) at `hour` (0–24, fractional) on a weekday or at the weekend.
 */
export function peopleNow(d: FireData, b: number, hour: number, weekend: boolean): number {
  const T = d.profiles;
  const h = Math.floor(hour) % 24;
  const share = (row: number): number => {
    if (T.length < (row + 1) * 25) return row === 0 ? 0.7 : 0.5;
    const v = T[row * 25 + h]! / 100;
    return weekend ? Math.min(1, (v * T[row * 25 + 24]!) / 100) : v;
  };
  return Math.round(d.residents[b]! * share(0) + d.workers[b]! * (d.profile[b] ? share(d.profile[b]!) : 0));
}
