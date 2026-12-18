// Tool query `bodies`: every vehicle body within BODIES_R_M of the camera, read in the same tick as
// the traffic rows, so overlap probes compare positions of one moment (the drawn snapshot lags).
import { isPedKind, isSignalKind } from './kinds';
import { FLAG_PARKED } from './protocol';
import type { SimWorld } from './world';

const BODIES_R_M = 400;

/** [slot, kind, x, z, heading, flags, level, half length, half width] per live, unparked vehicle near the camera. */
export function vehicleBodies(w: SimWorld): number[][] {
  const A = w.agents;
  const out: number[][] = [];
  const r2 = BODIES_R_M * BODIES_R_M;
  for (let s = 0; s < A.count; s++) {
    const k = A.kind[s]!;
    if (!A.id[s] || A.flags[s]! & FLAG_PARKED || isPedKind(k) || isSignalKind(k)) continue;
    const x = A.pos[s * 4]!;
    const z = A.pos[s * 4 + 2]!;
    const dx = x - w.window.camX;
    const dz = z - w.window.camZ;
    if (dx * dx + dz * dz > r2) continue;
    out.push([
      s,
      k,
      x,
      z,
      A.pos[s * 4 + 3]!,
      A.flags[s]!,
      A.level[s]!,
      w.obstacles.half[s]!,
      w.obstacles.halfW[s]!,
    ]);
  }
  return out;
}
