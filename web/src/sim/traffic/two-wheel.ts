// Two-wheelers in the traffic (user wish, fix round Part 4): motorcycles and mopeds drive like cars at
// their own size; bicycles and private e-scooters ride slowly at the right edge of the outer lane, or in
// the cycle lane beside it where OSM maps one, keep off motorways, trunk roads and big streets without a
// lane. Cars pass a rider in the cycle lane beside them, never one in their own lane.
import { ACC_NO_BIKE, EDGE_TUNNEL, type NetworkData } from '../data/network';
import { type CyclingData, LANE_BWD, LANE_FWD, bicycleLevel } from '../data/cycling';
import { isSlowKind, KIND, KIND_LOOK } from '../kinds';
import { LANE_W, type Links } from './links';
import type { Parking } from './parking';
import type { Vehicles } from './vehicles';

/** Top speed by kind (m/s): the rest go by the street's limit. Riders vary by their own factor. */
export const TOP_SPEED = (() => {
  const v = new Float32Array(256).fill(Infinity);
  v[KIND.bicycle] = 17.5 / 3.6; // 15-20 km/h in town (estimate)
  v[KIND.escooter] = 18.5 / 3.6; // 15-22 km/h (estimate)
  v[KIND.moped] = 45 / 3.6; // the legal top speed of a moped
  return v;
})();

/** A rider's line from the middle of the outer lane (m): half a metre inside the lane's edge. */
const EDGE_LAT_M = LANE_W / 2 - 0.45;
/** ... and in a cycle lane beside it. */
const LANE_LAT_M = LANE_W / 2 + 0.6;
/** Between the sides of a car in its lane and a rider in the cycle lane beside it (m). */
const PASS_CLEAR_M = 0.6;
/** ... from the middle of an inner lane (before a left turn). */
const INNER_LAT_M = 0.5;
/** Between a rider's middle and a car parked at the kerb (m). */
const PARKED_CLEAR_M = 0.45;
const PARKED_HALF_M = 0.9;

export class TwoWheel {
  /** Per link: a cycle lane or track lies beside its outer lane. */
  readonly lane: Uint8Array;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    data: CyclingData | null,
  ) {
    this.lane = new Uint8Array(L.n);
    const E = net.edgeFrom.length;
    if (data)
      for (const [e0, bits] of data.lanes) {
        // (an edited network: its pieces keep the edge they came from)
        if (net.origin) {
          for (let e = 0; e < E; e++) if (net.origin[e] === e0) this.mark(e, bits);
        } else if (e0 < E) this.mark(e0, bits);
      }
    net.access ??= new Uint8Array(E);
    for (let e = 0; e < E; e++) {
      const cls = net.edgeCls[e]!;
      const laned = this.lane[2 * e]! | this.lane[2 * e + 1]!;
      const no = cls <= 2 || (net.edgeFlags[e]! & EDGE_TUNNEL) !== 0 || (cls <= 4 && !laned);
      net.access[e] = no ? net.access[e]! | ACC_NO_BIKE : net.access[e]! & ~ACC_NO_BIKE;
    }
  }

  private mark(e: number, bits: number): void {
    if (bits & LANE_FWD) this.lane[2 * e] = 1;
    if (bits & LANE_BWD) this.lane[2 * e + 1] = 1;
  }

  /** Metres right of the lane's middle a rider keeps on link l. */
  offset(l: number, lane: number, parking: Parking | null): number {
    if (lane < this.L.lanes[l]! - 1) return INNER_LAT_M;
    if (!this.lane[l]) return EDGE_LAT_M;
    if (!parking?.spacesOn(l)) return LANE_LAT_M;
    // cars park at the kerb here: between them and the lane
    const kerb = parking.kerbLat(l) - (this.L.offset0[l]! + (this.L.lanes[l]! - 1) * LANE_W);
    return Math.max(EDGE_LAT_M, Math.min(LANE_LAT_M, kerb - PARKED_HALF_M - PARKED_CLEAR_M));
  }

  /** Bicycles may ride on link l. */
  rideable(l: number): boolean {
    return !(this.net.access![l >> 1]! & ACC_NO_BIKE);
  }
}

/** Vehicles i and j ride side by side in the lane with room between them: neither waits for the other. */
export function passes(V: Vehicles, i: number, j: number): boolean {
  const a = isSlowKind(V.kind[i]!);
  if (a === isSlowKind(V.kind[j]!)) return false;
  const half = (KIND_LOOK[V.kind[i]!]!.width + KIND_LOOK[V.kind[j]!]!.width) / 2;
  return Math.abs(V.lat[i]! - V.lat[j]!) > half + PASS_CLEAR_M;
}

/** This hour's shares of the two-wheelers among the vehicles that appear (mix.ts). */
export class TwoWheelMix {
  private motorcycle = 0;
  private moped = 0;
  private bicycle = 0;
  private escooter = 0;
  private laneFactor = 1;

  constructor(private readonly data: CyclingData) {}

  /** `weather`: the share still riding in it. */
  setTime(month: number, h: number, weather = 1): void {
    const s = this.data.shares;
    const m = s.motorcycle * (s.motorcycleMonth[month - 1] ?? 1) * weather;
    this.moped = m * s.moped;
    this.motorcycle = m - this.moped;
    const b = s.bicycle * bicycleLevel(s, month, h) * weather;
    this.escooter = b * s.escooter;
    this.bicycle = b - this.escooter;
    this.laneFactor = s.laneFactor;
  }

  /** The kind for r in [0, 1), or 0 for another vehicle: they take the top of the range. */
  pick(r: number, bikes: boolean, laned: boolean): number {
    let q = 1 - r;
    if (q <= this.motorcycle) return KIND.motorcycle;
    q -= this.motorcycle;
    if (q <= this.moped) return KIND.moped;
    if (!bikes) return 0;
    q -= this.moped;
    const f = laned ? this.laneFactor : 1;
    if (q <= this.bicycle * f) return KIND.bicycle;
    return q - this.bicycle * f <= this.escooter * f ? KIND.escooter : 0;
  }

  /** Shares this hour (tests, tools). */
  shares(): { motorcycle: number; moped: number; bicycle: number; escooter: number } {
    const { motorcycle, moped, bicycle, escooter } = this;
    return { motorcycle, moped, bicycle, escooter };
  }
}
