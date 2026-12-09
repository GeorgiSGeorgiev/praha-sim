// The traffic system's tool query (split out of traffic/index.ts): one row per live vehicle.
import type { SimWorld } from '../world';
import type { Junctions } from './junctions';
import type { Links } from './links';
import type { Vehicles } from './vehicles';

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
