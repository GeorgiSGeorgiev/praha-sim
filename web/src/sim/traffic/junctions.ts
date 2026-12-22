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
import { LANE_W, type Links } from './links';

export const TURN_STRAIGHT = 0;
export const TURN_RIGHT = 1;
export const TURN_LEFT = 2;
export const TURN_BACK = 3;

/** Reservations held per junction cluster at once. */
const SLOTS = 10;
/** Junction nodes joined by a link shorter than this are one junction (m). */
const CLUSTER_M = 22;
/** A vehicle waiting this long at a junction enters anyway (s); it still stops for any car body in the box. */
export const JUNCTION_MAX_WAIT_S = 20;
/** A reservation runs at most this long ahead (s); a vehicle in the box keeps it with hold(). */
const RES_MAX_S = 6;
/** A reservation whose holder has stood this long (s) blocks nobody. */
const HOLDER_STILL_S = 2;
/** A stop line lies this far before the junction node at least, and at most (m). */
const STOP_BACK_MIN_M = 1;
const STOP_BACK_MAX_M = 6;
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
  /** Per cluster root: SLOTS × (in-link, out-link, vehicle), and when each reservation ends (agent s). */
  private readonly resIn: Int32Array;
  private readonly resOut: Int32Array;
  private readonly resVeh: Int32Array;
  /** Per reservation: the lane of the out-link it enters (−1 unknown). */
  private readonly resLane: Int8Array;
  private readonly resUntil: Float32Array;
  /** Per node: 1 if three or more links meet (a real junction). */
  readonly isJunction: Uint8Array;
  /** Per node: the root node of its junction cluster (itself when alone). */
  readonly cluster: Int32Array;
  /** Per cluster root: the length of its internal links (m), added to the box a vehicle must clear. */
  private readonly extent: Float32Array;
  /**
   * Per link: how far before its end node a vehicle waits (m): the half-width of the widest other road
   * at the node, so a waiting vehicle's front stays out of the crossing carriageway (it used to wait
   * 1 m before the node centre, inside the junction, in the way of the crossing and merging traffic).
   */
  readonly stopBack: Float32Array;
  /** Per cluster root: its entry links (CSR). */
  private readonly entStart: Int32Array;
  private readonly entList: Int32Array;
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
    this.resLane = new Int8Array(N * SLOTS).fill(-1);
    this.resUntil = new Float32Array(N * SLOTS);
    this.isJunction = new Uint8Array(N);
    // roads meet at a junction: three or more of them, two of which lead in. (A two-way road through a
    // node, 2 links in and 2 out, was one too: the light on an arm of a crossing was then a junction of
    // its own, and the crossing got a second set of lights behind it, user 2026-12-22)
    for (let n = 0; n < N; n++)
      this.isJunction[n] = roadsAt(L, n) >= 3 && L.inStart[n + 1]! - L.inStart[n]! >= 2 ? 1 : 0;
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
    // entries of each cluster (links into one of its nodes from outside), for oncoming()
    const cnt = new Int32Array(N + 1);
    for (let l = 0; l < L.n; l++) if (L.valid[l] && this.entry(l)) cnt[this.cluster[L.to[l]!]! + 1]!++;
    for (let n = 0; n < N; n++) cnt[n + 1] = cnt[n + 1]! + cnt[n]!;
    this.entStart = cnt.slice();
    this.entList = new Int32Array(cnt[N]!);
    for (let l = 0; l < L.n; l++)
      if (L.valid[l] && this.entry(l)) this.entList[cnt[this.cluster[L.to[l]!]!]!++] = l;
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

  /** Can movement (a → b) run at the same time as (c → d)? */
  compatible(a: number, b: number, c: number, d: number, la = -1, lc = -1): boolean {
    if (a === c) return true; // the same approach: just following
    // into one link: a conflict, unless into different lanes and neither turns left across the other
    // (a car turning right into the kerb lane of a road of two lanes, its fast lane going straight on:
    // the fast lane stopped for every car turning in, user 2026-12-17)
    if (b === d) {
      if (la < 0 || lc < 0 || la === lc) return false;
      const ta = this.turn(a, b);
      const tc = this.turn(c, d);
      return ta !== TURN_LEFT && ta !== TURN_BACK && tc !== TURN_LEFT && tc !== TURN_BACK;
    }
    const ta = this.turn(a, b);
    const tc = this.turn(c, d);
    if (ta === TURN_RIGHT && tc === TURN_RIGHT) return true;
    const opposite =
      this.dirEnd[2 * a]! * this.dirEnd[2 * c]! + this.dirEnd[2 * a + 1]! * this.dirEnd[2 * c + 1]! < -0.7;
    return opposite && ta !== TURN_LEFT && tc !== TURN_LEFT && ta !== TURN_BACK && tc !== TURN_BACK;
  }

  /**
   * An oncoming approach of the junction at the end of `a` (any node of its cluster: a dual
   * carriageway's other half arrives at another node) has a moving vehicle due within `gap` s.
   */
  oncoming(a: number, eta: Float32Array, gap: number): boolean {
    const root = this.cluster[this.L.to[a]!]!;
    const ax = this.dirEnd[2 * a]!;
    const az = this.dirEnd[2 * a + 1]!;
    for (let k = this.entStart[root]!; k < this.entStart[root + 1]!; k++) {
      const m = this.entList[k]!;
      if (m === a || !(eta[m]! < gap)) continue;
      if (ax * this.dirEnd[2 * m]! + az * this.dirEnd[2 * m + 1]! < -0.7) return true;
    }
    return false;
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

  /**
   * True if the junction at the end of `a` is free for vehicle `veh`'s movement a → b at agent time
   * t. A vehicle already inside the junction (on an internal link) goes on.
   */
  free(a: number, b: number, t: number, veh = -1, stopT: Float32Array | null = null, lane = -1): boolean {
    const node = this.L.to[a]!;
    if (!this.isJunction[node] || this.internal(a)) return true;
    const o = this.cluster[node]! * SLOTS;
    for (let k = 0; k < SLOTS; k++) {
      if (this.resUntil[o + k]! <= t || this.resIn[o + k]! < 0) continue;
      if (veh >= 0 && this.resVeh[o + k] === veh) continue;
      // a holder standing still is not crossing: whatever holds it, the space it does not fill is
      // free, and a waiting car's own sensing keeps it out of the holder's body (a car standing in
      // the box waiting for a tram held a car on the tracks, which held the tram: user 2026-12-09)
      const hv = this.resVeh[o + k]!;
      if (stopT && hv >= 0 && stopT[hv]! >= HOLDER_STILL_S) continue;
      if (!this.compatible(a, b, this.resIn[o + k]!, this.resOut[o + k]!, lane, this.resLane[o + k]!)) {
        this.holder = this.resVeh[o + k]!;
        return false;
      }
    }
    return true;
  }

  /** The vehicle whose reservation made the last free() call false (-1 unknown; tools). */
  holder = -1;

  /** Vehicle `veh` of length `len` at speed v enters the junction on movement a → b at time t. */
  reserve(a: number, b: number, t: number, len: number, v: number, veh = -1, lane = -1): void {
    const node = this.L.to[a]!;
    if (!this.isJunction[node]) return;
    const c = this.cluster[node]!;
    const o = c * SLOTS;
    // capped: a slow approach held the box for up to half a minute with nobody in it
    const until = t + Math.min((BOX_M + this.extent[c]! + len) / Math.max(v, 2.5), RES_MAX_S);
    // the same movement into the same lane extends its reservation; else the first expired slot (or the
    // oldest). (Lanes shared one, and once two had used it, it stood for every lane for good: a road
    // joining beside it never found its own lane free, user 2026-12-22)
    let pick = -1;
    let oldest = Infinity;
    for (let k = 0; k < SLOTS; k++) {
      if (this.resIn[o + k] === a && this.resOut[o + k] === b && this.resLane[o + k] === lane) {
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
    const same = this.resIn[o + pick] === a && this.resOut[o + pick] === b && this.resLane[o + pick] === lane;
    this.resIn[o + pick] = a;
    this.resOut[o + pick] = b;
    this.resVeh[o + pick] = veh;
    this.resLane[o + pick] = lane;
    this.resUntil[o + pick] = same ? Math.max(until, this.resUntil[o + pick]!) : until;
  }

  /**
   * Vehicle `veh` waits at the stop line of `a` after all: its reservation from `a` is dropped. It used
   * to stand there holding the box for its whole estimated crossing time, and the crossing flows waited
   * for a car that was itself waiting (junction deadlocks at Národní divadlo, user 2026-12-09).
   */
  release(a: number, veh: number): void {
    const node = this.L.to[a]!;
    if (!this.isJunction[node] || veh < 0) return;
    const o = this.cluster[node]! * SLOTS;
    for (let k = 0; k < SLOTS; k++)
      if (this.resVeh[o + k] === veh && this.resIn[o + k] === a) {
        this.resIn[o + k] = -1;
        this.resOut[o + k] = -1;
        this.resVeh[o + k] = -1;
        this.resUntil[o + k] = 0;
      }
  }

  /** Keep vehicle `veh`'s movement a → b reserved for another `s` seconds (its rear is still in the box). */
  hold(a: number, b: number, t: number, veh: number, s = 1): void {
    const node = this.L.to[a]!;
    if (!this.isJunction[node]) return;
    const o = this.cluster[node]! * SLOTS;
    let at = -1;
    for (let k = 0; k < SLOTS; k++) {
      if (this.resIn[o + k] !== a || this.resOut[o + k] !== b) continue;
      if (at < 0 || this.resVeh[o + k] === veh) at = o + k;
    }
    if (at < 0) return;
    this.resUntil[at] = Math.max(this.resUntil[at]!, t + s);
    this.resVeh[at] = veh;
  }
}
