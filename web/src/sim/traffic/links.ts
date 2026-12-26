// Directed links built from network edges: edge e gives link 2e (from → to) and, unless it is
// one-way, link 2e + 1 (to → from). Lanes are counted per link; lane 0 is the kerb lane (right-hand
// traffic). A spatial grid of link bounding boxes finds the links under the LOD window.
import { findRings, type Ring } from './roundabouts';
import { edgeRemoved } from '../data/edit-network';
import { EDGE_ONEWAY, type NetworkData } from '../data/network';

import { LANE_W, mitre, segNormal } from './link-geometry';

export * from './link-geometry';
export const GRID = 100; // m
const nrm = new Float64Array(2);
const mit = new Float64Array(2);

export interface Links {
  n: number;
  /** -1 for the missing reverse of a one-way edge. */
  valid: Uint8Array;
  lanes: Uint8Array;
  /** First lane key of each link (lane keys index per-lane arrays). */
  laneBase: Int32Array;
  laneKeys: number;
  from: Uint32Array;
  to: Uint32Array;
  length: Float32Array;
  speed: Float32Array;
  cls: Uint8Array;
  /** Per link: the roundabout it is part of (-1 none), and all of them (roundabouts.ts). */
  round: Int16Array;
  rings: Ring[];
  /** Right offset of lane 0's centre from the edge centreline (m), before adding lane × LANE_W. */
  offset0: Float32Array;
  /** Distance of each network vertex from its edge's first vertex (m). */
  vd: Float32Array;
  /**
   * Per segment q → q + 1 (indexed by q, edge order): the lane offset direction (x, z) for 1 m right
   * at its start vertex (`ms`) and its end vertex (`me`), mitred with the neighbouring segments
   * (mitre()). Precomputed once: linkPoint ran segNormal and two mitres per call, a third of the tick.
   */
  ms: Float64Array;
  me: Float64Array;
  /** Per segment q → q + 1: its heading in edge order (`hf`) and travelled backwards (`hb`). */
  hf: Float64Array;
  hb: Float64Array;
  /** Out-links per node (CSR). */
  outStart: Int32Array;
  outList: Int32Array;
  /** In-links per node (CSR). */
  inStart: Int32Array;
  inList: Int32Array;
  /** Grid of link ids: cell → links (CSR), cells over [minX, minZ] with `cols` columns. */
  gridStart: Int32Array;
  gridList: Int32Array;
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
}

function csr(nNodes: number, key: Uint32Array, ids: Int32Array): [Int32Array, Int32Array] {
  const start = new Int32Array(nNodes + 1);
  for (let i = 0; i < ids.length; i++) start[key[ids[i]!]! + 1]!++;
  for (let i = 0; i < nNodes; i++) start[i + 1]! += start[i]!;
  const fill = start.slice(0, nNodes);
  const list = new Int32Array(ids.length);
  for (let i = 0; i < ids.length; i++) list[fill[key[ids[i]!]!]!++] = ids[i]!;
  return [start, list];
}

