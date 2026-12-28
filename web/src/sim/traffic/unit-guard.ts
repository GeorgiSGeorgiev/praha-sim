// No vehicle is ever drawn into a unit (user 2026-12-22: "when the police arrived, it crashed into the
// fire engine"). Following and sensing look along a vehicle's path; a unit edging across to its stand, or
// squeezing by another one on a narrow street, touched the body beside it. So a unit's next pose, and that
// of a car going round one, is checked against the exact bodies of the units, and a step into one is not
// taken. Units are few: a couple of tests per tick.
import { isUnitKind, KIND_LOOK } from '../kinds';
import { overlap } from '../obb';
import type { SimWorld } from '../world';
import { standsLong } from './merge';
import type { Vehicles } from './vehicles';

/** Bodies keep this far apart (m). */
const CLEAR_M = 0.3;

let list = new Int32Array(64);
let n = 0;

/** Collects the units of this tick, and what stands held: crashed, checked by the police, unloading (before placing). */
export function gatherUnits(V: Vehicles): void {
  n = 0;
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i] || !(isUnitKind(V.kind[i]!) || standsLong(V, i))) continue;
    if (n === list.length) {
      const more = new Int32Array(2 * n);
      more.set(list);
      list = more;
    }
    list[n++] = i;
  }
}

/** Would vehicle i at (x, z), heading h, come into another unit's body, nearer to it than it is now? */
export function intoUnit(w: SimWorld, V: Vehicles, i: number, x: number, z: number, h: number): boolean {
  const P = w.agents.pos;
  const a = KIND_LOOK[V.kind[i]!]!;
  const o = V.slot[i]! * 4;
  for (let q = 0; q < n; q++) {
    const j = list[q]!;
    if (j === i || !V.alive[j]) continue;
    const p = V.slot[j]! * 4;
    const bx = P[p]!;
    const bz = P[p + 2]!;
    if (Math.abs(bx - x) > 16 || Math.abs(bz - z) > 16) continue;
    if (w.agents.level[V.slot[j]!] !== w.agents.level[V.slot[i]!]) continue;
    const b = KIND_LOOK[V.kind[j]!]!;
    const hit = overlap(
      x,
      z,
      h,
      a.length / 2 + CLEAR_M,
      a.width / 2 + CLEAR_M / 2,
      bx,
      bz,
      P[p + 3]!,
      b.length / 2,
      b.width / 2,
    );
    if (!hit) continue;
    // (already touching: it may move apart)
    if (Math.hypot(bx - x, bz - z) > Math.hypot(bx - P[o]!, bz - P[o + 2]!)) continue;
    return true;
  }
  return false;
}
