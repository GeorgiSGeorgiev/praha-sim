// Junction conflicts: a vehicle crossing a junction holds a reservation of its movement (in-link →
// out-link) for the moment it needs to clear it. Another vehicle may enter only with a compatible
// movement: following on the same approach, two right turns, or opposite approaches going straight
// or right. Everything else (crossing paths, left turns against oncoming traffic, two flows merging
// into one link) waits at the stop line. After MAX_WAIT_S a waiting vehicle goes anyway, so a rare
// deadlock never blocks the street (vehicles may then overlap briefly: the fail-safe).
import type { NetworkData } from '../data/network';
import type { Links } from './links';

export const TURN_STRAIGHT = 0;
export const TURN_RIGHT = 1;
export const TURN_LEFT = 2;
export const TURN_BACK = 3;

/** Reservations held per node at once. */
const SLOTS = 6;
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
  /** Per node: SLOTS × (in-link, out-link), and when each reservation ends (agent s). */
  private readonly resIn: Int32Array;
  private readonly resOut: Int32Array;
  private readonly resUntil: Float32Array;
  /** Per node: 1 if three or more links meet (a real junction). */
  readonly isJunction: Uint8Array;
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
    this.resUntil = new Float32Array(N * SLOTS);
    this.isJunction = new Uint8Array(N);
    for (let n = 0; n < N; n++) {
      const deg = L.outStart[n + 1]! - L.outStart[n]! + (L.inStart[n + 1]! - L.inStart[n]!);
      // a two-way road through a node counts 4 (2 in, 2 out); a junction has more
      this.isJunction[n] = deg > 4 || (deg > 2 && L.inStart[n + 1]! - L.inStart[n]! >= 2) ? 1 : 0;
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

  /** True if the node at the end of `a` is free for the movement a → b at agent time t. */
  free(a: number, b: number, t: number): boolean {
    const node = this.L.to[a]!;
    if (!this.isJunction[node]) return true;
    const o = node * SLOTS;
    for (let k = 0; k < SLOTS; k++) {
      if (this.resUntil[o + k]! <= t || this.resIn[o + k]! < 0) continue;
      if (!this.compatible(a, b, this.resIn[o + k]!, this.resOut[o + k]!)) return false;
    }
    return true;
  }

  /** A vehicle of length `len` at speed v enters the junction on movement a → b at time t. */
  reserve(a: number, b: number, t: number, len: number, v: number): void {
    const node = this.L.to[a]!;
    if (!this.isJunction[node]) return;
    const o = node * SLOTS;
    const until = t + (BOX_M + len) / Math.max(v, 2.5);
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
    this.resUntil[o + pick] = same ? Math.max(until, this.resUntil[o + pick]!) : until;
  }
}
