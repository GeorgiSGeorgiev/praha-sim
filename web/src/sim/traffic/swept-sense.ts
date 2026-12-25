// What stands on the curve a car is about to drive (bug 3, 2026-12-25). Cars looked straight ahead from their
// nose, also in the middle of a turn: they swung into the flank of a car standing beside the curve, and stood
// for ever before one that their curve would have led past. At a junction, and where two streets part or join,
// a car's own next metres are laid along its path (path.ts) and tried against the bodies round it.
import { KIND } from '../kinds';
import { deeper } from '../obb';
import type { SimWorld } from '../world';
import { halfLen, halfWid } from './drive-plan';
import type { Links } from './links';
import type { TurnPath } from './path';
import type { Vehicles } from './vehicles';

/** Within this of a link's ends (m) the way ahead is looked along like this. */
const ENDS_M = 20;
const STEP_M = 1.2;
/** Always at least this far (m); at speed as far as it takes to stop, braking like this (m/s²). */
const LEAST_M = 3.4;
const BRAKE = 2.2;
/** ... for one crossing its way that moves itself, only what a firm braking needs. */
const FIRM = 4.5;
/** Room beside the body (m). */
const SIDE_M = 0.14;
/** Moving faster than this it may be gone in time (m/s). */
const MOVING = 1.5;

const near = new Int32Array(48);
/** Per body near: the middle distance within which the two can touch, squared (m²). */
const touch = new Float64Array(48);
/** Metres it can get nearer to a body per metre of its path, with what it moves sideways besides (generous). */
const PER_M = 1.5;
const ASIDE_M = 3;
const pt = new Float64Array(5);

export const swept = { found: -1 };

/** Whether vehicle i is where paths bend, part and join. */
export function atBend(V: Vehicles, L: Links, i: number): boolean {
  return V.prev[i]! >= 0 || V.s[i]! - V.len[i]! < ENDS_M || L.length[V.link[i]!]! - V.s[i]! < ENDS_M;
}

/** Clear metres along vehicle i's own path to another vehicle's body (Infinity none; `swept.found` its slot). */
export function sweptAhead(
  w: SimWorld,
  V: Vehicles,
  L: Links,
  path: TurnPath,
  i: number,
  filter: number,
): number {
  const slot = V.slot[i]!;
  const o = slot * 4;
  const P = w.agents.pos;
  const O = w.obstacles;
  swept.found = -1;
  const [x0, z0, h0] = [P[o]!, P[o + 2]!, P[o + 3]!];
  const v = V.v[i]!;
  const range = Math.max(LEAST_M, (v * v) / (2 * BRAKE) + 2.5);
  const firm = Math.max(LEAST_M, (v * v) / (2 * FIRM) + 1.5);
  const hl = halfLen(V, i);
  const hw = halfWid(V, i);
  let n = O.around(x0, z0, range + hl + 2, filter, slot, w.agents.tow[slot]!, w.agents.level[slot]!, near);
  V.close[i] = n;
  // the bodies it cannot reach at all are left out, and the first metres in which it reaches none skipped:
  // most cars near a junction have nothing in their way, and laying the path is what costs
  const own = Math.hypot(hl + SIDE_M, hw + SIDE_M);
  let gap = Infinity;
  let k = 0;
  for (let q = 0; q < n; q++) {
    const s = near[q]!;
    const reach = own + Math.hypot(O.half[s]!, O.halfW[s]!);
    const free = Math.hypot(P[s * 4]! - x0, P[s * 4 + 2]! - z0) - reach;
    if (free > range * PER_M + ASIDE_M) continue;
    if (free < gap) gap = free;
    near[k] = s;
    touch[k++] = reach * reach;
  }
  n = k;
  if (!n) return Infinity;
  const l = V.link[i]!;
  const mid = V.s[i]! - (V.kind[i] === KIND.tractor ? hl : V.len[i]! / 2);
  const lane = V.lane[i]!;
  const end = L.length[l]! + (V.next[i]! >= 0 ? path.turnOut(V.next[i]!) : 0);
  let ex = 0;
  let ez = 0;
  let straight = false;
  for (let d = 0; d <= range && mid + d <= end; d += STEP_M) {
    path.point(
      l,
      mid + d,
      V.lat[i]!,
      lane,
      V.latIn[i]!,
      V.hint[i]!,
      V.prev[i]!,
      V.next[i]!,
      pt,
      V.latNext[i]!,
    );
    if (d === 0) {
      // (it is drawn a little beside its line: it comes back onto it as it drives)
      ex = x0 - pt[0]!;
      ez = z0 - pt[2]!;
      // (further off, as on the wide side of a hairpin: straight on)
      straight = ex * ex + ez * ez > 4;
      while ((d + STEP_M) * PER_M + ASIDE_M < gap) d += STEP_M;
      continue;
    }
    const f = Math.max(0, 1 - d / 6);
    const x = straight ? x0 + Math.cos(h0) * d : pt[0]! + ex * f;
    const z = straight ? z0 + Math.sin(h0) * d : pt[2]! + ez * f;
    if (straight) pt[3] = h0;
    for (let q = 0; q < n; q++) {
      const s = near[q]!;
      const c = s * 4;
      const dx = P[c]! - x;
      const dz = P[c + 2]! - z;
      if (dx * dx + dz * dz > touch[q]!) continue;
      if (d > firm && w.agents.vel[s]! > MOVING && Math.cos(P[c + 3]! - pt[3]!) < 0.5) continue;
      if (
        deeper(x, z, pt[3]!, hl, hw, SIDE_M, x0, z0, h0, P[c]!, P[c + 2]!, P[c + 3]!, O.half[s]!, O.halfW[s]!)
      ) {
        swept.found = s;
        return d - STEP_M;
      }
    }
  }
  return Infinity;
}
