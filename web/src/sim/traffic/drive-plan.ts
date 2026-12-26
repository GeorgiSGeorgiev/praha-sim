// A short drive worked out beforehand, pose by pose (jams.ts): how a vehicle gets past another, pulls aside or
// backs out. Forwards it is steered as a driver steers: a two-axle body that follows a line down the street, its
// wheels turning only so far and so fast, so what is planned can be driven. Backwards see retreat.ts.
import { KIND, KIND_LOOK, TRAILER_AXLE_M, TRAILER_KINGPIN_M, FIFTH_WHEEL_M } from '../kinds';
import type { SimWorld } from '../world';
import type { Bodies } from './bodies';
import type { Links } from './links';
import type { TurnPath } from './path';
import { houseAt } from './standing';
import type { Vehicles } from './vehicles';

export const POINTS = 96;
/** Poses are this far apart (m). */
export const STEP_M = 0.5;
const TRAILER = KIND_LOOK[KIND.trailer]!;
const PIN_AXLE = TRAILER.length - TRAILER_KINGPIN_M - TRAILER_AXLE_M;
const PIN_MID = TRAILER.length / 2 - TRAILER_KINGPIN_M;
/** The turning radius of the back axle: short vehicles, long ones (m). */
const TURN_SHORT_M = 4.5;
const TURN_LONG_M = 6;
const LONG_M = 6.5;
/** The wheels turn by this much curvature per metre driven at walking pace (1/m per m). */
const STEER = 0.14;
/** A plan that has strayed this far from its way is no way out (m). */
const ASTRAY_M = 6;
/** Room it keeps beside others while it squeezes by (m). */
export const SIDE_M = 0.12;

/** The drawn body's half length and half width (a lorry's tractor: without its trailer). */
export const halfLen = (V: Vehicles, i: number): number => KIND_LOOK[V.kind[i]!]!.length / 2;
export const halfWid = (V: Vehicles, i: number): number => KIND_LOOK[V.kind[i]!]!.width / 2;

export class Plan {
  n = 0;
  readonly x = new Float64Array(POINTS);
  readonly z = new Float64Array(POINTS);
  readonly h = new Float64Array(POINTS);
  /** Metres driven to each point. */
  readonly d = new Float64Array(POINTS);
  /** Where that is in the network: link, front's distance along it, lane, offset (and, backing, latIn, prev, ent). */
  readonly link = new Int32Array(POINTS);
  readonly s = new Float64Array(POINTS);
  readonly lane = new Uint8Array(POINTS);
  readonly lat = new Float64Array(POINTS);
  readonly latIn = new Float64Array(POINTS);
  readonly prev = new Int32Array(POINTS);
  readonly ent = new Int32Array(POINTS);
  /** The trailer's middle and heading, if it pulls one. */
  readonly tx = new Float64Array(POINTS);
  readonly tz = new Float64Array(POINTS);
  readonly th = new Float64Array(POINTS);
  trailer = false;
  back = false;
  /** Forwards: what ended it (an index in the bodies; -1 nothing: its whole length is free; -2 a house, the route's end). */
  met = -1;

  get length(): number {
    return this.n ? this.d[this.n - 1]! : 0;
  }

  /** Point e of plan p comes next in this one. */
  add(p: Plan, e: number): void {
    const n = this.n;
    if (n >= POINTS) return;
    const [x, z] = [p.x[e]!, p.z[e]!];
    const far = n ? Math.hypot(x - this.x[n - 1]!, z - this.z[n - 1]!) : 0;
    this.d[n] = n ? this.d[n - 1]! + Math.max(far, 1e-3) : 0;
    this.x[n] = x;
    this.z[n] = z;
    // (headings run on without a turn round between two points)
    const h = p.h[e]!;
    const was = n ? this.h[n - 1]! : h;
    this.h[n] = was + Math.atan2(Math.sin(h - was), Math.cos(h - was));
    this.link[n] = p.link[e]!;
    this.s[n] = p.s[e]!;
    this.lane[n] = p.lane[e]!;
    this.lat[n] = p.lat[e]!;
    this.latIn[n] = p.latIn[e]!;
    this.prev[n] = p.prev[e]!;
    this.ent[n] = p.ent[e]!;
    this.tx[n] = p.tx[e]!;
    this.tz[n] = p.tz[e]!;
    this.th[n] = p.th[e]!;
    this.n++;
  }

