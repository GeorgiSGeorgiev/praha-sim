// Vehicle paths through junctions: within TURN_R metres of a node the position follows a quadratic
// Bézier from the in-link's lane to the out-link's lane (the control point where the two lane lines
// meet), so vehicles turn along a curve instead of jumping sideways between two lane offsets. The
// heading is the curve's tangent.
import type { NetworkData } from '../data/network';
import type { Junctions } from './junctions';
import { LANE_W, linkPoint, NEAR_LEN, type Links } from './links';
import { joinLeft, targetLane } from './merge';
import { TURN_STRAIGHT } from './junctions';
import { carLane0 } from './window';

/** Metres before and after a node that the turn curve covers (at most 45 % of a link). */
export const TURN_R = 8;
/**
 * ... longer where the street still bends beyond it (a kink a few metres from the junction): the
 * curve ended on the kink, and cars turned too far and then back, a wiggle at every such turn (user
 * 2026-12-17). Up to this far (m) …
 */
const TURN_R_MAX = 20;
/** … while its heading over the next KINK_LOOK_M m still turns by more than KINK_RAD. */
const KINK_LOOK_M = 4;
const KINK_RAD = 0.1;

/** Metres before the end of a link that joins another side by side over which its lanes move apart. */
const JOIN_EASE_M = 30;

