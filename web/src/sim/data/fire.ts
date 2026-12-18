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
  if (meta[0] !== 1) throw new Error(`fire.bin: version ${meta[0]}`);
  const [id, xz, hDm, area, flags] = sec(c.sections, 1) as [
    Uint32Array,
    Int32Array,
    Uint16Array,
    Uint16Array,
    Uint8Array,
  ];
  const [nbStart, nb, sharedDm] = sec(c.sections, 2) as [Uint32Array, Uint32Array, Uint16Array];
  const [x, z] = xzToMetres(xz);
  return {
    id,
    x,
    z,
    height: Float32Array.from(hDm, (v) => v / 10),
    area: Float32Array.from(area),
    flags,
    nbStart,
    nb,
    shared: Float32Array.from(sharedDm, (v) => v / 10),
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
