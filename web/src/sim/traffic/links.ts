// Directed links built from network edges: edge e gives link 2e (from → to) and, unless it is
// one-way, link 2e + 1 (to → from). Lanes are counted per link; lane 0 is the kerb lane (right-hand
// traffic). A spatial grid of link bounding boxes finds the links under the LOD window.
import { edgeRemoved } from '../data/edit-network';
import { EDGE_ONEWAY, EDGE_TUNNEL, type NetworkData } from '../data/network';

export const LANE_W = 3.2;
export const GRID = 100; // m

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

/** True if the link runs in a tunnel (agents on it are drawn only in the x-ray view). */
export function linkTunnel(net: NetworkData, l: number): boolean {
  return (net.edgeFlags[l >> 1]! & EDGE_TUNNEL) !== 0;
}

/** Vertex flags (pack/sim_heights.py): on a bridge deck, under COVER_M of ground (pack/under.py). */
export const VF_DECK = 1;
export const VF_UNDER = 2;
/** On a deck high over the ground under it (pack/sim_heights.py V_HIGH). */
export const VF_HIGH = 16;

/**
 * The level (agents.ts LEVEL_*) of segment `i` (linkPoint's out[4]) of link l: underground where both
 * its vertices are (a tunnel edge's vertices near a mouth are not: the vehicle is still in the
 * cutting), else the surface.
 */
export function segLevel(net: NetworkData, l: number, i: number): number {
  const e = l >> 1;
  const a = net.vertStart[e]!;
  const p = a + Math.min(Math.max(i | 0, 0), Math.max(net.vertStart[e + 1]! - 2 - a, 0));
  const f = net.vflags[p]! & net.vflags[p + 1]!;
  return f & VF_UNDER && net.edgeFlags[e]! & EDGE_TUNNEL ? 1 : 0;
}

/** 1 where both vertices of segment `i` of link l are on a high deck (VF_HIGH), else 0. */
export function segHigh(net: NetworkData, l: number, i: number): number {
  const e = l >> 1;
  const a = net.vertStart[e]!;
  const p = a + Math.min(Math.max(i | 0, 0), Math.max(net.vertStart[e + 1]! - 2 - a, 0));
  return net.vflags[p]! & net.vflags[p + 1]! & VF_HIGH ? 1 : 0;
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
  // a few steps from the hint (a moving vehicle is on the same or the next segment), else a binary
  // search: a random point (spawn tries) walked long edges from their first vertex
  for (let k = 0; k < 3 && i < segs - 1 && vd[a + i + 1]! < t; k++) i++;
  for (let k = 0; k < 3 && i > 0 && vd[a + i]! > t; k++) i--;
  if ((i < segs - 1 && vd[a + i + 1]! < t) || (i > 0 && vd[a + i]! > t)) {
    // the last segment whose start is at or before t
    let lo = 0;
    let hi = segs - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (vd[a + mid]! <= t) lo = mid;
      else hi = mid - 1;
    }
    i = lo;
  }
  const p = a + i;
  const len = vd[p + 1]! - vd[p]!;
  const f = len > 0 ? Math.min(Math.max((t - vd[p]!) / len, 0), 1) : 0;
  // Edge order throughout; travelling the edge backwards puts the lane on its left (−lat).
  const le = rev ? -lat : lat;
  const last = a + segs;
  // corners are rounded: within CORNER_M of an inner vertex the point follows a quadratic curve from
  // the lane line before the vertex, through its mitred corner, to the line after it, so the heading
  // turns smoothly instead of snapping at the vertex (a car's body pointed one way while it moved the
  // other until its heading caught up: it crabbed sideways at every bend)
  let k = -1;
  let r = 0;
  if (p > a && t - vd[p]! < CORNER_M) {
    k = p;
    r = Math.min(CORNER_M, len / 2, (vd[p]! - vd[p - 1]!) / 2);
    if (t - vd[p]! >= r) k = -1;
  }
  if (k < 0 && p + 1 < last && vd[p + 1]! - t < CORNER_M) {
    k = p + 1;
    r = Math.min(CORNER_M, len / 2, (vd[p + 2]! - vd[p + 1]!) / 2);
    if (vd[p + 1]! - t >= r) k = -1;
  }
  if (k >= 0 && r > 0.05) {
    lanePoint(net, links, k - 1, vd[k]! - r, le, c0);
    lanePoint(net, links, k, vd[k]! + r, le, c2);
    // the corner: the mitred vertex (the end mitre of the segment before it)
    const cx = net.vx[k]! + links.me[2 * (k - 1)]! * le;
    const cz = net.vz[k]! + links.me[2 * (k - 1) + 1]! * le;
    const u = Math.min(Math.max((t - (vd[k]! - r)) / (2 * r), 0), 1);
    const v = 1 - u;
    out[0] = v * v * c0[0]! + 2 * u * v * cx + u * u * c2[0]!;
    out[2] = v * v * c0[1]! + 2 * u * v * cz + u * u * c2[1]!;
    let hx = v * (cx - c0[0]!) + u * (c2[0]! - cx);
    let hz = v * (cz - c0[1]!) + u * (c2[1]! - cz);
    if (hx * hx + hz * hz < 1e-9) {
      hx = net.vx[p + 1]! - net.vx[p]!;
      hz = net.vz[p + 1]! - net.vz[p]!;
    }
    out[3] = rev ? Math.atan2(-hz, -hx) : Math.atan2(hz, hx);
  } else {
    lanePoint(net, links, p, t, le, c0);
    out[0] = c0[0]!;
    out[2] = c0[1]!;
    out[3] = rev ? links.hb[p]! : links.hf[p]!;
  }
  const y0 = net.vy[p]!;
  const y1 = net.vy[p + 1]!;
  out[1] = Number.isNaN(y0) || Number.isNaN(y1) ? NaN : y0 + (y1 - y0) * f;
  out[4] = i;
}

