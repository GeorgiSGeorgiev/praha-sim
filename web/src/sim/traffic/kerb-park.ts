// Into a kerb space and out of it (M9 round 1, traffic step 9). With free kerb behind the space a car drives straight
// in. Between two parked cars it drives past, and backs in: straight back, two arcs, as near to the one behind as it
// has to, and up to the middle of the space. Out again the same way. (Cars used to ease across to the kerb over 25 m,
// through whoever stood there.) The drive itself is a plan like those out of a jam (acts.ts).
import { kindLook } from '../kinds';
import { apart } from '../obb';
import type { SimWorld } from '../world';
import type { Acts } from './acts';
import { Plan } from './drive-plan';
import { LANE_W, linkPoint, type Links } from './links';
import type { Parking } from './parking';
import type { NetworkData } from '../data/network';
import type { Vehicles } from './vehicles';

/** The back axle is this share of its length behind a car's middle; the arcs it is steered on (m). */
const AXLE = 0.28;
const ARC_M = 4.6;
const ARC_LONG_M = 6;
const LONG_M = 6;
/** Points of a plan are this far apart (m). */
const STEP_M = 0.25;
/** Room it keeps to the parked ones (m); it backs up to the one behind in steps of so much. */
const ROOM_M = 0.1;
const NEARER_M = 0.2;
/** Driving straight in it leaves its lane this far before the space, and that much kerb behind it is free (m). */
export const EASE_M = 11;
const FREE_BEHIND_M = EASE_M + 4.5;
/** Spaces looked at when the first does not do. */
const TRIES = 4;
/** Somebody stands in its way for so long (s): it drives on. */
const GIVE_UP_S = 8;
/** Held up on its way in or out for so long (s): it is an ordinary car again, and the rules for jams apply (jams.ts). */
const HELD_S = 10;
/** Nobody pulls out while another one so near is on its way in or out (m): two from both sides met in the middle. */
const BUSY_M = 13;
/** Those behind leave it room from this far before (m). */
const WARN_M = 40;

const IN_BACK = 1;
const IN_UP = 2;
const OUT_BACK = 3;
const OUT = 4;

