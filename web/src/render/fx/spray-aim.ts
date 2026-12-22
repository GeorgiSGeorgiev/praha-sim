// Where the water of a jet lands on the burning building as drawn (spray-layer.ts): on a burning window it
// reaches, else on the wall; from a raised ladder onto the roof.
import { hoseAim, monitorAim } from '../../sim/events/fire-aim';
import type { TileManager } from '../tiles/tile-manager';
import type { FireLayer } from './fire-layer';
import { roofAt, wallAt } from './fire-spots';

/** The ladder's water lands this far inside the roof's edge (m), nearest tried first. */
const ROOF_IN_M = [3, 1.5, 5] as const;
/** A jet plays on a burning window for this long (s), then on the next one it reaches. */
const WINDOW_S = 6;
/** Windows this far beside the stretch it reaches (m). */
const BESIDE_M = 4;
/** The water moves over to another place at this rate (1/s). */
const SWING = 1.6;
/** The aim sweeps the stretch of facade the worker found clear, back and forth over this many seconds. */
const SWEEP_S = 14;

export interface JetAim {
  /** The building it plays on (id), its height. */
  id: number;
  height: number;
  /** The ends of the stretch of facade its water reaches (x, z each; sim/events/fire-aim.ts). */
  aim: Float64Array;
  /** The same ends on the building as drawn, x, y, z each: of the monitor's (ladder's) water, of the hose's. */
  ends: Float64Array;
  known: boolean;
  /** Where the two waters land now (x, y, z each). */
  hit: Float64Array;
}

const wall = new Float64Array(2);

/** The ends of what jet j reaches, on the walls (or the roof) as drawn. */
export function jetEnds(
  tiles: TileManager,
  jet: JetAim,
  ux: number,
  uy: number,
  uz: number,
  tip: Float64Array | null,
): void {
  jet.known = true;
  const E = jet.ends;
  const at = wall;
  for (let e = 0; e < 2; e++) {
    const x = jet.aim[2 * e]!;
    const z = jet.aim[2 * e + 1]!;
    for (let h = 0; h < 2; h++) {
      const o = 6 * h + 3 * e;
      E[o] = x;
      E[o + 1] = uy + (h ? hoseAim(jet.height) : monitorAim(jet.height));
      E[o + 2] = z;
      if (wallAt(tiles, jet.id, ux, uz, E[o + 1]!, x, z, at)) {
        E[o] = at[0]!;
        E[o + 2] = at[1]!;
      }
    }
    if (!tip) continue;
    // the ladder's: down onto the roof behind its edge, or at the wall before it when that is higher
    const d = Math.hypot(x - tip[0]!, z - tip[2]!) || 1;
    for (const m of ROOF_IN_M) {
      const rx = x + ((x - tip[0]!) / d) * m;
      const rz = z + ((z - tip[2]!) / d) * m;
      const y = roofAt(tiles, jet.id, rx, rz, tip[1]! + 60);
      if (Number.isNaN(y) || y > tip[1]! + 1) continue;
      E[3 * e] = rx;
      E[3 * e + 1] = y;
      E[3 * e + 2] = rz;
      break;
    }
    if (E[3 * e + 1]! >= tip[1]! - 8) continue;
    if (wallAt(tiles, jet.id, tip[0]!, tip[2]!, tip[1]! - 0.8, x, z, at)) {
      E[3 * e] = at[0]!;
      E[3 * e + 1] = tip[1]! - 0.8;
      E[3 * e + 2] = at[1]!;
    }
  }
}

/**
 * Where water h (0 the monitor's or ladder's, 1 the hose's) of a jet lands now: on the burning window
 * whose turn it is among those it reaches, else sweeping between its ends. Into jet.hit.
 */
export function jetLands(
  fire: FireLayer,
  j: number,
  jet: JetAim,
  h: number,
  top: number,
  t: number,
  dt: number,
  on: number,
): void {
  const E = jet.ends;
  const o = 6 * h;
  const g = 0.5 + 0.5 * Math.sin((t / SWEEP_S) * Math.PI * 2 + j * 1.7);
  let x = E[o]! + (E[o + 3]! - E[o]!) * g;
  let y = E[o + 1]! + (E[o + 4]! - E[o + 1]!) * g;
  let z = E[o + 2]! + (E[o + 5]! - E[o + 2]!) * g;
  if (top > 0) {
    const A = jet.aim;
    const n = Math.floor(t / WINDOW_S + j * 0.37) + j + h;
    const k = fire.windowNear(jet.id, A[0]!, A[1]!, A[2]!, A[3]!, BESIDE_M, top, n);
    const w = k < 0 ? null : fire.windowOf(jet.id, k);
    if (w) {
      const sw = Math.sin(t * 0.9 + j) * w.w * 0.4;
      x = w.x - w.nz * sw;
      y = w.y + Math.sin(t * 0.63 + j) * w.h * 0.3;
      z = w.z + w.nx * sw;
      const H = jet.hit;
      if (on > 0.4 && Math.hypot(H[3 * h]! - x, H[3 * h + 2]! - z) < 1.5) fire.douse(jet.id, k);
    }
  }
  const f = 1 - Math.exp(-SWING * dt);
  const H = jet.hit;
  const q = 3 * h;
  if (Number.isNaN(H[q]!)) H.set([x, y, z], q);
  H[q] = H[q]! + (x - H[q]!) * f;
  H[q + 1] = H[q + 1]! + (y - H[q + 1]!) * f;
  H[q + 2] = H[q + 2]! + (z - H[q + 2]!) * f;
}