export function buildLinks(net: NetworkData): Links {
  const E = net.edgeFrom.length;
  const n = 2 * E;
  const valid = new Uint8Array(n);
  const lanes = new Uint8Array(n);
  const from = new Uint32Array(n);
  const to = new Uint32Array(n);
  const length = new Float32Array(n);
  const speed = new Float32Array(n);
  const cls = new Uint8Array(n);
  const offset0 = new Float32Array(n);
  for (let e = 0; e < E; e++) {
    if (edgeRemoved(net, e)) continue; // closed in the editor
    const oneway = (net.edgeFlags[e]! & EDGE_ONEWAY) !== 0;
    const fw = Math.max(1, net.lanesFwd[e]!);
    const bw = oneway ? 0 : Math.max(1, net.lanesBwd[e]!);
    for (let d = 0; d < 2; d++) {
      const l = 2 * e + d;
      const nl = d ? bw : fw;
      if (!nl) continue;
      valid[l] = 1;
      lanes[l] = nl;
      from[l] = d ? net.edgeTo[e]! : net.edgeFrom[e]!;
      to[l] = d ? net.edgeFrom[e]! : net.edgeTo[e]!;
      length[l] = net.length[e]!;
      speed[l] = net.speed[e]!;
      cls[l] = net.edgeCls[e]!;
      // one-way: lanes centred on the line; two-way: each direction on its right half
      offset0[l] = oneway ? -((nl - 1) * LANE_W) / 2 : LANE_W / 2;
    }
  }
  const vd = new Float32Array(net.vx.length);
  for (let e = 0; e < E; e++) {
    let acc = 0;
    for (let i = net.vertStart[e]! + 1; i < net.vertStart[e + 1]!; i++) {
      acc += Math.hypot(net.vx[i]! - net.vx[i - 1]!, net.vz[i]! - net.vz[i - 1]!);
      vd[i] = acc;
    }
    // the polyline length is the link length (the stored length may round differently)
    length[2 * e] = length[2 * e + 1] = acc;
  }
  const ms = new Float64Array(2 * net.vx.length);
  const me = new Float64Array(2 * net.vx.length);
  const hf = new Float64Array(net.vx.length);
  const hb = new Float64Array(net.vx.length);
  for (let e = 0; e < E; e++) {
    const first = net.vertStart[e]!;
    const last = net.vertStart[e + 1]! - 1;
    for (let q = first; q < last; q++) {
      const dx = net.vx[q + 1]! - net.vx[q]!;
      const dz = net.vz[q + 1]! - net.vz[q]!;
      hf[q] = Math.atan2(dz, dx);
      hb[q] = Math.atan2(-dz, -dx);
      segNormal(net, q, nrm);
      mitre(net, q > first ? q - 1 : -1, nrm[0]!, nrm[1]!, mit);
      ms[2 * q] = mit[0]!;
      ms[2 * q + 1] = mit[1]!;
      mitre(net, q + 1 < last ? q + 1 : -1, nrm[0]!, nrm[1]!, mit);
      me[2 * q] = mit[0]!;
      me[2 * q + 1] = mit[1]!;
    }
  }
  const laneBase = new Int32Array(n + 1);
  for (let l = 0; l < n; l++) laneBase[l + 1] = laneBase[l]! + lanes[l]!;
  const ids: number[] = [];
  for (let l = 0; l < n; l++) if (valid[l]) ids.push(l);
  const vid = Int32Array.from(ids);
  const N = net.nodeX.length;
  const [outStart, outList] = csr(N, from, vid);
  const [inStart, inList] = csr(N, to, vid);
  const { rings, round } = findRings(net, {
    n,
    valid,
    from,
    to,
    length,
    lanes,
    speed,
    inStart,
    inList,
    outStart,
    outList,
  });

  // grid over edge bounding boxes (both directions share an edge's cells)
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < net.vx.length; i++) {
    minX = Math.min(minX, net.vx[i]!);
    minZ = Math.min(minZ, net.vz[i]!);
    maxX = Math.max(maxX, net.vx[i]!);
    maxZ = Math.max(maxZ, net.vz[i]!);
  }
  if (!Number.isFinite(minX)) minX = minZ = maxX = maxZ = 0;
  const cols = Math.max(1, Math.ceil((maxX - minX) / GRID) + 1);
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / GRID) + 1);
  const cellLinks: number[][] = Array.from({ length: cols * rows }, () => []);
  for (let e = 0; e < E; e++) {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let i = net.vertStart[e]!; i < net.vertStart[e + 1]!; i++) {
      x0 = Math.min(x0, net.vx[i]!);
      z0 = Math.min(z0, net.vz[i]!);
      x1 = Math.max(x1, net.vx[i]!);
      z1 = Math.max(z1, net.vz[i]!);
    }
    const c0 = Math.floor((x0 - minX) / GRID);
    const c1 = Math.floor((x1 - minX) / GRID);
    const r0 = Math.floor((z0 - minZ) / GRID);
    const r1 = Math.floor((z1 - minZ) / GRID);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        for (let d = 0; d < 2; d++) if (valid[2 * e + d]) cellLinks[r * cols + c]!.push(2 * e + d);
      }
  }
  const gridStart = new Int32Array(cols * rows + 1);
  for (let i = 0; i < cellLinks.length; i++) gridStart[i + 1] = gridStart[i]! + cellLinks[i]!.length;
  const gridList = new Int32Array(gridStart[cols * rows]!);
  for (let i = 0; i < cellLinks.length; i++) gridList.set(cellLinks[i]!, gridStart[i]!);

  return {
    round,
    rings,
    n,
    valid,
    lanes,
    laneBase,
    laneKeys: laneBase[n]!,
    from,
    to,
    length,
    speed,
    cls,
    offset0,
    vd,
    ms,
    me,
    hf,
    hb,
    outStart,
    outList,
    inStart,
    inList,
    gridStart,
    gridList,
    minX,
    minZ,
    cols,
    rows,
  };
}

/**
 * Links whose grid cells overlap the box [minX, minZ, maxX, maxZ] into `list` (each once: `stamp`
 * holds the generation that last listed a link). Returns the count.
 */
export function collectLinks(
  L: Links,
  b: ArrayLike<number>,
  stamp: Uint32Array,
  gen: number,
  list: Int32Array,
): number {
  let n = 0;
  const c0 = Math.max(0, Math.floor((b[0]! - L.minX) / GRID));
  const c1 = Math.min(L.cols - 1, Math.floor((b[2]! - L.minX) / GRID));
  const r0 = Math.max(0, Math.floor((b[1]! - L.minZ) / GRID));
  const r1 = Math.min(L.rows - 1, Math.floor((b[3]! - L.minZ) / GRID));
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      const cell = r * L.cols + c;
      for (let k = L.gridStart[cell]!; k < L.gridStart[cell + 1]!; k++) {
        const l = L.gridList[k]!;
        if (stamp[l] === gen) continue;
        stamp[l] = gen;
        list[n++] = l;
      }
    }
  return n;
}