  copy(p: Plan): void {
    this.n = p.n;
    this.trailer = p.trailer;
    this.back = p.back;
    this.met = p.met;
    for (const k of [
      'x',
      'z',
      'h',
      'd',
      's',
      'lat',
      'latIn',
      'tx',
      'tz',
      'th',
      'link',
      'prev',
      'ent',
      'lane',
    ] as const)
      this[k].set(p[k].subarray(0, p.n));
  }
}

/** The way vehicle i will take: its link and the next ones it has chosen. */
export class Route {
  private readonly l = new Int32Array(4);
  private readonly lane = new Uint8Array(4);
  private n = 0;
  private prev = -1;
  private latIn = 0;
  /** The middle's distance along the first link. */
  s0 = 0;
  /** Set by `at`: which link the point lies on, and the middle's distance along it. */
  on = 0;
  onS = 0;
  onLane = 0;
  private onK = 0;

  constructor(
    private readonly L: Links,
    private readonly path: TurnPath,
  ) {}

  set(V: Vehicles, i: number): void {
    this.l[0] = V.link[i]!;
    this.lane[0] = V.lane[i]!;
    this.n = 1;
    for (const m of [V.next[i]!, V.next2[i]!, V.next3[i]!]) {
      if (m < 0) break;
      this.l[this.n] = m;
      this.lane[this.n] = this.path.laneInto(this.l[this.n - 1]!, m, this.lane[this.n - 1]!);
      this.n++;
    }
    this.prev = V.prev[i]!;
    this.latIn = V.latIn[i]!;
    this.s0 = V.s[i]! - (V.kind[i] === KIND.tractor ? halfLen(V, i) : V.len[i]! / 2);
  }

  /** The point `u` m further on, `off` m right of the lane: false past the end of what it has chosen. */
  at(u: number, off: number, out: Float64Array): boolean {
    const { L, path } = this;
    let s = this.s0 + u;
    let k = 0;
    let prev = this.prev;
    let latIn = this.latIn;
    while (k + 1 < this.n && s > L.length[this.l[k]!]! + path.turnOut(this.l[k + 1]!)) {
      const l = this.l[k]!;
      s -= L.length[l]!;
      latIn = path.laneLat(l, this.lane[k]!, L.length[l]!) + off;
      prev = l;
      k++;
    }
    const l = this.l[k]!;
    const next = k + 1 < this.n ? this.l[k + 1]! : -1;
    this.onK = k;
    this.on = l;
    this.onS = s;
    this.onLane = this.lane[k]!;
    if (next < 0 && s > L.length[l]!) return false;
    const to = next >= 0 ? path.laneLat(next, this.lane[k + 1]!) + off : NaN;
    path.point(l, s, path.laneLat(l, this.lane[k]!, s) + off, this.lane[k]!, latIn, 0, prev, next, out, to);
    return true;
  }

  /** Moves the place `at` found on by `m` metres: from a vehicle's middle to its front. */
  front(m: number): void {
    this.onS += m;
    while (this.onK + 1 < this.n && this.onS > this.L.length[this.on]!) {
      this.onS -= this.L.length[this.on]!;
      this.on = this.l[++this.onK]!;
      this.onLane = this.lane[this.onK]!;
    }
    this.onS = Math.min(this.onS, this.L.length[this.on]!);
  }

  /** The offset of its lane there. */
  lat(): number {
    return this.path.laneLat(this.on, this.onLane, this.onS);
  }
}

const pt = new Float64Array(5);
const near = new Float64Array(5);

/**
 * Vehicle i drives on `off` m right of its lane for `until` m, then back in its lane, up to `most` m in all, or
 * to where its body would come into another, a house or the end of its way (`out.met`). The poses go into `out`.
 */