export class TurnPath {
  /**
   * Per link: how far (m, right positive) its lanes lie beside its own line at its end, where it joins
   * a wider road next to another link. Every link ends on the node's one point, so the lanes of the two
   * lay over each other there: each side's cars stood in the other's way for good (user 2026-12-22).
   */
  readonly joinShift: Float32Array;
  private readonly p0 = new Float64Array(NEAR_LEN);
  private readonly p2 = new Float64Array(NEAR_LEN);
  /** Per link: the turn curve's length after its start node (m) … */
  private readonly rOut: Float32Array;
  /** … and before its end node. */
  private readonly rIn: Float32Array;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    private readonly J: Junctions,
  ) {
    this.rOut = new Float32Array(L.n);
    this.rIn = new Float32Array(L.n);
    const a = this.p0;
    const b = this.p2;
    const turn = (s0: number, s1: number, l: number) => {
      linkPoint(net, L, l, s0, 0, 0, a);
      linkPoint(net, L, l, s1, 0, 0, b);
      let d = Math.abs(b[3]! - a[3]!) % (2 * Math.PI);
      if (d > Math.PI) d = 2 * Math.PI - d;
      return d;
    };
    this.joinShift = new Float32Array(L.n);
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l]) continue;
      const b = L.to[l]!;
      let only = -1;
      for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) {
        const m = L.outList[k]!;
        if (m !== (l ^ 1) && L.valid[m]) only = only < 0 ? m : -2;
      }
      if (only < 0 || J.turn(l, only) !== TURN_STRAIGHT) continue;
      const lo = carLane0(net, L, only);
      const left = joinLeft(L, J, l, only, L.lanes[only]! - lo);
      if (left >= 0) this.joinShift[l] = L.offset0[only]! + (lo + left) * LANE_W - L.offset0[l]!;
    }
    for (let l = 0; l < L.n; l++) {
      const len = L.length[l]!;
      const cap = Math.min(TURN_R_MAX, 0.45 * len);
      let r = Math.min(TURN_R, 0.45 * len);
      while (r + 2 <= cap && turn(r, Math.min(r + KINK_LOOK_M, len), l) > KINK_RAD) r += 2;
      this.rOut[l] = r;
      r = Math.min(TURN_R, 0.45 * len);
      while (r + 2 <= cap && turn(Math.max(len - r - KINK_LOOK_M, 0), len - r, l) > KINK_RAD) r += 2;
      this.rIn[l] = r;
    }
  }

  /** Metres after link l's start node that the turn onto it covers. */
  turnOut(l: number): number {
    return this.rOut[l]!;
  }

  /** Metres before link l's end node that the turn off it covers. */
  turnIn(l: number): number {
    return this.rIn[l]!;
  }

  /** The lane on `next` that a vehicle in `lane` of link l takes. */
  laneInto(l: number, next: number, lane: number): number {
    return targetLane(this.net, this.L, this.J, l, next, lane);
  }

  /** Lateral offset of `lane` on link l at distance s (lanes beyond the link's count use its outermost lane). */
  laneLat(l: number, lane: number, s = 0): number {
    const at = this.L.offset0[l]! + Math.min(lane, this.L.lanes[l]! - 1) * LANE_W;
    const join = this.joinShift[l]!;
    if (join === 0) return at;
    return at + join * Math.min(Math.max((s - this.L.length[l]!) / JOIN_EASE_M + 1.3, 0), 1);
  }

  /**
   * Point of a vehicle on link l at distance s (its middle; negative while it is still on `prev`) with lateral offset `lat`: out = x, y (NaN drape), z,
   * heading, segment hint (for l). `prev` is the link it came from (-1 none), `next` the chosen next
   * link (-1 none), `lane` its lane (the lane it takes on `next` follows from it), `latIn` its offset
   * on `prev` (where the curve after the node starts), `latNext` its offset on `next` (NaN: that lane's).
   */
  point(
    l: number,
    s: number,
    lat: number,
    lane: number,
    latIn: number,
    hint: number,
    prev: number,
    next: number,
    out: Float64Array,
    latNext = NaN,
  ): void {
    const L = this.L;
    const net = this.net;
    const len = L.length[l]!;
    linkPoint(net, L, l, Math.min(s, len), lat, hint, out);
    const r = this.rIn[l]!;
    if (next >= 0 && s > len - r) {
      const rn = this.rOut[next]!;
      linkPoint(net, L, l, len - r, lat, hint, this.p0);
      // (a unit on a call may choose where across the next street it comes out: ways.ts)
      const to = Number.isNaN(latNext)
        ? L.offset0[next]! + targetLane(net, L, this.J, l, next, lane) * LANE_W
        : latNext;
      linkPoint(net, L, next, rn, to, 0, this.p2);
      this.curve((s - (len - r)) / (r + rn), out);
    } else if (prev >= 0 && s < this.rOut[l]!) {
      const r = this.rOut[l]!;
      const lp = L.length[prev]!;
      const rp = this.rIn[prev]!;
      if (s < -rp) {
        // a long vehicle's middle still before the turn on the link it came from
        linkPoint(net, L, prev, Math.max(lp + s, 0), latIn, 0, out);
        return;
      }
      linkPoint(net, L, prev, lp - rp, latIn, 0, this.p0);
      linkPoint(net, L, l, r, lat, 0, this.p2);
      this.curve((rp + s) / (rp + r), out);
    }
  }

  /** Bézier between p0 and p2 at u ∈ [0, 1], into out (x, y, z, heading; out[4] kept). */
  private curve(u: number, out: Float64Array): void {
    const a = this.p0;
    const b = this.p2;
    u = Math.min(Math.max(u, 0), 1);
    const t0x = Math.cos(a[3]!);
    const t0z = Math.sin(a[3]!);
    const t2x = Math.cos(b[3]!);
    const t2z = Math.sin(b[3]!);
    const dx = b[0]! - a[0]!;
    const dz = b[2]! - a[2]!;
    // control point: where the in-lane line meets the out-lane line, else the midpoint
    let cx = (a[0]! + b[0]!) / 2;
    let cz = (a[2]! + b[2]!) / 2;
    const det = t0x * t2z - t0z * t2x;
    if (Math.abs(det) > 0.05) {
      const t = (dx * t2z - dz * t2x) / det;
      const span = Math.sqrt(dx * dx + dz * dz);
      if (t > 0 && t < 1.5 * span) {
        cx = a[0]! + t0x * t;
        cz = a[2]! + t0z * t;
      }
    }
    const v = 1 - u;
    out[0] = v * v * a[0]! + 2 * u * v * cx + u * u * b[0]!;
    out[2] = v * v * a[2]! + 2 * u * v * cz + u * u * b[2]!;
    const y0 = a[1]!;
    const y1 = b[1]!;
    out[1] = Number.isNaN(y0) || Number.isNaN(y1) ? NaN : y0 + (y1 - y0) * u;
    if (out.length >= NEAR_LEN) {
      // (only a deck's: the height a hill street has of its own lifted cars from the turn's first metre)
      const n0 = Number.isNaN(y0) || Number.isNaN(a[5]!) ? a[5]! : y0;
      const n1 = Number.isNaN(y1) || Number.isNaN(b[5]!) ? b[5]! : y1;
      out[5] = Number.isNaN(n0) ? n1 : Number.isNaN(n1) ? n0 : n0 + (n1 - n0) * u;
    }
    const hx = v * (cx - a[0]!) + u * (b[0]! - cx);
    const hz = v * (cz - a[2]!) + u * (b[2]! - cz);
    if (hx * hx + hz * hz > 1e-6) out[3] = Math.atan2(hz, hx);
  }
}

/** Tightest turning radius a vehicle's heading may follow (m): a car's is about 5 m. */
export const MIN_TURN_R = 4.5;

/**
 * Heading eased towards the path tangent plus a steering angle from the lateral shift this tick
 * (a lane change turns the body, it does not slide sideways), at most ±0.35 rad. The heading turns at
 * most as fast as a vehicle driving `adv` metres can (adv / MIN_TURN_R, plus a little for the
 * polyline's own corners): a standing vehicle does not rotate on the spot.
 */
export function steerHeading(cur: number, tangent: number, shift: number, adv: number, ease: number): number {
  const steer = Math.max(-0.35, Math.min(0.35, Math.atan2(shift, Math.max(adv, 0.05))));
  let dh = tangent + steer - cur;
  if (dh > Math.PI) dh -= 2 * Math.PI;
  else if (dh < -Math.PI) dh += 2 * Math.PI;
  const max = Math.abs(adv) / MIN_TURN_R + 0.004;
  dh *= ease;
  return cur + Math.max(-max, Math.min(max, dh));
}
