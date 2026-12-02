// Micro-simulated vehicles: structure-of-arrays state, and the per-tick ordering by lane and
// position that gives each vehicle its leader (counting sort by lane, insertion sort by s).
import type { Links } from './links';

export class Vehicles {
  readonly cap: number;
  /** High-water mark of used indices. */
  n = 0;
  live = 0;
  readonly alive: Uint8Array;
  readonly slot: Int32Array;
  readonly kind: Uint8Array;
  readonly link: Int32Array;
  readonly lane: Uint8Array;
  readonly s: Float32Array;
  readonly v: Float32Array;
  readonly len: Float32Array;
  /** Desired speed as a share of the limit (drivers differ). */
  readonly v0f: Float32Array;
  /** Current lateral offset (m right of the centreline); eases to the lane centre. */
  readonly lat: Float32Array;
  readonly heading: Float32Array;
  readonly next: Int32Array;
  readonly hint: Int32Array;
  /** Seconds waiting (stopped at a junction, or stuck). */
  readonly wait: Float32Array;
  /** Parking space reserved by a car about to park (parking.ts), or -1. */
  readonly park: Int32Array;
  /** Reservations of removed vehicles, for the parking system to release. */
  readonly cancelled: Int32Array;
  cancelledN = 0;
  private readonly free: Int32Array;
  private freeTop = 0;
  // ordering
  order: Int32Array;
  laneStart: Int32Array;
  /** Index of each vehicle in `order`. */
  readonly rank: Int32Array;

  constructor(cap: number, laneKeys: number) {
    this.cap = cap;
    this.alive = new Uint8Array(cap);
    this.slot = new Int32Array(cap).fill(-1);
    this.kind = new Uint8Array(cap);
    this.link = new Int32Array(cap);
    this.lane = new Uint8Array(cap);
    this.s = new Float32Array(cap);
    this.v = new Float32Array(cap);
    this.len = new Float32Array(cap);
    this.v0f = new Float32Array(cap);
    this.lat = new Float32Array(cap);
    this.heading = new Float32Array(cap);
    this.next = new Int32Array(cap).fill(-1);
    this.hint = new Int32Array(cap);
    this.wait = new Float32Array(cap);
    this.park = new Int32Array(cap).fill(-1);
    this.cancelled = new Int32Array(cap);
    this.free = new Int32Array(cap);
    this.order = new Int32Array(cap);
    this.rank = new Int32Array(cap);
    this.laneStart = new Int32Array(laneKeys + 1);
  }

  add(): number {
    let i: number;
    if (this.freeTop > 0) i = this.free[--this.freeTop]!;
    else if (this.n < this.cap) i = this.n++;
    else return -1;
    this.alive[i] = 1;
    this.next[i] = -1;
    this.wait[i] = 0;
    this.hint[i] = 0;
    this.park[i] = -1;
    this.live++;
    return i;
  }

  remove(i: number): void {
    if (!this.alive[i]) return;
    this.alive[i] = 0;
    this.slot[i] = -1;
    if (this.park[i]! >= 0) {
      this.cancelled[this.cancelledN++] = this.park[i]!;
      this.park[i] = -1;
    }
    this.free[this.freeTop++] = i;
    this.live--;
  }

  /** Order all live vehicles by lane key, then by s ascending (back to front). */
  sort(links: Links): void {
    const ls = this.laneStart;
    ls.fill(0);
    for (let i = 0; i < this.n; i++) {
      if (this.alive[i]) ls[links.laneBase[this.link[i]!]! + this.lane[i]! + 1]!++;
    }
    for (let k = 0; k + 1 < ls.length; k++) ls[k + 1]! += ls[k]!;
    // fill using rank as a temporary cursor per lane: reuse `rank` after
    const cursor = this.rank;
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i]) continue;
      const key = links.laneBase[this.link[i]!]! + this.lane[i]!;
      // place at the end of the lane's filled part: count placed so far is tracked in laneStart shift
      cursor[i] = key;
    }
    const fill = this.fillPos(ls.length);
    fill.set(ls);
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i]) continue;
      this.order[fill[cursor[i]!]!++] = i;
    }
    // insertion sort by s inside each lane (nearly sorted from the last tick)
    const o = this.order;
    const s = this.s;
    const total = ls[ls.length - 1]!;
    for (let a = 1; a < total; a++) {
      const x = o[a]!;
      const key = links.laneBase[this.link[x]!]! + this.lane[x]!;
      const lo = ls[key]!;
      let b = a - 1;
      while (b >= lo && s[o[b]!]! > s[x]!) {
        o[b + 1] = o[b]!;
        b--;
      }
      o[b + 1] = x;
    }
    for (let a = 0; a < total; a++) this.rank[o[a]!] = a;
  }

  private fillBuf = new Int32Array(0);
  private fillPos(n: number): Int32Array {
    if (this.fillBuf.length < n) this.fillBuf = new Int32Array(n);
    return this.fillBuf;
  }
}