export function rollout(
  w: SimWorld,
  V: Vehicles,
  L: Links,
  B: Bodies,
  R: Route,
  i: number,
  off: number,
  until: number,
  most: number,
  out: Plan,
): void {
  const o = V.slot[i]! * 4;
  const P = w.agents.pos;
  const hl = halfLen(V, i);
  const hw = halfWid(V, i);
  const len = 2 * hl;
  const axle = 0.28 * len;
  const ahead = Math.max(2.6, 0.55 * len);
  const kMax = 1 / (len > LONG_M ? TURN_LONG_M : TURN_SHORT_M);
  const x0 = P[o]!;
  const z0 = P[o + 2]!;
  const h0 = P[o + 3]!;
  let h = h0;
  let rx = x0 - Math.cos(h) * axle;
  let rz = z0 - Math.sin(h) * axle;
  let k = 0;
  let u = 0;
  const t = w.agents.tow[V.slot[i]!]!;
  let ax = 0;
  let az = 0;
  const [px, pz, ph] = t >= 0 ? [P[t * 4]!, P[t * 4 + 2]!, P[t * 4 + 3]!] : [0, 0, 0];
  if (t >= 0) {
    ax = px - Math.cos(ph) * (PIN_AXLE - PIN_MID);
    az = pz - Math.sin(ph) * (PIN_AXLE - PIN_MID);
  }
  R.set(V, i);
  out.n = 0;
  out.back = false;
  out.trailer = t >= 0;
  out.met = -1;
  for (let q = 0; q < POINTS; q++) {
    const d = q * STEP_M;
    if (d > most) return;
    if (q > 0) {
      if (!R.at(u + ahead, u + ahead < until ? off : 0, pt)) {
        out.met = -2;
        return;
      }
      const dx = pt[0]! - rx;
      const dz = pt[2]! - rz;
      const a = Math.atan2(dz, dx) - h;
      const want = (2 * Math.sin(a)) / Math.max(Math.hypot(dx, dz), 1);
      k = Math.max(-kMax, Math.min(kMax, k + Math.max(-STEER * STEP_M, Math.min(STEER * STEP_M, want - k))));
      rx += Math.cos(h + (k * STEP_M) / 2) * STEP_M;
      rz += Math.sin(h + (k * STEP_M) / 2) * STEP_M;
      h += k * STEP_M;
      u += STEP_M * Math.max(0.3, Math.cos(pt[3]! - h));
    }
    const x = rx + Math.cos(h) * axle;
    const z = rz + Math.sin(h) * axle;
    // where that is along its way, and how far beside it
    if (!R.at(u, 0, near) || Math.hypot(x - near[0]!, z - near[2]!) > ASTRAY_M) {
      out.met = -2;
      return;
    }
    const along = (x - near[0]!) * Math.cos(near[3]!) + (z - near[2]!) * Math.sin(near[3]!);
    if (q > 0 && Math.abs(along) > 0.05) {
      u += Math.max(-0.4, Math.min(0.4, along));
      if (!R.at(u, 0, near)) return;
    }
    if (q > 0) {
      const hit = B.clash(x, z, h, hl, hw, SIDE_M, x0, z0, h0);
      if (hit >= 0) {
        out.met = hit;
        return;
      }
      if (houseAt(w, x, z, h, hl, hw)) {
        out.met = -2;
        return;
      }
    }
    if (t >= 0) {
      const kx = x - Math.cos(h) * FIFTH_WHEEL_M;
      const kz = z - Math.sin(h) * FIFTH_WHEEL_M;
      const th = Math.atan2(kz - az, kx - ax);
      ax = kx - Math.cos(th) * PIN_AXLE;
      az = kz - Math.sin(th) * PIN_AXLE;
      const tx = kx - Math.cos(th) * PIN_MID;
      const tz = kz - Math.sin(th) * PIN_MID;
      if (q > 0) {
        const hit = B.clash(tx, tz, th, TRAILER.length / 2, TRAILER.width / 2, SIDE_M, px, pz, ph);
        if (hit >= 0) {
          out.met = hit;
          return;
        }
      }
      out.tx[q] = tx;
      out.tz[q] = tz;
      out.th[q] = th;
    }
    const e = out.n++;
    out.x[e] = x;
    out.z[e] = z;
    out.h[e] = h;
    out.d[e] = d;
    // (its front is on the next link before its middle is)
    R.front(V.s[i]! - R.s0);
    out.link[e] = R.on;
    out.s[e] = R.onS;
    out.lane[e] = R.onLane;
    out.lat[e] = R.lat() - (x - near[0]!) * Math.sin(near[3]!) + (z - near[2]!) * Math.cos(near[3]!);
  }
}
