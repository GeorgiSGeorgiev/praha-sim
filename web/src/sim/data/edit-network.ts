// The editor's road edits (edits/lines.ts) applied to the car network (network.bin): a moved vertex
// moves the road where cars drive, a cut road is closed (`removed`, its links become invalid), a
// drawn road is a new two-way edge joined to the node or road under each end (that road is split
// there). Edge indices of the published network are kept, so its macro flows still line up; new
// edges come after them. Pure (the sim worker and the editor both run it).
import type { LineEdit } from '../../edits/lines';
import { CUT_M, segDist, SNAP_M } from '../../edits/lines';
import type { NetworkData } from './network';

/**
 * True for an edge closed by the editor (no links). Kept apart from the packed edge flags, whose 8 bits
 * are all used: it was flag 128, which is also EDGE_NARROW, so every street too narrow for kerb
 * parking was closed to cars and they vanished at its ends (user 2026-12-16, Vinohradská at Muzeum).
 */
export function edgeRemoved(net: NetworkData, e: number): boolean {
  return !!net.removed && net.removed[e] === 1;
}
/** Road classes cars drive on (pack/lines.py: 9 service; 10 pedestrian and above are not). */
export const MAX_CAR_CLS = 9;
/** A drawn road's end joins a node or road within this distance (the editor snaps it closer). */
export const JOIN_M = 3;
/** Speed limit of a drawn road by class (km/h; pack/lines.py road classes). */
const SPEED_KMH: Record<number, number> = { 1: 80, 2: 60, 3: 50, 4: 50, 5: 50, 6: 40, 7: 30, 8: 20, 9: 20 };

interface Edge {
  from: number;
  to: number;
  id: number;
  cls: number;
  lf: number;
  lb: number;
  speed: number;
  flags: number;
  /** Heavy-vehicle access bits (network.ts ACC_*). */
  access: number;
  removed: boolean;
  length: number;
  x: number[];
  z: number[];
  y: number[];
  f: number[];
  dirty: boolean;
  /** The published edge this is (a piece of), or -1 for a drawn road. */
  origin: number;
}

/** The nearest live edge segment to (x, z) within `max`: [edge, segment, u, distance], or null. */
export function nearestEdge(
  net: NetworkData,
  x: number,
  z: number,
  max: number,
  car = true,
): [number, number, number, number] | null {
  let best = max;
  let out: [number, number, number, number] | null = null;
  const E = net.edgeFrom.length;
  for (let e = 0; e < E; e++) {
    if (car && edgeRemoved(net, e)) continue;
    for (let v = net.vertStart[e]!; v + 1 < net.vertStart[e + 1]!; v++) {
      const ax = net.vx[v]!;
      const az = net.vz[v]!;
      const bx = net.vx[v + 1]!;
      const bz = net.vz[v + 1]!;
      // cheap box reject
      if (Math.min(ax, bx) - best > x || Math.max(ax, bx) + best < x) continue;
      if (Math.min(az, bz) - best > z || Math.max(az, bz) + best < z) continue;
      const [d, u] = segDist(x, z, ax, az, bx, bz);
      if (d < best) {
        best = d;
        out = [e, v - net.vertStart[e]!, u, d];
      }
    }
  }
  return out;
}

/** The edits that change the car network (drawn footways, paths, steps and tracks are not driven). */
export function roadOnly(edits: readonly LineEdit[]): LineEdit[] {
  return edits.filter((e) => e.op !== 'add' || (e.kind === 'road' && e.cls <= MAX_CAR_CLS));
}

