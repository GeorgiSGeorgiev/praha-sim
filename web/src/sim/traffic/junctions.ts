// The junctions of the network: which nodes are one, how long their inner links are, where vehicles wait, which way a
// turn goes. A Prague junction is usually several nodes (each carriageway crossing its own) joined by short links: a
// cluster. Who may drive in when is settled by right-of-way.ts.
import type { NetworkData } from '../data/network';
import { LANE_W, type Links } from './links';

export const TURN_STRAIGHT = 0;
export const TURN_RIGHT = 1;
export const TURN_LEFT = 2;
export const TURN_BACK = 3;

/** Junction nodes joined by a link shorter than this are one junction (m). */
const CLUSTER_M = 22;
/** A stop line lies this far before the junction node at least, and at most (m). */
const STOP_BACK_MIN_M = 1;
const STOP_BACK_MAX_M = 6;

/** Unit direction of a link's segment at its start (`end` false) or towards its end. */
export function linkDir(net: NetworkData, l: number, end: boolean, out: Float64Array): void {
  const e = l >> 1;
  const a = net.vertStart[e]!;
  const b = net.vertStart[e + 1]! - 1;
  const rev = (l & 1) === 1;
  // vertices in travel order: forward a..b, reversed b..a
  let p: number;
  let q: number;
  if (end) [p, q] = rev ? [a + 1, a] : [b - 1, b];
  else [p, q] = rev ? [b, b - 1] : [a, a + 1];
  const dx = net.vx[q]! - net.vx[p]!;
  const dz = net.vz[q]! - net.vz[p]!;
  const len = Math.hypot(dx, dz) || 1;
  out[0] = dx / len;
  out[1] = dz / len;
}

/** Roads (edges, both ways of one counted once) that meet at node n. */
export function roadsAt(L: Links, n: number): number {
  let k = L.outStart[n + 1]! - L.outStart[n]!;
  for (let q = L.inStart[n]!; q < L.inStart[n + 1]!; q++) {
    const back = L.inList[q]! ^ 1;
    if (!L.valid[back] || L.from[back] !== n) k++;
  }
  return k;
}