/**
 * Where linkPoint puts the point, for cheap tests (window zones): x in out[0], z in out[2], on the
 * mitred lane line without the corner curve (which keeps within a metre of it near vertices), no
 * heading or height.
 */
export function linkXZ(
  net: NetworkData,
  links: Links,
  l: number,
  s: number,
  lat: number,
  out: Float64Array,
): void {
  const e = l >> 1;
  const a = net.vertStart[e]!;
  const segs = net.vertStart[e + 1]! - 1 - a;
  const vd = links.vd;
  const t = (l & 1) === 1 ? links.length[l]! - s : s;
  let lo = 0;
  let hi = segs - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (vd[a + mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  lanePoint(net, links, a + lo, t, (l & 1) === 1 ? -lat : lat, c0);
  out[0] = c0[0]!;
  out[2] = c0[1]!;
}

/** Corners of a link's polyline are rounded over this far either side of the vertex (m). */
const CORNER_M = 3;
const c0 = new Float64Array(2);
const c2 = new Float64Array(2);
const nrm = new Float64Array(2);

/** Unit right normal of segment q → q + 1 (edge order). */
function segNormal(net: NetworkData, q: number, out: Float64Array): void {
  const dx = net.vx[q + 1]! - net.vx[q]!;
  const dz = net.vz[q + 1]! - net.vz[q]!;
  const d = Math.hypot(dx, dz) || 1;
  out[0] = -dz / d;
  out[1] = dx / d;
}

/**
 * The lane line `le` metres right of the edge's centreline (edge order) at distance t, on segment
 * q → q + 1: the centreline offset with mitred corners, each vertex moved along the bisector of its
 * two segments' normals (links.ms / links.me) and a point between two vertices interpolating their
 * offsets. It used to be offset by its own segment's normal, so an off-centre lane jumped sideways
 * (outer side) or backwards (inner side) at every vertex. Out: x, z.
 */
function lanePoint(
  net: NetworkData,
  links: Links,
  q: number,
  t: number,
  le: number,
  out: Float64Array,
): void {
  const vd = links.vd;
  const len = vd[q + 1]! - vd[q]!;
  const f = len > 0 ? Math.min(Math.max((t - vd[q]!) / len, 0), 1) : 0;
  const dx = net.vx[q + 1]! - net.vx[q]!;
  const dz = net.vz[q + 1]! - net.vz[q]!;
  const sx = net.vx[q]! + links.ms[2 * q]! * le;
  const sz = net.vz[q]! + links.ms[2 * q + 1]! * le;
  const tx = net.vx[q + 1]! + links.me[2 * q]! * le;
  const tz = net.vz[q + 1]! + links.me[2 * q + 1]! * le;
  if ((tx - sx) * dx + (tz - sz) * dz > 0) {
    out[0] = sx + (tx - sx) * f;
    out[1] = sz + (tz - sz) * f;
  } else {
    // the inner side of a bend tighter than the offset: the lane line folds back on itself here, so
    // the point stays put (at the fold's middle) instead of running backwards
    out[0] = (sx + tx) / 2;
    out[1] = (sz + tz) / 2;
  }
}

const mit = new Float64Array(2);

/**
 * Offset direction at a vertex for a lane `lat` = 1 to the right (edge order): the mitre of the
 * travelled segment's unit normal (nx, nz) and the normal of the neighbouring segment o → o + 1
 * (o = -1: none, an end of the edge, which keeps the normal). Very sharp corners are capped (the mitre
 * grows as 1 / cos(half angle)).
 */
function mitre(net: NetworkData, o: number, nx: number, nz: number, out: Float64Array): void {
  out[0] = nx;
  out[1] = nz;
  if (o < 0) return;
  const ddx = net.vx[o + 1]! - net.vx[o]!;
  const ddz = net.vz[o + 1]! - net.vz[o]!;
  const d = Math.hypot(ddx, ddz);
  if (d < 1e-6) return;
  const ox = -ddz / d;
  const oz = ddx / d;
  const den = Math.max(1 + nx * ox + nz * oz, 0.5);
  out[0] = (nx + ox) / den;
  out[1] = (nz + oz) / den;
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
