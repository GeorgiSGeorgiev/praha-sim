// The zebras as they are painted: one crossing is one set of even bars, however many pieces its line has
// in the pedestrian net (user 2026-12-23: "the stripes look uneven": every piece of the line began its own
// bars and left a margin at both of its ends). Crossing edges that go on in each other are joined, the
// line is straightened, and the bars are centred on it: 0.5 m wide, 0.5 m apart, whole ones only.

/** What the lines are made from (sim/data/peds.ts PedNet). */
export interface CrossingNet {
  edgeFrom: ArrayLike<number>;
  edgeTo: ArrayLike<number>;
  edgeCls: ArrayLike<number>;
  vertStart: ArrayLike<number>;
  vx: ArrayLike<number>;
  vz: ArrayLike<number>;
  vy: ArrayLike<number>;
}

/** One straight piece of a zebra: a–b with deck heights; bar k covers [bar0 + k, bar0 + k + 0.5] m from a. */
export interface ZebraPiece {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ya: number;
  yb: number;
  bar0: number;
  bars: number;
}
export interface Zebra {
  edges: number[];
  pieces: ZebraPiece[];
  length: number;
}

/** Walkway type of a crossing (pipeline 06 / peds.bin). */
const CROSSING = 7;
/** Edges join where the line turns less than this (cosine: 40°). */
const JOIN_COS = 0.766;
/** A dead-end stub of footpath this short (m) at a crossing's end is still on the carriageway. */
const STUB_M = 2.5;
/** The line is straightened within this (m). */
const STRAIGHT_M = 0.6;
/** Clear of the kerb at each end, at least (m). */
const MARGIN_M = 0.25;
const BAR_M = 0.5;
const PITCH_M = 1;

export function zebraLines(net: CrossingNet): Zebra[] {
  const at = new Map<number, number[]>();
  const all = new Map<number, number>();
  const note = (n: number, e: number): void => {
    const l = at.get(n);
    if (l) l.push(e);
    else at.set(n, [e]);
  };
  const m = net.edgeFrom.length;
  for (let e = 0; e < m; e++) {
    all.set(net.edgeFrom[e]!, (all.get(net.edgeFrom[e]!) ?? 0) + 1);
    all.set(net.edgeTo[e]!, (all.get(net.edgeTo[e]!) ?? 0) + 1);
  }
  const zebra = new Uint8Array(m);
  for (let e = 0; e < m; e++)
    if (net.edgeCls[e] === CROSSING) {
      zebra[e] = 1;
      note(net.edgeFrom[e]!, e);
      note(net.edgeTo[e]!, e);
    }
  for (let e = 0; e < m; e++) {
    if (zebra[e] || edgeLength(net, e) > STUB_M) continue;
    const a = net.edgeFrom[e]!;
    const b = net.edgeTo[e]!;
    if ((all.get(a) === 1 && at.has(b)) || (all.get(b) === 1 && at.has(a))) {
      note(a, e);
      note(b, e);
    }
  }
  const used = new Uint8Array(m);
  const out: Zebra[] = [];
  for (let e = 0; e < m; e++) {
    if (!zebra[e] || used[e]) continue;
    used[e] = 1;
    const pts: number[] = [];
    for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]!; v++)
      pts.push(net.vx[v]!, net.vz[v]!, net.vy[v]!);
    const edges = [e];
    extend(net, at, used, edges, pts, net.edgeTo[e]!);
    reverse(pts);
    extend(net, at, used, edges, pts, net.edgeFrom[e]!);
    out.push(paint(edges, pts));
  }
  return out;
}

/** Adds the edges that go on from node `n`, the end of `pts` (x, z, y triples). */
function extend(
  net: CrossingNet,
  at: Map<number, number[]>,
  used: Uint8Array,
  edges: number[],
  pts: number[],
  n: number,
): void {
  for (;;) {
    const list = at.get(n)!;
    if (list.length !== 2) return;
    const e = used[list[0]!] ? list[1]! : list[0]!;
    if (used[e]) return;
    const v0 = net.vertStart[e]!;
    const v1 = net.vertStart[e + 1]! - 1;
    const fwd = net.edgeFrom[e] === n;
    const p = pts.length - 3;
    const q = p >= 3 ? p - 3 : p;
    const a = fwd ? v0 : v1;
    const b = fwd ? v0 + 1 : v1 - 1;
    const ux = pts[p]! - pts[q]!;
    const uz = pts[p + 1]! - pts[q + 1]!;
    const wx = net.vx[b]! - net.vx[a]!;
    const wz = net.vz[b]! - net.vz[a]!;
    if (ux * wx + uz * wz < JOIN_COS * Math.hypot(ux, uz) * Math.hypot(wx, wz)) return;
    used[e] = 1;
    edges.push(e);
    if (fwd) for (let v = v0 + 1; v <= v1; v++) pts.push(net.vx[v]!, net.vz[v]!, net.vy[v]!);
    else for (let v = v1 - 1; v >= v0; v--) pts.push(net.vx[v]!, net.vz[v]!, net.vy[v]!);
    n = fwd ? net.edgeTo[e]! : net.edgeFrom[e]!;
  }
}

function reverse(p: number[]): void {
  for (let i = 0, j = p.length - 3; i < j; i += 3, j -= 3)
    for (let k = 0; k < 3; k++) [p[i + k], p[j + k]] = [p[j + k]!, p[i + k]!];
}

function edgeLength(net: CrossingNet, e: number): number {
  let len = 0;
  for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]! - 1; v++)
    len += Math.hypot(net.vx[v + 1]! - net.vx[v]!, net.vz[v + 1]! - net.vz[v]!);
  return len;
}

/** The line straightened (Douglas–Peucker) and the bars centred on its length. */
function paint(edges: number[], pts: number[]): Zebra {
  const keep: number[] = [0];
  simplify(pts, 0, pts.length / 3 - 1, keep);
  const pieces: ZebraPiece[] = [];
  let length = 0;
  for (let k = 0; k + 1 < keep.length; k++) {
    const a = keep[k]! * 3;
    const b = keep[k + 1]! * 3;
    const len = Math.hypot(pts[b]! - pts[a]!, pts[b + 1]! - pts[a + 1]!);
    if (len < 0.05) continue;
    pieces.push({
      ax: pts[a]!,
      az: pts[a + 1]!,
      ya: pts[a + 2]!,
      bx: pts[b]!,
      bz: pts[b + 1]!,
      yb: pts[b + 2]!,
      bar0: -length,
      bars: 0,
    });
    length += len;
  }
  const bars = Math.max(1, Math.floor((length - 2 * MARGIN_M + PITCH_M - BAR_M) / PITCH_M));
  const first = (length - (bars * PITCH_M - (PITCH_M - BAR_M))) / 2;
  for (const p of pieces) {
    p.bar0 += first;
    p.bars = bars;
  }
  return { edges, pieces, length };
}

function simplify(p: number[], i: number, j: number, keep: number[]): void {
  let worst = STRAIGHT_M;
  let at = -1;
  const dx = p[3 * j]! - p[3 * i]!;
  const dz = p[3 * j + 1]! - p[3 * i + 1]!;
  const len = Math.hypot(dx, dz) || 1;
  for (let k = i + 1; k < j; k++) {
    const d = Math.abs((p[3 * k]! - p[3 * i]!) * dz - (p[3 * k + 1]! - p[3 * i + 1]!) * dx) / len;
    if (d > worst) {
      worst = d;
      at = k;
    }
  }
  if (at >= 0) {
    simplify(p, i, at, keep);
    simplify(p, at, j, keep);
  } else keep.push(j);
}
