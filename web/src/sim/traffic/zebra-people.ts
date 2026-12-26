// Drivers let people over a zebra (M9 round 1, traffic step 6). They used to see only who stood right before their
// bonnet: somebody walking into the lane from the side was seen when it was too late, or while turning not at all, and cars
// drove at them at 20 to 30 km/h. Now a driver looks at everybody on the zebra ahead (peds/on-zebra.ts), also on the one
// behind the corner, and stops before it if one of them would be in the lane while the car goes over it.
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { linkPoint, type Links } from './links';
import type { StepCtx } from './stepper';
import { targetLane } from './merge';
import { LANE_W } from './link-geometry';
import { KIND_LOOK } from '../kinds';

/** Half a zebra along the street, with the step the car keeps before it (m). */
const HALF_M = 2.2;
const BEFORE_M = 0.4;
/** Room beside the car for somebody walking there (m), and time before and after them (s). */
const SIDE_M = 0.7;
const TIME_S = 0.6;
/** Braked for as early as this (m/s²), and not any more where it would take more than that. */
const EASY_B = 1.6;
const HARD_B = 6;
const LOOK_M = 4;
/** Beside the car, this far behind its front (m), nobody is in its way any more. */
const BONNET_M = 0.5;
/** One that sets off is over the zebra as fast as this on average (m/s). */
const START_V = 2.5;
/** Somebody slower than this stands (m/s). */
const STANDS_V = 0.15;

/** Zebras over a link: which walkway, metres along the link, half its width there, metres along the walkway of the link's line, and how that moves per metre to the right. */
interface Over {
  e: number;
  s: number;
  half: number;
  u: number;
  du: number;
}

export class ZebraPeople {
  /** 1: a zebra crosses the link. */
  readonly has: Uint8Array;
  private readonly at = new Map<number, Over[]>();
  private readonly pt = new Float64Array(5);
  /** The agent last stopped for. */
  by = -1;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {
    this.has = new Uint8Array(L.n);
  }

  /** The walkway e from (ax, az), `dx`, `dz` long, crosses link l at s, at an angle of this sine. */
  add(l: number, s: number, sin: number, e: number, ax: number, az: number, dx: number, dz: number): void {
    const pt = this.pt;
    linkPoint(this.net, this.L, l, s, 0, 0, pt);
    const len = Math.hypot(dx, dz) || 1;
    const right = (-Math.sin(pt[3]!) * dx + Math.cos(pt[3]!) * dz) / len;
    const list = this.at.get(l) ?? this.at.set(l, []).get(l)!;
    list.push({
      e,
      s,
      half: HALF_M / sin,
      u: ((pt[0]! - ax) * dx + (pt[2]! - az) * dz) / len,
      du: 1 / (Math.abs(right) < 0.3 ? Math.sign(right) * 0.3 || 0.3 : right),
    });
    list.sort((a, b) => a.s - b.s);
    this.has[l] = 1;
  }

  /** Where vehicle i on link l stops for somebody on a zebra ahead (m along l), or Infinity. */
  stopAt(w: SimWorld, c: StepCtx, i: number, l: number): number {
    if (!w.onZebra) return Infinity;
    const { V, L } = c;
    const v = V.v[i]!;
    const reach = (v * v) / (2 * EASY_B) + LOOK_M;
    if (this.has[l]) {
      const at = this.first(w, c, i, l, V.lane[i]!, V.s[i]!, v, reach);
      if (at < Infinity) return V.s[i]! + at;
    }
    const toEnd = L.length[l]! - V.s[i]!;
    const n = V.next[i]!;
    if (toEnd > reach || n < 0 || !this.has[n]) return Infinity;
    const lane = targetLane(c.net, L, c.J, l, n, V.lane[i]!);
    return V.s[i]! + this.first(w, c, i, n, lane, -toEnd, v, reach);
  }

  /**
   * Somebody beside the car, further back than its bonnet, is not run over by it: those who go through the gap behind it
   * would else wait for it to move, and it for them, for ever.
   */
  private behind(w: SimWorld, c: StepCtx, i: number, person: number): boolean {
    const P = w.agents.pos;
    const o = c.V.slot[i]! * 4;
    const [dx, dz, h] = [P[person * 4]! - P[o]!, P[person * 4 + 2]! - P[o + 2]!, P[o + 3]!];
    return dx * Math.cos(h) + dz * Math.sin(h) < KIND_LOOK[c.V.kind[i]!]!.length / 2 - BONNET_M;
  }

  /** Metres vehicle i, with its front at s of link l, may still drive. */
  private first(
    w: SimWorld,
    c: StepCtx,
    i: number,
    l: number,
    lane: number,
    s: number,
    v: number,
    reach: number,
  ): number {
    const Z = w.onZebra!;
    const { V } = c;
    for (const o of this.at.get(l)!) {
      const d = o.s - o.half - BEFORE_M - s;
      if (d > reach) break;
      if (d < 0 || v * v > 2 * HARD_B * Math.max(d, 0.1)) continue; // (on it already, or it cannot stop any more)
      let k = Z.head[o.e]!;
      if (k < 0) continue;
      const mid = o.u + (c.L.offset0[l]! + Math.min(lane, c.L.lanes[l]! - 1) * LANE_W) * o.du;
      const half = (KIND_LOOK[V.kind[i]!]!.width / 2 + SIDE_M) * Math.abs(o.du);
      const fast = Math.max(v, START_V);
      const from = d / fast - TIME_S;
      const to = (d + 2 * o.half + V.len[i]!) / fast + TIME_S;
      for (; k >= 0; k = Z.next[k]!) {
        const off = Z.u[k]! - mid;
        const pv = Z.v[k]!;
        let t0 = 0;
        let t1 = Infinity;
        if (Math.abs(pv) < STANDS_V) {
          if (Math.abs(off) > half) continue;
        } else {
          t0 = (-Math.sign(pv) * half - off) / pv;
          t1 = (Math.sign(pv) * half - off) / pv;
        }
        if (t1 < Math.max(from, 0) || t0 > to || this.behind(w, c, i, Z.slot[k]!)) continue;
        this.by = Z.slot[k]!;
        return d;
      }
    }
    return Infinity;
  }
}
