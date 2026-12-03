// Junction conflicts: a vehicle crossing a junction holds a reservation of its movement (in-link →
// out-link) for the moment it needs to clear it. Another vehicle may enter only with a compatible
// movement: following on the same approach, two right turns, or opposite approaches going straight
// or right. Everything else (crossing paths, left turns against oncoming traffic, two flows merging
// into one link) waits at the stop line. After MAX_WAIT_S a waiting vehicle goes anyway, so a rare
// deadlock never blocks the street (vehicles may then overlap briefly: the fail-safe).
// Since 2026-12-03 (user items 3 and 7):
// - reservations are held per junction *cluster*, not per OSM node: a Prague junction is usually
//   several nodes (each carriageway crossing its own) joined by short links, and movements through
//   different nodes of one junction used to ignore each other and drive through each other;
// - a vehicle already inside the cluster (on one of its short internal links) never stops there, and
//   its own reservations never block it;
// - a reservation is held while the vehicle's rear is still in the box (`hold`), not just for an
//   estimated time, so a slow vehicle is not run into by the next movement.
import type { NetworkData } from '../data/network';
import type { Links } from './links';

export const TURN_STRAIGHT = 0;
export const TURN_RIGHT = 1;
export const TURN_LEFT = 2;
export const TURN_BACK = 3;

/** Reservations held per junction cluster at once. */
const SLOTS = 10;
/** Junction nodes joined by a link shorter than this are one junction (m). */
const CLUSTER_M = 22;
/** A vehicle waiting this long at a junction enters anyway (s). */
export const JUNCTION_MAX_WAIT_S = 10;
/** Size of the junction area a crossing vehicle must clear (m), on top of its own length. */
const BOX_M = 14;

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

export class Junctions {
  /** Per cluster root: SLOTS × (in-link, out-link, vehicle), and when each reservation ends (agent s). */
  private readonly resIn: Int32Array;
  private readonly resOut: Int32Array;
  private readonly resVeh: Int32Array;
  private readonly resUntil: Float32Array;
  /** Per node: 1 if three or more links meet (a real junction). */
  readonly isJunction: Uint8Array;
  /** Per node: the root node of its junction cluster (itself when alone). */
  readonly cluster: Int32Array;
  /** Per cluster root: the length of its internal links (m), added to the box a vehicle must clear. */
  private readonly extent: Float32Array;
  /** Per link: unit direction at its start and at its end (x, z). */
  private readonly dirStart: Float32Array;
  private readonly dirEnd: Float32Array;
  private readonly d = new Float64Array(2);

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {
    const N = net.nodeX.length;
    this.resIn = new Int32Array(N * SLOTS).fill(-1);
    this.resOut = new Int32Array(N * SLOTS).fill(-1);
    this.resVeh = new Int32Array(N * SLOTS).fill(-1);
    this.resUntil = new Float32Array(N * SLOTS);
    this.isJunction = new Uint8Array(N);
    for (let n = 0; n < N; n++) {
      const deg = L.outStart[n + 1]! - L.outStart[n]! + (L.inStart[n + 1]! - L.inStart[n]!);
      // a two-way road through a node counts 4 (2 in, 2 out); a junction has more
      this.isJunction[n] = deg > 4 || (deg > 2 && L.inStart[n + 1]! - L.inStart[n]! >= 2) ? 1 : 0;
    }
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
      if (this.isJunction[a] && this.isJunction[b]) root[find(a)] = find(b);
    }
    this.cluster = new Int32Array(N);
    this.extent = new Float32Array(N);
    for (let n = 0; n < N; n++) this.cluster[n] = find(n);
    for (let l = 0; l < L.n; l += 2) {
      const e = L.valid[l] ? l : l + 1;
      if (L.valid[e] && this.internal(e)) this.extent[this.cluster[L.from[e]!]!]! += L.length[e]!;
    }
    for (let n = 0; n < N; n++) this.extent[n] = Math.min(this.extent[n]!, 40);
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

  /** Can movement (a → b) run at the same time as (c → d)? */
  compatible(a: number, b: number, c: number, d: number): boolean {
    if (a === c) return true; // the same approach: just following
    if (b === d) return false; // merging into one link
    const ta = this.turn(a, b);
    const tc = this.turn(c, d);
    if (ta === TURN_RIGHT && tc === TURN_RIGHT) return true;
    const opposite =
      this.dirEnd[2 * a]! * this.dirEnd[2 * c]! + this.dirEnd[2 * a + 1]! * this.dirEnd[2 * c + 1]! < -0.7;
    return opposite && ta !== TURN_LEFT && tc !== TURN_LEFT && ta !== TURN_BACK && tc !== TURN_BACK;
  }

  /** True if link l runs inside one junction cluster (a short link between two of its nodes). */
  internal(l: number): boolean {
    const a = this.L.from[l]!;
    const b = this.L.to[l]!;
    return this.L.length[l]! < CLUSTER_M && this.isJunction[a] === 1 && this.cluster[a] === this.cluster[b];
  }

  /**
   * True if the junction at the end of `a` is free for vehicle `veh`'s movement a → b at agent time
   * t. A vehicle already inside the junction (on an internal link) goes on.
   */
  free(a: number, b: number, t: number, veh = -1): boolean {
    const node = this.L.to[a]!;
    if (!this.isJunction[node] || this.internal(a)) return true;
    const o = this.cluster[node]! * SLOTS;
    for (let k = 0; k < SLOTS; k++) {
      if (this.resUntil[o + k]! <= t || this.resIn[o + k]! < 0) continue;
      if (veh >= 0 && this.resVeh[o + k] === veh) continue;
      if (!this.compatible(a, b, this.resIn[o + k]!, this.resOut[o + k]!)) return false;
    }
    return true;
  }

  /** Vehicle `veh` of length `len` at speed v enters the junction on movement a → b at time t. */
  reserve(a: number, b: number, t: number, len: number, v: number, veh = -1): void {
    const node = this.L.to[a]!;
    if (!this.isJunction[node]) return;
    const c = this.cluster[node]!;
    const o = c * SLOTS;
    const until = t + (BOX_M + this.extent[c]! + len) / Math.max(v, 2.5);
    // the same movement extends its reservation; else the first expired slot (or the oldest)
    let pick = -1;
    let oldest = Infinity;
    for (let k = 0; k < SLOTS; k++) {
      if (this.resIn[o + k] === a && this.resOut[o + k] === b) {
        pick = k;
        break;
      }
      const u = this.resUntil[o + k]!;
      if (u <= t) {
        pick = k;
        break;
      }
      if (u < oldest) {
        oldest = u;
        pick = k;
      }
    }
    const same = this.resIn[o + pick] === a && this.resOut[o + pick] === b;
    this.resIn[o + pick] = a;
    this.resOut[o + pick] = b;
    this.resVeh[o + pick] = veh;
    this.resUntil[o + pick] = same ? Math.max(until, this.resUntil[o + pick]!) : until;
  }

  /** Keep vehicle `veh`'s movement a → b reserved for another `s` seconds (its rear is still in the box). */
  hold(a: number, b: number, t: number, veh: number, s = 1): void {
    const node = this.L.to[a]!;
    if (!this.isJunction[node]) return;
    const o = this.cluster[node]! * SLOTS;
    for (let k = 0; k < SLOTS; k++)
      if (this.resIn[o + k] === a && this.resOut[o + k] === b) {
        this.resUntil[o + k] = Math.max(this.resUntil[o + k]!, t + s);
        this.resVeh[o + k] = veh;
        return;
      }
  }
}
