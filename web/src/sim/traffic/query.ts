// The traffic system's tool query (split out of traffic/index.ts): one row per live vehicle; the
// link nearest a point (the editor's spawn tool).
import { rightKerb } from './carriageway';
import type { SimWorld } from '../world';
import { MAN, WAIT, waitRow } from '../waits';
import type { Jams } from './jams';
import type { Junctions } from './junctions';
import { linkPoint, type Links } from './links';
import type { Vehicles } from './vehicles';
import type { NetworkData } from '../data/network';
import { BAN, type Freight } from './freight';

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

/** Vehicles that stand, and what holds them (query 'waits', waits.ts). */
export function trafficWaits(w: SimWorld, V: Vehicles, jams: Jams | null, out: number[][]): void {
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i] || V.far[i]) continue;
    const slot = V.slot[i]!;
    const man =
      V.man[i] === 2 ? MAN.standBy : V.man[i] ? (jams?.how(i) ?? MAN.go) : V.esc[i] ? MAN.escape : 0;
    if (V.v[i]! > 0.3 && !man) continue;
    waitRow(w, out, slot, V.stopT[i]!, man ? WAIT.plan : V.why[i]!, V.whySlot[i]!, man);
  }
}

/** Tools (query 'link:<id>'): a link's edge, ends, class and the links leaving its end node. */
export function linkInfo(net: NetworkData, L: Links, l: number): unknown {
  if (l < 0 || l >= L.n) return null;
  const end = (m: number) => ({
    link: m,
    edge: m >> 1,
    valid: L.valid[m],
    cls: L.cls[m],
    lanes: L.lanes[m],
    offset0: L.offset0[m],
    len: Math.round(L.length[m]! * 10) / 10,
    from: [Math.round(net.nodeX[L.from[m]!]!), Math.round(net.nodeZ[L.from[m]!]!)],
    to: [Math.round(net.nodeX[L.to[m]!]!), Math.round(net.nodeZ[L.to[m]!]!)],
    toFlags: net.nodeFlags[L.to[m]!],
  });
  const b = L.to[l]!;
  const out = [];
  for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) out.push(end(L.outList[k]!));
  const into = [];
  for (let k = L.inStart[b]!; k < L.inStart[b + 1]!; k++) into.push(end(L.inList[k]!));
  // its line over the first and last 16 m: [s, x, z, heading]
  const pts: number[][] = [];
  const pt = new Float64Array(5);
  const len = L.length[l]!;
  for (const s of [0, 2, 4, 6, 8, 12, 16, len - 16, len - 12, len - 8, len - 6, len - 4, len - 2, len]) {
    if (s < 0 || s > len) continue;
    linkPoint(net, L, l, s, 0, 0, pt);
    pts.push([s, pt[0]!, pt[2]!, pt[3]!].map((v) => Math.round(v * 100) / 100));
  }
  return { ...end(l), out, into, edgeFlags: net.edgeFlags[l >> 1], pts };
}

/**
 * Tools (query 'links-near:x,z,r'): links with an end node within r m, valid or not, as
 * [link, valid, node, from, to, edge flags, access, lanes].
 */
export function linksNear(net: NetworkData, L: Links, x: number, z: number, r: number): unknown {
  const out: number[][] = [];
  for (let l = 0; l < L.n; l++) {
    for (const nd of [net.edgeFrom[l >> 1]!, net.edgeTo[l >> 1]!])
      if (Math.hypot(net.nodeX[nd]! - x, net.nodeZ[nd]! - z) < r) {
        out.push([
          l,
          L.valid[l]!,
          nd,
          L.from[l]!,
          L.to[l]!,
          net.edgeFlags[l >> 1]!,
          net.access?.[l >> 1] ?? -1,
          L.lanes[l]!,
        ]);
        break;
      }
  }
  return out;
}

/** Road vertices near a spot (tools: cars above or under the street): [edge, class, flags, x, z, y or -1, vflags]. */
export function vertsNear(net: NetworkData, x: number, z: number, r: number): number[][] {
  const out: number[][] = [];
  for (let e = 0; e < net.edgeCls.length; e++)
    for (let k = net.vertStart[e]!; k < net.vertStart[e + 1]!; k++)
      if (Math.hypot(net.vx[k]! - x, net.vz[k]! - z) < r) {
        const y = net.vy[k]!;
        out.push([
          e,
          net.edgeCls[e]!,
          net.edgeFlags[e]!,
          Math.round(net.vx[k]! * 10) / 10,
          Math.round(net.vz[k]! * 10) / 10,
          Number.isFinite(y) ? Math.round(y * 100) / 100 : -1,
          net.vflags[k]!,
        ]);
      }
  return out;
}

/**
 * The street point nearest a spot, for events (world.nearestRoad): x, z, link, its lanes, its direction,
 * the kerbs right and left of its centreline, and the way back and on to its link's ends (m).
 */
export function nearestRoadFn(net: NetworkData, links: Links): NonNullable<SimWorld['nearestRoad']> {
  const near = new Float64Array(5);
  return (x, z, r, out) => {
    if (!nearestLink(net, links, x, z, r, near)) return false;
    const l = near[0]!;
    const s = near[1]!;
    linkPoint(net, links, l, Math.min(Math.max(s, 0), links.length[l]!), 0, 0, near);
    out[0] = near[0]!;
    out[1] = near[2]!;
    if (out.length > 9) out[9] = near[1]!;
    out[2] = l;
    out[3] = links.lanes[l]!;
    out[4] = near[3]!;
    out[5] = rightKerb(links, l);
    out[6] = links.valid[l ^ 1] ? rightKerb(links, l ^ 1) : out[5]!;
    out[7] = Math.min(Math.max(s, 0), links.length[l]!);
    out[8] = links.length[l]! - out[7]!;
    return true;
  };
}

/** Barred lorries (tools, query 'lorries'): [slot, kind, link, access bits, permit, keep, hold]. */
export function lorryRows(net: NetworkData, V: Vehicles, F: Freight): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < V.n; i++)
    if (V.alive[i] && BAN[V.kind[i]!])
      out.push([
        V.slot[i]!,
        V.kind[i]!,
        V.link[i]!,
        net.access?.[V.link[i]! >> 1] ?? -1,
        F.permit[V.slot[i]!]!,
        V.keep[i]!,
        V.hold[i]!,
      ]);
  return out;
}