export class KerbPark {
  /** Per vehicle with a space (V.park): where its front stops, and by how much it backs from there (0: it drives in). */
  readonly stop: Float32Array;
  readonly back: Float32Array;
  /** Per vehicle: what it is doing at the kerb, its space, how near to the one behind it backs, seconds in vain. */
  private readonly stage: Uint8Array;
  private readonly space: Int32Array;
  private readonly near: Float32Array;
  private readonly vain: Float32Array;
  private readonly list: number[] = [];
  private readonly plan = new Plan();
  private readonly pt = new Float64Array(6);
  private readonly by = new Float64Array(5 * 5);
  private byN = 0;
  /** Stats: backed in, drove in, no space that does; pulled out; held up on the way. */
  readonly n = { backed: 0, drove: 0, none: 0, out: 0, held: 0 };

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    private readonly V: Vehicles,
    private readonly P: Parking,
    private readonly acts: Acts,
    private readonly solid: (x: number, z: number, h: number) => boolean,
  ) {
    this.stop = new Float32Array(V.cap);
    this.back = new Float32Array(V.cap);
    this.stage = new Uint8Array(V.cap);
    this.space = new Int32Array(V.cap).fill(-1);
    this.near = new Float32Array(V.cap);
    this.vain = new Float32Array(V.cap);
  }

  /** Vehicle i has been given a space ahead (Parking.choose): how it gets into it, or another one, or none. */
  take(w: SimWorld, i: number): void {
    const { V, P } = this;
    const l = V.link[i]!;
    const kind = V.kind[i]!;
    let k = V.park[i]!;
    const dwell = P.spUntil[k]!;
    for (let q = 0; q < TRIES && k >= 0; q++) {
      this.neighbours(w, l, k);
      const len = V.len[i]!;
      const wid = kindLook(kind).width;
      if (this.freeBehind(l, k)) {
        if (this.stands(l, k, len, wid)) {
          this.stop[i] = P.spS[k]! + len / 2;
          this.back[i] = 0;
          V.park[i] = k;
          return;
        }
      } else {
        const b = this.fits(l, k, len, wid);
        const reach = this.reach(len);
        const stop = P.spS[k]! - b + reach + len / 2;
        if (b >= 0 && stop < this.L.length[l]! - 1) {
          this.stop[i] = stop;
          this.back[i] = reach;
          this.near[i] = b;
          this.vain[i] = 0;
          V.park[i] = k;
          return;
        }
      }
      P.release(k);
      const next = P.freeAhead(l, P.spS[k]! + 0.1, kind);
      if (next >= 0) P.reserve(next, kind, dwell);
      k = next;
    }
    if (k >= 0) P.release(k);
    V.park[i] = -1;
    this.n.none++;
  }

  /** How much room those behind vehicle i leave it: it will back up (V.back). */
  room(i: number): number {
    const d = this.stop[i]! - this.V.s[i]!;
    return this.back[i]! * Math.max(0, Math.min(1, (WARN_M - d) / 20));
  }

  /** Metres along the street from beside the space, where it begins to back, to the space. */
  private reach(len: number): number {
    const R = len > LONG_M ? ARC_LONG_M : ARC_M;
    const K = this.aside();
    return Math.sqrt(K * (4 * R - K));
  }

  /** From the kerb lane's middle to the middle of the parked cars (m). */
  private aside(): number {
    return this.P.kerbLat(0) - this.L.offset0[0]! - (this.L.lanes[0]! - 1) * LANE_W;
  }

  private freeBehind(l: number, k: number): boolean {
    const P = this.P;
    for (let q = k - 1; q >= P.spStart[l]! && P.spS[q]! > P.spS[k]! - FREE_BEHIND_M; q--)
      if (P.spSlot[q]! >= 0 || P.spSlot[q] === -2) return false;
    return true;
  }

  /** The cars parked in the two spaces before and behind space k. */
  private neighbours(w: SimWorld, l: number, k: number): void {
    const { P, by } = this;
    const A = w.agents;
    this.byN = 0;
    for (let q = Math.max(P.spStart[l]!, k - 2); q <= k + 2 && q < P.spStart[l + 1]!; q++) {
      const s = P.spSlot[q]!;
      if (q === k || (s < 0 && s !== -2)) continue;
      const o = this.byN++ * 5;
      if (s >= 0) {
        by[o] = A.pos[s * 4]!;
        by[o + 1] = A.pos[s * 4 + 2]!;
        by[o + 2] = A.pos[s * 4 + 3]!;
      } else {
        // (somebody is on the way to it)
        linkPoint(this.net, this.L, l, P.spS[q]!, P.kerbLat(l), 0, this.pt);
        by[o] = this.pt[0]!;
        by[o + 1] = this.pt[2]!;
        by[o + 2] = this.pt[3]!;
      }
      const look = kindLook(P.spKind[q]!);
      by[o + 3] = look.length / 2;
      by[o + 4] = look.width / 2;
    }
  }

  private touches(x: number, z: number, h: number, len: number, wid: number): boolean {
    const by = this.by;
    for (let q = 0; q < this.byN; q++) {
      const o = q * 5;
      if (apart(x, z, h, len / 2, wid / 2, by[o]!, by[o + 1]!, by[o + 2]!, by[o + 3]!, by[o + 4]!) < ROOM_M)
        return true;
    }
    return false;
  }

  private stands(l: number, k: number, len: number, wid: number): boolean {
    this.pose(l, this.P.spS[k]!, 0, 0, len);
    return !this.touches(this.pt[0]!, this.pt[2]!, this.pt[3]!, len, wid);
  }

  /** How near to the one behind a car has to back to come into space k (m), -1: it does not fit. */
  private fits(l: number, k: number, len: number, wid: number): number {
    if (!this.stands(l, k, len, wid)) return -1;
    const s = this.P.spS[k]!;
    const reach = this.reach(len);
    next: for (let b = 0; b < 2; b += NEARER_M) {
      this.pose(l, s - b, 0, 0, len);
      if (this.touches(this.pt[0]!, this.pt[2]!, this.pt[3]!, len, wid)) return -1;
      if (b && this.solid(this.pt[0]!, this.pt[2]!, this.pt[3]!)) return -1;
      for (let u = STEP_M; u < reach; u += STEP_M) {
        this.pose(l, s - b, u, reach, len);
        if (this.touches(this.pt[0]!, this.pt[2]!, this.pt[3]!, len, wid)) continue next;
      }
      return b;
    }
    return -1;
  }

  /**
   * A car whose place at the kerb is `s0` along link l, `u` m back out of it over `reach` m (0: along the kerb): its
   * middle and heading in `pt`; its front's place along the link in pt[4], its offset in pt[5].
   */
  private pose(l: number, s0: number, u: number, reach: number, len: number): void {
    const ax = AXLE * len;
    const K = reach > 0 ? this.aside() : 0;
    let d = 0;
    let t = 0;
    if (reach > 0) {
      const R = (reach * reach + K * K) / (4 * K);
      const half = Math.min(u, reach - u);
      if (half <= 0) d = u > 0 ? K : 0;
      else {
        const r = Math.sqrt(R * R - half * half);
        d = u < reach / 2 ? R - r : K - (R - r);
        t = Math.asin(half / R);
      }
    }
    const pt = this.pt;
    linkPoint(this.net, this.L, l, s0 - ax + u, this.P.kerbLat(l) - d, 0, pt);
    const h = pt[3]! - t;
    pt[0] = pt[0]! + Math.cos(h) * ax;
    pt[2] = pt[2]! + Math.sin(h) * ax;
    pt[3] = h;
    pt[4] = s0 - ax + u + Math.cos(t) * ax + len / 2;
    pt[5] = this.P.kerbLat(l) - d - Math.sin(t) * ax;
  }

  /** The plan of vehicle i from `u0` to `u1` m out of its place `s0`. */
  private draw(i: number, s0: number, u0: number, u1: number, reach: number): Plan {
    const { V, plan: p, pt } = this;
    const l = V.link[i]!;
    const n = Math.max(1, Math.ceil(Math.abs(u1 - u0) / STEP_M));
    p.n = 0;
    p.back = u1 < u0;
    p.trailer = false;
    p.met = -1;
    for (let q = 0; q <= n; q++) {
      this.pose(l, s0, u0 + ((u1 - u0) * q) / n, reach, V.len[i]!);
      p.x[q] = pt[0]!;
      p.z[q] = pt[2]!;
      p.h[q] = q ? p.h[q - 1]! + Math.atan2(Math.sin(pt[3]! - p.h[q - 1]!), Math.cos(pt[3]! - p.h[q - 1]!)) : pt[3]!; // prettier-ignore
      p.d[q] = q ? p.d[q - 1]! + Math.max(1e-3, Math.hypot(p.x[q]! - p.x[q - 1]!, p.z[q]! - p.z[q - 1]!)) : 0;
      p.link[q] = l;
      p.s[q] = pt[4]!;
      p.lane[q] = V.lane[i]!;
      p.lat[q] = pt[5]!;
      p.latIn[q] = V.latIn[i]!;
      p.prev[q] = p.ent[q] = -1;
      p.n = q + 1;
    }
    return p;
  }

  /** Nobody (a vehicle that moves or waits, parked ones apart) stands where the plan leads. */
  private clear(w: SimWorld, slot: number, p: Plan, len: number, wid: number): boolean {
    const lvl = w.agents.level[slot]!;
    for (let q = 1; q < p.n; q += 2)
      if (w.obstacles.nearer(p.x[q]!, p.z[q]!, p.h[q]!, len / 2, wid / 2, ROOM_M, 3, slot, -1, p.x[q]! + 99, p.z[q]!, 0, lvl) >= 0) return false; // prettier-ignore
    return true;
  }

  private act(w: SimWorld, i: number, k: number, stage: number, p: Plan): void {
    if (!this.acts.start(this.V, i, p)) return;
    if (!this.stage[i]) this.list.push(i);
    this.stage[i] = stage;
    this.space[i] = k;
    this.V.stopT[i] = 0;
  }

  /** Vehicle i, nearly standing, is at the place where it stops for its space: it backs in, or is in it already. */
  arrive(w: SimWorld, i: number, dt: number): void {
    const { V, P } = this;
    const k = V.park[i]!;
    const l = V.link[i]!;
    const s = P.spS[k]!;
    const len = V.len[i]!;
    const mid = V.s[i]! - len / 2;
    if (!this.back[i]) {
      // the last bit along the kerb
      if (Math.abs(V.lat[i]! - P.kerbLat(l)) > 0.06) return;
      if (s - mid < 0.05) this.parked(w, i);
      else this.act(w, i, k, IN_UP, this.draw(i, s, mid - s, 0, 0));
      return;
    }
    const s0 = s - this.near[i]!;
    const lane = P.kerbLat(l) - this.aside();
    if (Math.abs(V.lat[i]! - lane) > 0.08) return;
    this.neighbours(w, l, k);
    const wid = kindLook(V.kind[i]!).width;
    const u = mid - s0;
    const p = this.draw(i, s0, u, 0, Math.min(u, this.reach(len)));
    let ok = u > this.reach(len) - 0.8 && this.clear(w, V.slot[i]!, p, len, wid);
    for (let q = 0; ok && q < p.n; q++) ok = !this.touches(p.x[q]!, p.z[q]!, p.h[q]!, len, wid);
    if (ok) this.act(w, i, k, IN_BACK, p);
    else if ((this.vain[i]! += dt) > GIVE_UP_S) {
      P.release(k);
      V.park[i] = -1;
      V.back[i] = 0;
      this.n.none++;
    }
  }

  /** The car parked in space k (agent `slot`) can get out of it: how near to the one behind it backs first; -1 not now. */
  wayOut(w: SimWorld, l: number, k: number, kind: number, slot: number): number {
    if (this.busyNear(w, slot)) return -1;
    this.neighbours(w, l, k);
    const { length, width } = kindLook(kind);
    const b = this.fits(l, k, length, width);
    if (b < 0) return -1;
    const reach = this.reach(length);
    const lvl = w.agents.level[slot]!;
    for (let u = 0; u <= reach; u += 2 * STEP_M) {
      this.pose(l, this.P.spS[k]! - b, u, reach, length);
      const [x, z, h] = [this.pt[0]!, this.pt[2]!, this.pt[3]!];
      if (w.obstacles.nearer(x, z, h, length / 2, width / 2, 0.3, 3, slot, -1, x + 99, z, 0, lvl) >= 0)
        return -1;
    }
    return b;
  }

  private busyNear(w: SimWorld, slot: number): boolean {
    const P = w.agents.pos;
    for (const i of this.list) {
      if (!this.stage[i] || !this.V.alive[i]) continue;
      const o = this.V.slot[i]! * 4;
      if (Math.hypot(P[o]! - P[slot * 4]!, P[o + 2]! - P[slot * 4 + 2]!) < BUSY_M) return true;
    }
    return false;
  }

  /** ... and vehicle i, which it has become, drives out. */
  leave(w: SimWorld, i: number, k: number, b: number): void {
    this.near[i] = b;
    this.n.out++;
    const s = this.P.spS[k]!;
    if (b > 0) this.act(w, i, k, OUT_BACK, this.draw(i, s - b, b, 0, 0));
    else this.out(w, i, k);
  }

  private out(w: SimWorld, i: number, k: number): void {
    const reach = this.reach(this.V.len[i]!);
    this.act(w, i, k, OUT, this.draw(i, this.P.spS[k]! - this.near[i]!, 0, reach, reach));
  }

  private parked(w: SimWorld, i: number): void {
    const { V, P } = this;
    const k = V.park[i]!;
    if (this.back[i]) this.n.backed++;
    else this.n.drove++;
    this.acts.forget(i);
    V.park[i] = -1;
    P.occupy(w, k, V.slot[i]!, V.kind[i]!, V.link[i]!, false);
    P.arrived++;
    this.stage[i] = 0;
    V.remove(i);
  }

  forget(i: number): void {
    this.stage[i] = 0;
  }

  /** Vehicle i is on its way into a space or out of it. */
  busy(i: number): boolean {
    return this.stage[i] !== 0;
  }

  /** Before the vehicles move: who has done one part goes on with the next. */
  tick(w: SimWorld): void {
    const { V, P } = this;
    for (let q = this.list.length - 1; q >= 0; q--) {
      const i = this.list[q]!;
      const st = this.stage[i]!;
      const held = st && V.alive[i] && this.acts.stood(i) > HELD_S;
      if (st && V.alive[i] && !this.acts.done(i) && !held) continue;
      const k = this.space[i]!;
      if (held && st !== OUT_BACK) {
        this.acts.end(V, i);
        if (st !== OUT) {
          P.release(k);
          V.park[i] = -1;
        }
        this.n.held++;
      } else if (st && V.alive[i]) {
        const s = P.spS[k]!;
        const b = this.near[i]!;
        if (st === IN_BACK && b > 0) {
          this.act(w, i, k, IN_UP, this.draw(i, s, -b, 0, 0));
          continue;
        }
        if (st === OUT_BACK) {
          this.out(w, i, k);
          continue;
        }
        if (st === OUT) this.acts.end(V, i);
        else this.parked(w, i);
      }
      this.stage[i] = 0;
      this.list.splice(q, 1);
    }
  }
}
