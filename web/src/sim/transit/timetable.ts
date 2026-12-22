// Timetable geometry: where a trip is at a given second, as a pure function of the timetable
// (transit is locked to the game clock; docs/m4-plan.md "Two clocks"). Unit-tested for accuracy.
import { VF_HIGH, VF_UNDERGROUND, type TransitData } from '../data/transit';

/** A vehicle shows at its first stop this long before departure (layover at the terminus), s. */
export const PRESHOW_S = 60;
/** … and stays at the last stop this long after arrival, s. */
export const LINGER_S = 30;

/** Speed assumed when travel time must be taken out of a dwell (m/s). */
const SPREAD_SPEED_MPS = 10;

/** Smooth start and stop between stations (zero speed at the stops, exact stop times). */
function ease(f: number): number {
  return f * f * (3 - 2 * f);
}

/**
 * GTFS times are often whole minutes, so consecutive stops can share a time (zero travel time). In
 * place, per profile: each run of stops between two strictly increasing times gets times spread by
 * distance, with no dwell at the intermediate stops. Stops with real dwell keep their times.
 */
export function spreadEqualTimes(d: TransitData): number {
  let changed = 0;
  for (let f = 0; f + 1 < d.profStart.length; f++) {
    const k0 = d.profStart[f]!;
    const n = d.profStart[f + 1]! - k0;
    const p0 = d.patStart[d.profPattern[f]!]!;
    let a = 0; // last stop with a usable departure
    for (let b = 1; b < n; b++) {
      const ta = d.dep[k0 + a]!;
      if (d.arr[k0 + b]! <= ta && d.dep[k0 + b]! > ta) {
        // no travel time but a dwell: take the travel time out of the dwell (same published minute)
        const dist = d.patDist[p0 + b]! - d.patDist[p0 + a]!;
        d.arr[k0 + b] = Math.min(d.dep[k0 + b]!, ta + Math.ceil(dist / SPREAD_SPEED_MPS));
        changed++;
      }
      if (d.arr[k0 + b]! > ta || b === n - 1) {
        if (b - a > 1) {
          const t0 = d.dep[k0 + a]!;
          const t1 = Math.max(d.arr[k0 + b]!, t0);
          const d0 = d.patDist[p0 + a]!;
          const span = d.patDist[p0 + b]! - d0;
          for (let k = a + 1; k < b; k++) {
            const frac = span > 0 ? (d.patDist[p0 + k]! - d0) / span : (k - a) / (b - a);
            const t = Math.round(t0 + (t1 - t0) * frac);
            if (d.arr[k0 + k] !== t || d.dep[k0 + k] !== t) changed++;
            d.arr[k0 + k] = t;
            d.dep[k0 + k] = t;
          }
        }
        a = b;
      }
    }
  }
  return changed;
}

/**
 * Distance along the pattern's shape (m) `t` seconds after the trip start, or NaN when the vehicle
 * is not out (before PRESHOW_S ahead of departure, after LINGER_S past the last arrival).
 * `skip` (per stop, 1: shut) makes it run through those stops from the one before to the one after.
 */
export function distAt(d: TransitData, profile: number, t: number, skip: Uint8Array | null = null): number {
  const k0 = d.profStart[profile]!;
  const n = d.profStart[profile + 1]! - k0;
  const p0 = d.patStart[d.profPattern[profile]!]!;
  if (t < -PRESHOW_S || t > d.arr[k0 + n - 1]! + LINGER_S) return NaN;
  if (t <= d.dep[k0]!) return d.patDist[p0]!;
  // largest k with dep[k] <= t
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d.dep[k0 + mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  let k = lo;
  if (k >= n - 1) return d.patDist[p0 + n - 1]!;
  let b = k + 1;
  if (skip) {
    while (k > 0 && skip[d.patStop[p0 + k]!]) k--;
    while (b < n - 1 && skip[d.patStop[p0 + b]!]) b++;
  }
  const t0 = d.dep[k0 + k]!;
  const t1 = d.arr[k0 + b]!;
  if (t >= t1) return d.patDist[p0 + b]!; // dwelling at the next stop
  const f = t1 > t0 ? (t - t0) / (t1 - t0) : 1;
  const a = d.patDist[p0 + k]!;
  return a + (d.patDist[p0 + b]! - a) * ease(f);
}

/** Output of shapePoint: x, y (NaN = drape), z, heading (atan2(dz, dx)), underground (0/1). */
export const SHAPE_OUT_LEN = 5;

/** Point at distance `dist` along shape `s` (extrapolated along the end segments). */
export function shapePoint(d: TransitData, s: number, dist: number, out: Float64Array): void {
  const a = d.shapeStart[s]!;
  const b = d.shapeStart[s + 1]! - 1;
  if (b <= a) {
    singlePoint(d, a, out);
    return;
  }
  // segment i..i+1 holding dist
  let lo = a;
  let hi = b - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d.sd[mid]! <= dist) lo = mid;
    else hi = mid - 1;
  }
  segmentPoint(d, lo, dist, out);
}

