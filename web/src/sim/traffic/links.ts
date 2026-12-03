// Directed links built from network edges: edge e gives link 2e (from → to) and, unless it is
// one-way, link 2e + 1 (to → from). Lanes are counted per link; lane 0 is the kerb lane (right-hand
// traffic). A spatial grid of link bounding boxes finds the links under the LOD window.
import { EDGE_REMOVED } from '../data/edit-network';
import { EDGE_ONEWAY, EDGE_TUNNEL, type NetworkData } from '../data/network';

export const LANE_W = 3.2;
const GRID = 100; // m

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
  /** Right offset of lane 0's centre from the edge centreline (m), before adding lane × LANE_W. */
  offset0: Float32Array;
  /** Distance of each network vertex from its edge's first vertex (m). */
  vd: Float32Array;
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
    if (net.edgeFlags[e]! & EDGE_REMOVED) continue; // closed in the editor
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
  const laneBase = new Int32Array(n + 1);
  for (let l = 0; l < n; l++) laneBase[l + 1] = laneBase[l]! + lanes[l]!;
  const ids: number[] = [];
  for (let l = 0; l < n; l++) if (valid[l]) ids.push(l);
  const vid = Int32Array.from(ids);
  const N = net.nodeX.length;
  const [outStart, outList] = csr(N, from, vid);
  const [inStart, inList] = csr(N, to, vid);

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

/** True if the link runs in a tunnel (agents on it are drawn only in the x-ray view). */
export function linkTunnel(net: NetworkData, l: number): boolean {
  return (net.edgeFlags[l >> 1]! & EDGE_TUNNEL) !== 0;
}

/** Output of linkPoint: x, y (NaN = drape), z, heading, segment index (cursor for the next call). */
export const POINT_LEN = 5;

/**
 * Point at distance s along link l, `lat` metres right of the centreline (lane offset). `hint` is
 * the edge segment index from the last call (vehicles move steadily, so the search is short).
 */
export function linkPoint(
  net: NetworkData,
  links: Links,
  l: number,
  s: number,
  lat: number,
  hint: number,
  out: Float64Array,
): void {
  const e = l >> 1;
  const rev = (l & 1) === 1;
  const a = net.vertStart[e]!;
  const segs = net.vertStart[e + 1]! - 1 - a;
  const vd = links.vd;
  const t = rev ? links.length[l]! - s : s; // distance from the edge's first vertex
  let i = Math.min(Math.max(hint | 0, 0), segs - 1);
  while (i < segs - 1 && vd[a + i + 1]! < t) i++;
  while (i > 0 && vd[a + i]! > t) i--;
  const p = a + i;
  const len = vd[p + 1]! - vd[p]!;
  const f = len > 0 ? Math.min(Math.max((t - vd[p]!) / len, 0), 1) : 0;
  let dx = net.vx[p + 1]! - net.vx[p]!;
  let dz = net.vz[p + 1]! - net.vz[p]!;
  const x = net.vx[p]! + dx * f;
  const z = net.vz[p]! + dz * f;
  if (rev) {
    dx = -dx;
    dz = -dz;
  }
  const inv = len > 0 ? 1 / len : 0;
  // right of the travel direction (x east, z south): (−dz, dx)
  out[0] = x - dz * inv * lat;
  out[2] = z + dx * inv * lat;
  const y0 = net.vy[p]!;
  const y1 = net.vy[p + 1]!;
  out[1] = Number.isNaN(y0) || Number.isNaN(y1) ? NaN : y0 + (y1 - y0) * f;
  out[3] = Math.atan2(dz, dx);
  out[4] = i;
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