/** The network with the road edits applied (the base itself when there are none). */
export function editNetwork(base: NetworkData, edits: readonly LineEdit[]): NetworkData {
  const roadEdits = roadOnly(edits);
  if (!roadEdits.length) return base;
  const nodeX = Array.from(base.nodeX);
  const nodeZ = Array.from(base.nodeZ);
  const nodeFlags = Array.from(base.nodeFlags);
  const nodeId = Array.from(base.nodeId);
  const edges: Edge[] = [];
  for (let e = 0; e < base.edgeFrom.length; e++) {
    const v0 = base.vertStart[e]!;
    const v1 = base.vertStart[e + 1]!;
    edges.push({
      from: base.edgeFrom[e]!,
      to: base.edgeTo[e]!,
      id: base.edgeId[e]!,
      cls: base.edgeCls[e]!,
      lf: base.lanesFwd[e]!,
      lb: base.lanesBwd[e]!,
      speed: base.speed[e]!,
      flags: base.edgeFlags[e]!,
      access: base.access?.[e] ?? 0,
      removed: edgeRemoved(base, e),
      length: base.length[e]!,
      x: Array.from(base.vx.subarray(v0, v1)),
      z: Array.from(base.vz.subarray(v0, v1)),
      y: Array.from(base.vy.subarray(v0, v1)),
      f: Array.from(base.vflags.subarray(v0, v1)),
      dirty: false,
      origin: e,
    });
  }
  const addNode = (x: number, z: number): number => {
    nodeX.push(x);
    nodeZ.push(z);
    nodeFlags.push(0);
    nodeId.push(0);
    return nodeX.length - 1;
  };
  /** Node at (x, z): an existing node, a split of the road there, or a new dead end. */
  const joinAt = (x: number, z: number): number => {
    let bn = -1;
    let bd = JOIN_M;
    for (let n = 0; n < nodeX.length; n++) {
      const d = Math.hypot(nodeX[n]! - x, nodeZ[n]! - z);
      if (d < bd) {
        bd = d;
        bn = n;
      }
    }
    if (bn >= 0) return bn;
    let be = -1;
    let bk = 0;
    let bu = 0;
    bd = JOIN_M;
    for (let e = 0; e < edges.length; e++) {
      const E = edges[e]!;
      if (E.removed) continue;
      for (let k = 0; k + 1 < E.x.length; k++) {
        const [d, u] = segDist(x, z, E.x[k]!, E.z[k]!, E.x[k + 1]!, E.z[k + 1]!);
        if (d < bd) {
          bd = d;
          be = e;
          bk = k;
          bu = u;
        }
      }
    }
    if (be < 0) return addNode(x, z);
    const E = edges[be]!;
    const px = E.x[bk]! + bu * (E.x[bk + 1]! - E.x[bk]!);
    const pz = E.z[bk]! + bu * (E.z[bk + 1]! - E.z[bk]!);
    const py = E.y[bk]! + bu * (E.y[bk + 1]! - E.y[bk]!);
    const n = addNode(px, pz);
    const tail: Edge = {
      ...E,
      from: n,
      x: [px, ...E.x.slice(bk + 1)],
      z: [pz, ...E.z.slice(bk + 1)],
      y: [py, ...E.y.slice(bk + 1)],
      f: [E.f[bk]!, ...E.f.slice(bk + 1)],
      dirty: true,
    };
    E.to = n;
    E.x = [...E.x.slice(0, bk + 1), px];
    E.z = [...E.z.slice(0, bk + 1), pz];
    E.y = [...E.y.slice(0, bk + 1), py];
    E.f = [...E.f.slice(0, bk + 1), E.f[bk]!];
    E.dirty = true;
    edges.push(tail);
    return n;
  };

  for (const ed of roadEdits) {
    if (ed.op === 'move') {
      for (let n = 0; n < nodeX.length; n++)
        if (Math.hypot(nodeX[n]! - ed.x, nodeZ[n]! - ed.z) <= SNAP_M) {
          nodeX[n] = ed.nx;
          nodeZ[n] = ed.nz;
        }
      for (const E of edges)
        for (let k = 0; k < E.x.length; k++)
          if (Math.hypot(E.x[k]! - ed.x, E.z[k]! - ed.z) <= SNAP_M) {
            E.x[k] = ed.nx;
            E.z[k] = ed.nz;
            E.dirty = true;
          }
    } else if (ed.op === 'cut') {
      let best = CUT_M;
      let be = -1;
      for (let e = 0; e < edges.length; e++) {
        const E = edges[e]!;
        if (E.removed) continue;
        for (let k = 0; k + 1 < E.x.length; k++) {
          const [d] = segDist(ed.x, ed.z, E.x[k]!, E.z[k]!, E.x[k + 1]!, E.z[k + 1]!);
          if (d < best) {
            best = d;
            be = e;
          }
        }
      }
      if (be >= 0) edges[be]!.removed = true;
    } else if (ed.op === 'add') {
      const k = ed.pts.length;
      const a = joinAt(ed.pts[0]!, ed.pts[1]!);
      const b = joinAt(ed.pts[k - 2]!, ed.pts[k - 1]!);
      if (a === b) continue;
      const x = [nodeX[a]!];
      const z = [nodeZ[a]!];
      for (let i = 2; i + 2 < k; i += 2) {
        x.push(ed.pts[i]!);
        z.push(ed.pts[i + 1]!);
      }
      x.push(nodeX[b]!);
      z.push(nodeZ[b]!);
      edges.push({
        from: a,
        to: b,
        id: 0,
        cls: ed.cls,
        lf: 1,
        lb: 1,
        speed: (SPEED_KMH[ed.cls] ?? 30) / 3.6,
        flags: 0,
        access: 0,
        removed: false,
        length: 0,
        x,
        z,
        y: x.map(() => NaN),
        f: x.map(() => 0),
        dirty: true,
        origin: -1,
      });
    }
  }
  let nv = 0;
  for (const E of edges) {
    if (E.dirty) {
      let len = 0;
      for (let k = 0; k + 1 < E.x.length; k++)
        len += Math.hypot(E.x[k + 1]! - E.x[k]!, E.z[k + 1]! - E.z[k]!);
      E.length = Math.max(0.5, len);
    }
    nv += E.x.length;
  }
  const out: NetworkData = {
    nodeX: Float32Array.from(nodeX),
    nodeZ: Float32Array.from(nodeZ),
    nodeFlags: Uint8Array.from(nodeFlags),
    nodeId: Uint32Array.from(nodeId),
    edgeFrom: Uint32Array.from(edges, (E) => E.from),
    edgeTo: Uint32Array.from(edges, (E) => E.to),
    edgeId: Uint32Array.from(edges, (E) => E.id),
    edgeCls: Uint8Array.from(edges, (E) => E.cls),
    lanesFwd: Uint8Array.from(edges, (E) => E.lf),
    lanesBwd: Uint8Array.from(edges, (E) => E.lb),
    speed: Float32Array.from(edges, (E) => E.speed),
    edgeFlags: Uint8Array.from(edges, (E) => E.flags),
    access: Uint8Array.from(edges, (E) => E.access),
    removed: Uint8Array.from(edges, (E) => (E.removed ? 1 : 0)),
    length: Float32Array.from(edges, (E) => E.length),
    vertStart: new Uint32Array(edges.length + 1),
    vx: new Float32Array(nv),
    vz: new Float32Array(nv),
    vy: new Float32Array(nv),
    vflags: new Uint8Array(nv),
    origin: Int32Array.from(edges, (E) => E.origin),
  };
  let p = 0;
  edges.forEach((E, e) => {
    out.vertStart[e] = p;
    for (let k = 0; k < E.x.length; k++, p++) {
      out.vx[p] = E.x[k]!;
      out.vz[p] = E.z[k]!;
      out.vy[p] = E.y[k]!;
      out.vflags[p] = E.f[k]!;
    }
  });
  out.vertStart[edges.length] = p;
  return out;
}