export class Junctions {
  /** Per node: 1 if three or more links meet (a real junction). */
  readonly isJunction: Uint8Array;
  /** Per node: the root node of its junction cluster (itself when alone). */
  readonly cluster: Int32Array;
  /**
   * Per link: how far before its end node a vehicle waits (m): the half-width of the widest other road
   * at the node, so a waiting vehicle's front stays out of the crossing carriageway (it used to wait
   * 1 m before the node centre, inside the junction, in the way of the crossing and merging traffic).
   */
  readonly stopBack: Float32Array;
  /** Per link: unit direction at its start and at its end (x, z). */
  private readonly dirStart: Float32Array;
  private readonly dirEnd: Float32Array;
  private readonly d = new Float64Array(2);

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {
    const N = net.nodeX.length;
    this.isJunction = new Uint8Array(N);
    // roads meet at a junction: three or more of them, two of which lead in. (A two-way road through a
    // node, 2 links in and 2 out, was one too: the light on an arm of a crossing was then a junction of
    // its own, and the crossing got a second set of lights behind it, user 2026-12-22)
    for (let n = 0; n < N; n++)
      this.isJunction[n] = roadsAt(L, n) >= 3 && L.inStart[n + 1]! - L.inStart[n]! >= 2 ? 1 : 0;
    const onRing = new Uint8Array(N);
    for (let l = 0; l < L.n; l++) if (L.round[l]! >= 0) onRing[L.from[l]!] = onRing[L.to[l]!] = 1;
    // clusters: junction nodes joined by short links (union-find, path halving)
    const root = new Int32Array(N);
    for (let n = 0; n < N; n++) root[n] = n;
    const find = (n: number) => {
      while (root[n] !== n) n = root[n] = root[root[n]!]!;
      return n;
    };
    for (let l = 0; l < L.n; l += 2) {
      const e = L.valid[l] ? l : l + 1;
      if (!L.valid[e] || L.length[e]! >= CLUSTER_M) continue;
      const a = L.from[e]!;
      const b = L.to[e]!;
      // (each entry of a roundabout is a junction of its own)
      if (onRing[a] || onRing[b]) continue;
      if (this.isJunction[a] && this.isJunction[b]) root[find(a)] = find(b);
    }
    this.cluster = new Int32Array(N);
    for (let n = 0; n < N; n++) this.cluster[n] = find(n);
    // the widest and second widest road (half-width, m) at each junction node
    const w1 = new Float32Array(N);
    const w2 = new Float32Array(N);
    const w1edge = new Int32Array(N).fill(-1);
    for (let l = 0; l < L.n; l += 2) {
      const lanes = (L.valid[l] ? L.lanes[l]! : 0) + (L.valid[l + 1] ? L.lanes[l + 1]! : 0);
      if (!lanes) continue;
      const half = (lanes * LANE_W) / 2;
      const e = L.valid[l] ? l : l + 1;
      for (const n of [L.from[e]!, L.to[e]!]) {
        if (half > w1[n]!) {
          w2[n] = w1[n]!;
          w1[n] = half;
          w1edge[n] = l >> 1;
        } else if (half > w2[n]!) w2[n] = half;
      }
    }
    this.stopBack = new Float32Array(L.n).fill(STOP_BACK_MIN_M);
    for (let l = 0; l < L.n; l++) {
      const n = L.to[l]!;
      if (!L.valid[l] || !this.isJunction[n] || this.internal(l)) continue;
      const other = w1edge[n] === l >> 1 ? w2[n]! : w1[n]!;
      const back = Math.min(Math.max(other - 1, STOP_BACK_MIN_M), STOP_BACK_MAX_M, 0.35 * L.length[l]!);
      this.stopBack[l] = Math.max(back, STOP_BACK_MIN_M);
    }
    this.dirStart = new Float32Array(L.n * 2);
    this.dirEnd = new Float32Array(L.n * 2);
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l]) continue;
      linkDir(net, l, false, this.d);
      this.dirStart[2 * l] = this.d[0]!;
      this.dirStart[2 * l + 1] = this.d[1]!;
      linkDir(net, l, true, this.d);
      this.dirEnd[2 * l] = this.d[0]!;
      this.dirEnd[2 * l + 1] = this.d[1]!;
    }
  }

  /** Turn from in-link a onto out-link b (x east, z south: a positive cross product is a right turn). */
  turn(a: number, b: number): number {
    const ax = this.dirEnd[2 * a]!;
    const az = this.dirEnd[2 * a + 1]!;
    const bx = this.dirStart[2 * b]!;
    const bz = this.dirStart[2 * b + 1]!;
    const dot = ax * bx + az * bz;
    if (dot > 0.82) return TURN_STRAIGHT; // within ~35°
    if (dot < -0.85) return TURN_BACK;
    return ax * bz - az * bx > 0 ? TURN_RIGHT : TURN_LEFT;
  }

  /**
   * Which side of link n's start the start node of link m lies: > 0 right of n's direction, < 0 left
   * (links joining n side by side, ordered across it).
   */
  sideOf(n: number, m: number): number {
    const a = this.L.from[n]!;
    const b = this.L.from[m]!;
    const dx = this.net.nodeX[b]! - this.net.nodeX[a]!;
    const dz = this.net.nodeZ[b]! - this.net.nodeZ[a]!;
    return this.dirStart[2 * n]! * dz - this.dirStart[2 * n + 1]! * dx;
  }

  /** Out-link b is a left turn, or a turn back, for approach a. */
  turnsLeft(a: number, b: number): boolean {
    const t = this.turn(a, b);
    return t === TURN_LEFT || t === TURN_BACK;
  }

  /** Approaches a and b come towards each other. */
  facing(a: number, b: number): boolean {
    const D = this.dirEnd;
    return D[2 * a]! * D[2 * b]! + D[2 * a + 1]! * D[2 * b + 1]! < -0.7;
  }

  /** Approach b comes from the right of approach a (it travels to a's left). */
  fromRight(a: number, b: number): boolean {
    const D = this.dirEnd;
    return D[2 * b + 1]! * D[2 * a]! - D[2 * b]! * D[2 * a + 1]! < -0.5;
  }

  /** True if link l enters a junction (its end node is one, and it is not inside the cluster). */
  entry(l: number): boolean {
    return this.isJunction[this.L.to[l]!] === 1 && !this.internal(l);
  }

  /** True if link l runs inside one junction cluster (a short link between two of its nodes). */
  internal(l: number): boolean {
    const a = this.L.from[l]!;
    const b = this.L.to[l]!;
    return this.L.length[l]! < CLUSTER_M && this.isJunction[a] === 1 && this.cluster[a] === this.cluster[b];
  }
}
