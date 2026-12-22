// Where a unit at a fire can hit the burning building (user 2026-12-22: "the water stream gets through
// another building"). The jet used to go straight to the nearest point of the outline, whatever stood in
// between. Now the outline is tried point by point, and only what the water reaches without passing a
// building counts; the jet then sweeps along the stretch of that facade it can reach.
import type { Buildings } from '../buildings';

/** Points tried along a facade (m apart). */
const STEP_M = 2;
/** The jet plays on at most this much of the facade (m either side of the nearest point it reaches). */
const SWEEP_M = 6;

/** The nozzle of an engine's monitor and of a raised ladder above the street (m). */
export const MONITOR_M = 3.4;
/** The arc of a monitor's jet over `len` m (m above the straight line; spray-layer.ts draws the same). */
export function monitorArch(len: number): number {
  return 1.5 + 0.12 * len;
}
/** ... and of a hand-held hose's. */
export function hoseArch(len: number): number {
  return 0.3 + 0.04 * len;
}
/** Where on the facade a monitor aims (m above the street) on a building `h` m high. */
export function monitorAim(h: number): number {
  return Math.min(h * 0.55, 16.5);
}

/**
 * The part of outline `ring` (x, z pairs) of building `b`, `h` m high, that water from (x, z), `y` m up,
 * reaches within `reach` m, nearest first: its two ends along one facade into out[0..3]. Returns the
 * distance to the nearest point of it, or Infinity. Without building data everything in reach is clear.
 */
export function aimStretch(
  B: Buildings | null,
  ring: readonly number[],
  b: number,
  h: number,
  x: number,
  y: number,
  z: number,
  reach: number,
  out: Float64Array,
  /** A raised ladder instead of a jet: straight up to the roof's edge. */
  ladder = false,
): number {
  const n = ring.length >> 1;
  const ty = ladder ? h + 1 : monitorAim(h);
  let best = reach;
  let be = -1;
  let bf = 0;
  const free = (px: number, pz: number, d: number): boolean =>
    !B || B.clear(x, y, z, px, ty, pz, ladder ? 0 : monitorArch(d), b);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[2 * i]!;
    const az = ring[2 * i + 1]!;
    const ex = ring[2 * j]! - ax;
    const ez = ring[2 * j + 1]! - az;
    const len = Math.hypot(ex, ez);
    if (len < 1) continue;
    const m = Math.max(1, Math.round(len / STEP_M));
    for (let k = 0; k < m; k++) {
      const f = (k + 0.5) / m;
      const px = ax + ex * f;
      const pz = az + ez * f;
      const d = Math.hypot(px - x, pz - z);
      if (d >= best || !free(px, pz, d)) continue;
      best = d;
      be = i;
      bf = f;
    }
  }
  if (be < 0) return Infinity;
  const j = (be + 1) % n;
  const ax = ring[2 * be]!;
  const az = ring[2 * be + 1]!;
  const ex = ring[2 * j]! - ax;
  const ez = ring[2 * j + 1]! - az;
  const len = Math.hypot(ex, ez);
  for (let side = 0; side < 2; side++) {
    const s = side ? 1 : -1;
    let f = bf;
    for (let k = 1; k * STEP_M <= SWEEP_M; k++) {
      const g = bf + (s * k * STEP_M) / len;
      if (g < 0 || g > 1) break;
      const px = ax + ex * g;
      const pz = az + ez * g;
      const d = Math.hypot(px - x, pz - z);
      if (d > reach || !free(px, pz, d)) break;
      f = g;
    }
    out[2 * side] = ax + ex * f;
    out[2 * side + 1] = az + ez * f;
  }
  return best;
}

/** The hose crew stands this far from the facade (m), nearest first choice first. */
const HOSE_OFF_M = [7, 5, 10, 14] as const;
/** A hose line of this length at most (m; estimate), held this high, aimed at the lower windows. */
export const HOSE_M = 60;
export const NOZZLE_M = 1.12;
export function hoseAim(h: number): number {
  return Math.min(4.5, h * 0.4);
}

/**
 * Where the hose crew of a unit at (x, z) stands to spray the middle of `stretch` (aimStretch): its hose
 * lies along a way past the buildings and its water reaches the facade. Into out[0..1]; false: nowhere.
 */
export function hoseSpot(
  B: Buildings | null,
  b: number,
  h: number,
  x: number,
  z: number,
  stretch: Float64Array,
  out: Float64Array,
): boolean {
  const mx = (stretch[0]! + stretch[2]!) / 2;
  const mz = (stretch[1]! + stretch[3]!) / 2;
  const d = Math.hypot(x - mx, z - mz) || 1;
  if (d > HOSE_M) return false;
  // towards the unit, then square to the facade
  let nx = stretch[3]! - stretch[1]!;
  let nz = stretch[0]! - stretch[2]!;
  const nl = Math.hypot(nx, nz);
  if (nl < 0.5) {
    nx = x - mx;
    nz = z - mz;
  } else if (nx * (x - mx) + nz * (z - mz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  const n1 = Math.hypot(nx, nz) || 1;
  for (let way = 0; way < 2; way++) {
    const ux = way ? nx / n1 : (x - mx) / d;
    const uz = way ? nz / n1 : (z - mz) / d;
    for (const off of HOSE_OFF_M) {
      if (off > d - 2.5) continue;
      const hx = mx + ux * off;
      const hz = mz + uz * off;
      if (B) {
        if (B.at(hx, hz, 0.6) || !B.clear(x, 1, z, hx, 1, hz, 0, -1)) continue;
        if (!B.clear(hx, NOZZLE_M, hz, mx, hoseAim(h), mz, hoseArch(off), b)) continue;
      }
      out[0] = hx;
      out[1] = hz;
      return true;
    }
  }
  return false;
}