/** Bits of a shape point's out[4]: underground; on a high deck (both ends of its segment). */
export const PT_UNDER = 1;
export const PT_HIGH = 2;

function singlePoint(d: TransitData, a: number, out: Float64Array): void {
  out[0] = d.sx[a]!;
  out[1] = d.sy[a]!;
  out[2] = d.sz[a]!;
  out[3] = 0;
  out[4] = (d.svf[a]! & VF_UNDERGROUND ? PT_UNDER : 0) | (d.svf[a]! & VF_HIGH ? PT_HIGH : 0);
}

/**
 * shapePoint for many nearby distances on one shape (a walk along the track, the sections of one
 * vehicle): the segment is found from the last call's by a few steps instead of a binary search. The
 * segment chosen is the same (the last one starting at or before dist), so the points are identical.
 */
export class ShapeCursor {
  private shape = -1;
  private i = 0;

  at(d: TransitData, s: number, dist: number, out: Float64Array): void {
    const a = d.shapeStart[s]!;
    const b = d.shapeStart[s + 1]! - 1;
    if (b <= a) {
      singlePoint(d, a, out);
      return;
    }
    const sd = d.sd;
    let i = this.i;
    let k = 0;
    if (s === this.shape && i >= a && i <= b - 1) {
      for (; k < 8 && i < b - 1 && sd[i + 1]! <= dist; k++) i++;
      for (; k < 8 && i > a && sd[i]! > dist; k++) i--;
    } else k = 8;
    if (k >= 8) {
      // a new shape or a long way from the last point: the binary search of shapePoint
      let lo = a;
      let hi = b - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (sd[mid]! <= dist) lo = mid;
        else hi = mid - 1;
      }
      i = lo;
    }
    this.shape = s;
    this.i = i;
    segmentPoint(d, i, dist, out);
  }
}

/** A segment this long or shorter with a height at one end only takes that height (m). */
const RAMP_HOLD_M = 10;

/** Every segment's heading, once: an atan2 per shape point was most of a point's cost (M6b open list). */
function headings(d: TransitData): Float64Array {
  const sh = new Float64Array(d.sx.length);
  for (let i = 0; i + 1 < sh.length; i++)
    sh[i] = Math.atan2(d.sz[i + 1]! - d.sz[i]!, d.sx[i + 1]! - d.sx[i]!);
  d.sh = sh;
  return sh;
}

/** shapePoint on segment i..i+1. */
function segmentPoint(d: TransitData, i: number, dist: number, out: Float64Array): void {
  const len = d.sd[i + 1]! - d.sd[i]!;
  const f = len > 0 ? (dist - d.sd[i]!) / len : 0;
  const dx = d.sx[i + 1]! - d.sx[i]!;
  const dz = d.sz[i + 1]! - d.sz[i]!;
  out[0] = d.sx[i]! + dx * f;
  out[2] = d.sz[i]! + dz * f;
  const y0 = d.sy[i]!;
  const y1 = d.sy[i + 1]!;
  // a height where both ends have one (deck, tunnel). A short segment with one: the pipeline gave the
  // draped neighbour of a deck or tunnel end the ground's height (pack/under.py), so that height holds
  // for it. Draped instead, a tram at a portal stood on the coarse drawn terrain of the rock face over
  // the mouth, 20 m up (Vyšehrad, user 2026-12-21: "they climb the hill before disappearing").
  const n0 = Number.isNaN(y0);
  const n1 = Number.isNaN(y1);
  out[1] =
    !n0 && !n1
      ? y0 + (y1 - y0) * Math.min(Math.max(f, 0), 1)
      : n0 === n1 || len > RAMP_HOLD_M
        ? NaN
        : n0
          ? y1
          : y0;
  out[3] = (d.sh ?? headings(d))[i]!;
  out[4] =
    ((d.svf[i]! | d.svf[i + 1]!) & VF_UNDERGROUND ? PT_UNDER : 0) |
    (d.svf[i]! & d.svf[i + 1]! & VF_HIGH ? PT_HIGH : 0);
}
