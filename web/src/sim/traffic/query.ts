// The traffic system's tool query (split out of traffic/index.ts): one row per live vehicle; the
// link nearest a point (the editor's spawn tool).
import type { SimWorld } from '../world';
import type { Junctions } from './junctions';
import type { Links } from './links';
import type { Vehicles } from './vehicles';
import type { NetworkData } from '../data/network';

/**
 * The valid link nearest (x, z) within `maxD` m (the editor's spawn tool): out[0] the link, out[1] the
 * distance along it from its start. False if none.
 */
export function nearestLink(
  net: NetworkData,
  L: Links,
  x: number,
  z: number,
  maxD: number,
  out: Float64Array,
): boolean {
  let best = maxD * maxD;
  let bl = -1;
  let bs = 0;
  for (let l = 0; l < L.n; l += 2) {
    const e = l >> 1;
    if (!L.valid[l] && !L.valid[l + 1]) continue;
    let acc = 0;
    for (let k = net.vertStart[e]!; k < net.vertStart[e + 1]! - 1; k++) {
      const ax = net.vx[k]!;
      const az = net.vz[k]!;
      const dx = net.vx[k + 1]! - ax;
      const dz = net.vz[k + 1]! - az;
      const len2 = dx * dx + dz * dz || 1;
      const u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
      const d2 = (ax + u * dx - x) ** 2 + (az + u * dz - z) ** 2;
      if (d2 < best) {
        best = d2;
        bl = L.valid[l] ? l : l + 1;
        bs = acc + u * Math.sqrt(len2);
      }
      acc += Math.sqrt(len2);
    }
  }
  if (bl < 0) return false;
  out[0] = bl;
  out[1] = bl & 1 ? L.length[bl]! - bs : bs; // the reverse link runs from the edge's far end
  out[2] = Math.sqrt(best);
  return true;
}

/**
 * Live vehicles (tools): [index, x, z, heading, kind, link, junction cluster at its end, s, v, wait, prev link,
 * next link, lane, y (0: draped), agent flags, blocking agent slot (-1 none), why held (WHY_*),
 * link length, sensed obstacle's kind, distance and flags (-1 none), own slot, slot of what holds it].
 */
export function trafficRows(w: SimWorld, V: Vehicles, L: Links, J: Junctions): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i]) continue;
    const o = V.slot[i]! * 4;
    const l = V.link[i]!;
    const r = (v: number) => Math.round(v * 100) / 100;
    out.push([
      i,
      r(w.agents.pos[o]!),
      r(w.agents.pos[o + 2]!),
      Math.round(w.agents.pos[o + 3]! * 1000) / 1000,
      V.kind[i]!,
      l,
      J.cluster[L.to[l]!]!,
      r(V.s[i]!),
      r(V.v[i]!),
      r(V.wait[i]!),
      V.prev[i]!,
      V.next[i]!,
      V.lane[i]!,
      r(w.agents.pos[o + 1]!),
      w.agents.flags[V.slot[i]!]!,
      V.blk[i]!,
      V.why[i]!,
      r(L.length[l]!),
      V.obsSlot[i]! >= 0 ? w.agents.kind[V.obsSlot[i]!]! : -1,
      V.obsSlot[i]! >= 0
        ? r(
            Math.hypot(
              w.agents.pos[V.obsSlot[i]! * 4]! - w.agents.pos[o]!,
              w.agents.pos[V.obsSlot[i]! * 4 + 2]! - w.agents.pos[o + 2]!,
            ),
          )
        : -1,
      V.obsSlot[i]! >= 0 ? w.agents.flags[V.obsSlot[i]!]! : -1,
      V.slot[i]!,
      V.whySlot[i]!,
    ]);
  }
  return out;
}
