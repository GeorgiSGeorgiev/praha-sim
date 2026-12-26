// Where a street or a roundabout crosses tram tracks away from its stop lines (M9 round 1, traffic step 4b): in the
// middle of Vítězné náměstí's ring, say. Nothing kept such a place clear: cars stood on the rails behind the one ahead,
// or saw a tram only when it was there. Before each one a driver now stops short of the rails unless there is room for
// the whole car beyond them and no tram is coming, from either side (transit-way.ts). Laid once per network and transit
// data, in the lane next to the kerb; the crossings right before a stop line are its own (keep-clear.ts).
import type { NetworkData } from '../data/network';
import type { TransitData } from '../data/transit';
import type { SimWorld } from '../world';
import { cellKey, crossing, crossSin } from './keep-clear';
import { IDM } from './idm';
import type { Junctions } from './junctions';
import { linkPoint, type Links } from './links';
import { roomAlong, roomBy } from './exit-room';
import type { StepCtx } from './stepper';
import type { Strip } from './transit-way';
import type { TurnPath } from './path';
import { GREEN } from './signals';
import { long } from './moves';

const STEP_M = 1;
/** Half the width a tram sweeps, and at most this much along a street that crosses at a slant (m). */
const HALF_M = 1.7;
const SLANT_MAX_M = 5;
const SIN_MIN = 0.34;
/** Tracks this near each other are crossed in one go (m). */
const TOGETHER_M = 9;
/** One stops this far before the rails' clearance, and leaves this much behind it beyond them (m). */
const BEFORE_M = 0.6;
const BEHIND_M = 1;
/** A crossing this near the start of a link belongs to the junction there (m). */
const START_M = 5;
/** Settled while braking for it takes this much (m/s²), and a little before. */
const SETTLE_B = 1.8;
const SETTLE_M = 5;
interface Zone {
  /** Metres along the link where one stops, and where the rear has to be beyond. */
  readonly from: number;
  readonly to: number;
  readonly strip: Strip;
}

export class TrackCrossings {
  /** 1: the link has some. */
  readonly has: Uint8Array;
  private readonly zones = new Map<number, Zone[]>();
  /** The agent slot last waited for: a tram, or who leaves no room; `tram`: which of them. */
  by = -1;
  tram = false;
  count = 0;

  constructor(
    net: NetworkData,
    L: Links,
    J: Junctions,
    path: TurnPath,
    d: TransitData,
    grid: Map<number, number[]>,
  ) {
    this.has = new Uint8Array(L.n);
    for (const r of L.rings) r.rails = 0;
    if (!grid.size) return;
    const p = new Float64Array(5);
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l] || J.internal(l)) continue;
      const len = L.length[l]!;
      const stop = J.isJunction[L.to[l]!] ? len - J.stopBack[l]! : len;
      const lane = L.lanes[l]! - 1;
      let zones: [number, number][] | null = null;
      let px = NaN;
      let pz = NaN;
      for (let s = START_M; s < stop - 1; s += STEP_M) {
        linkPoint(net, L, l, s, path.laneLat(l, lane, s), 0, p);
        const [x, y, z] = [p[0]!, p[1]!, p[2]!];
        const near = grid.get(cellKey(x, z));
        const hit = near && !Number.isNaN(px) ? crossing(d, near, px, pz, x, z, y) : -1;
        px = x;
        pz = z;
        if (hit < 0) continue;
        const at = s - STEP_M * (1 - hit);
        const half = Math.min(HALF_M / Math.max(crossSin(), SIN_MIN), SLANT_MAX_M);
        zones ??= [];
        const last = zones[zones.length - 1];
        if (last && at - half - last[1] < TOGETHER_M) last[1] = Math.max(last[1], at + half);
        else zones.push([at - half, at + half]);
      }
      if (!zones) continue;
      this.has[l] = 1;
      const ring = L.round[l]!;
      if (ring >= 0) for (const [a, b] of zones) L.rings[ring]!.rails += b - a;
      this.count += zones.length;
      this.zones.set(
        l,
        zones.map(([a, b]) => ({
          from: Math.max(a - BEFORE_M, 0.5),
          to: Math.min(b, len),
          strip: strip(net, L, l, path, lane, a, Math.min(b, len)),
        })),
      );
    }
  }

  /** Where vehicle i on link l, behind j (-1: nobody on this link), has to stop short of the rails ahead (m along l), or Infinity. */
  stopAt(w: SimWorld, c: StepCtx, i: number, l: number, j: number, t: number): number {
    const { V, L } = c;
    const all = this.zones.get(l)!;
    const s = V.s[i]!;
    const v = V.v[i]!;
    for (let k = 0; k < all.length; k++) {
      const z = all[k]!;
      const d = z.from - s;
      if (d < -0.3) continue; // (its front is past the line)
      if (d > (v * v) / (2 * SETTLE_B) + SETTLE_M) return Infinity;
      if (d < (v * v) / (2 * IDM.bMax) - 0.3) return Infinity; // (too late to stop)
      this.tram = false;
      const room = roomAlong(c, i, l, j);
      this.by = roomBy.slot;
      if (room - z.to < V.len[i]! + BEHIND_M) return z.from;
      this.by = c.row.transit.before(w, i, z.strip, s, L.speed[l]!);
      this.tram = this.by >= 0;
      return this.tram || !this.through(w, c, i, l, j, z.to, t) ? z.from : Infinity;
    }
    return Infinity;
  }

  /**
   * Where the stop line lies too near behind the rails to stand between them, vehicle i drives over them only with its
   * way through that junction, which it takes from here.
   */
  private through(w: SimWorld, c: StepCtx, i: number, l: number, j: number, to: number, t: number): boolean {
    const { V, L, J, row } = c;
    if (j >= 0 || !J.entry(l) || V.next[i]! < 0) return true;
    if (L.length[l]! - row.lineOf(l, long(V, i)) - IDM.s0 - V.len[i]! >= to) return true;
    const k = J.cluster[L.to[l]!]!;
    if (row.has(k, i)) return true;
    if (c.sig.on(L, l)) return c.sig.state(l, t, 0) === GREEN;
    const m = row.ahead(w, i, l, c.entry.hour);
    if (!m) return true;
    if (!row.free(k, i, m, t) || (L.round[l]! < 0 && !row.clear(k, i, l, m, J.turn(l, m.chain[0]!), t))) {
      this.by = row.holder >= 0 && V.alive[row.holder] ? V.slot[row.holder]! : -1;
      return false;
    }
    row.take(k, i, m, t);
    return true;
  }

  /** A vehicle `len` long that stops with its front at s on link l stands on the rails. */
  covers(l: number, s: number, len: number): boolean {
    const all = this.zones.get(l);
    if (all) for (const z of all) if (s > z.from + BEFORE_M && s - len < z.to) return true;
    return false;
  }
}

function strip(
  net: NetworkData,
  L: Links,
  l: number,
  path: TurnPath,
  lane: number,
  a: number,
  b: number,
): Strip {
  const p = new Float64Array(5);
  const n = Math.max(2, Math.ceil(b - a) + 1);
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const s = Math.min(a + k, L.length[l]!);
    linkPoint(net, L, l, s, path.laneLat(l, lane, s), 0, p);
    x[k] = p[0]!;
    z[k] = p[2]!;
  }
  // (`end` far off: nobody leaves by the tram's own way here)
  return {
    first: a,
    end: 1e6,
    x,
    z,
    cut: new Float32Array(n),
    box: [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)],
  };
}
