// What stands at the edge of a street and is not in the grid of bodies: parked cars and houses. A line through
// the street (ways.ts) keeps clear of them.
import type { SimWorld } from '../world';
import type { Links } from './links';
import type { Parking } from './parking';

/** Half the width and the length of a parked car, with a hand's breadth (m). */
const PARKED_W = 1.0;
const PARKED_L = 2.6;

/** A parked car on either kerb of link l reaches into the body at s, `lat`. */
export function parkedAt(
  L: Links,
  K: Parking | null,
  l: number,
  s: number,
  lat: number,
  hl: number,
  hw: number,
): boolean {
  if (!K) return false;
  for (let side = 0; side < 2; side++) {
    const k = side ? l ^ 1 : l;
    if (!L.valid[k]) continue;
    const a = K.spStart[k]!;
    const b = K.spStart[k + 1]!;
    if (a === b || (side ? -lat : lat) + hw < K.kerbLat(k) - PARKED_W) continue;
    if ((side ? -lat : lat) - hw > K.kerbLat(k) + PARKED_W) continue;
    const at = side ? L.length[l]! - s : s;
    for (let q = a; q < b; q++)
      if (K.spSlot[q]! >= 0 && Math.abs(K.spS[q]! - at) < hl + PARKED_L) return true;
  }
  return false;
}

/** A parked car on link l's kerb between s0 and s1. */
export function parkedBeside(K: Parking | null, l: number, s0: number, s1: number): boolean {
  if (!K) return false;
  for (let q = K.spStart[l]!; q < K.spStart[l + 1]!; q++)
    if (K.spSlot[q]! >= 0 && K.spS[q]! + PARKED_L > s0 && K.spS[q]! - PARKED_L < s1) return true;
  return false;
}

/** A house reaches into the body at (x, z), heading h. */
export function houseAt(w: SimWorld, x: number, z: number, h: number, hl: number, hw: number): boolean {
  const B = w.buildings;
  if (!B) return false;
  const c = Math.cos(h);
  const s = Math.sin(h);
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b += 2)
      if (B.at(x + c * hl * a - s * hw * b, z + s * hl * a + c * hw * b, 0.15)) return true;
  return false;
}
