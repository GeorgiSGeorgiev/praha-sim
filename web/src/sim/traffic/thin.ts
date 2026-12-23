// Over budget, the window removes vehicles hidden in the buffer (never in view), on the smallest
// roads first (traffic/window.ts).
import type { NetworkData } from '../data/network';
import { ZONE_OUTSIDE } from '../lod-window';
import type { SimWorld } from '../world';
import type { Links } from './links';
import type { Vehicles } from './vehicles';

/**
 * Two passes: count the hidden vehicles per road class and share the excess over `budget` out from
 * class 9 down, then remove that many per class. `q`: a scratch array, one entry per class. Returns
 * how many were removed.
 */
export function thinHidden(w: SimWorld, V: Vehicles, L: Links, q: Int32Array, budget: number): number {
  const pos = w.agents.pos;
  q.fill(0);
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i]) continue;
    const o = V.slot[i]! * 4;
    if (w.window.hidden(pos[o]!, pos[o + 2]!)) q[L.cls[V.link[i]!]!]!++;
  }
  let excess = V.live - budget;
  for (let cls = 9; cls >= 0; cls--) {
    const take = Math.min(q[cls]!, Math.max(excess, 0));
    q[cls] = take;
    excess -= take;
  }
  let n = 0;
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i]) continue;
    const cls = L.cls[V.link[i]!]!;
    if (q[cls]! <= 0 || V.keep[i]) continue;
    const slot = V.slot[i]!;
    if (!w.window.hidden(pos[slot * 4]!, pos[slot * 4 + 2]!)) continue;
    q[cls]!--;
    w.agents.despawn(slot, false);
    V.remove(i);
    n++;
  }
  return n;
}

/** The window may hold this many times the cars its streets hold by the macro flows, and a few more. */
const OVER = 1.15;
const OVER_MIN = 20;
/** A hidden lane this far over its own share gives cars up (a queue at a red light stays below it). */
const LANE_OVER = 1.5;
const LANE_OVER_MIN = 2;

/**
 * Keeps the number of cars in the window to what the macro flows put on its streets. Lanes in the
 * buffer are topped up to their density as cars drive on, and until 2026-12-23 nothing took cars away
 * again before the budget was reached: after two minutes a window held twice the real number, most of
 * them standing in jams out of view.
 */
export class Balance {
  /** Cars the window's streets should hold, summed over the present and the last lap of its links. */
  private sum = 0;
  private want = Infinity;
  private fresh = false;
  /** Per link: how many of its ends lie in the window, valid for window revision `rev`. */
  private readonly ends: Uint8Array;
  private readonly rev: Int32Array;

  constructor(links: number) {
    this.ends = new Uint8Array(links);
    this.rev = new Int32Array(links).fill(-1);
  }

  /** After a jump: no limit until the links have been counted once. */
  reset(): void {
    this.sum = 0;
    this.want = Infinity;
    this.fresh = false;
  }

  /** The scan starts over at the first link: the sum of a whole lap is the number wanted. */
  lap(): void {
    if (this.fresh) this.want = this.sum;
    this.fresh = true;
    this.sum = 0;
  }

  /** Link l is scanned: its cars count if it starts or ends in the window. */
  count(w: SimWorld, net: NetworkData, L: Links, l: number, dens: number): void {
    const W = w.window;
    if (this.rev[l] !== W.rev) {
      this.rev[l] = W.rev;
      const e = l >> 1;
      const a = net.vertStart[e]!;
      const b = net.vertStart[e + 1]! - 1;
      this.ends[l] =
        (W.zone(net.vx[a]!, net.vz[a]!) !== ZONE_OUTSIDE ? 1 : 0) +
        (W.zone(net.vx[b]!, net.vz[b]!) !== ZONE_OUTSIDE ? 1 : 0);
    }
    if (this.ends[l]) this.sum += 0.5 * this.ends[l]! * dens * L.length[l]! * L.lanes[l]!;
  }

  /** More cars than the streets should hold: no new ones. */
  full(live: number): boolean {
    return live > this.want * OVER + OVER_MIN;
  }

  /** ... and this lane, with `count` cars for `mean`, holds more than its share. */
  crowded(live: number, count: number, mean: number): boolean {
    return count > mean * LANE_OVER + LANE_OVER_MIN && this.full(live);
  }

  /** Take one hidden car off lane `key`, the rearmost first. Returns how many went. */
  relieve(w: SimWorld, V: Vehicles, key: number): number {
    const pos = w.agents.pos;
    for (let r = V.laneStart[key]!; r < V.laneStart[key + 1]!; r++) {
      const i = V.order[r]!;
      if (!V.alive[i] || V.keep[i] || V.blue[i] || V.park[i]! >= 0) continue;
      const slot = V.slot[i]!;
      if (!w.window.hidden(pos[slot * 4]!, pos[slot * 4 + 2]!)) continue;
      w.agents.despawn(slot, false);
      V.remove(i);
      return 1;
    }
    return 0;
  }
}
