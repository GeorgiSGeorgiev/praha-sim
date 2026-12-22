// Where fences and fans may stand along a race's course: never in the way of the course itself, on the inside
// of a sharp corner or where it comes back beside or over itself (user 2026-12-22: fences stood across the
// course where it crossed itself), and not where it is squeezed past a house (course.py THIN_M).
import type { Path } from './crowd-place';

/** Bits per place and side. */
export const NO_FENCE = 1;
export const NO_FANS = 2;
/** Narrower than this each side of the middle (m) nothing stands beside the course. */
const THIN_M = 1.2;
/** Something this far inside the course's edge is in the way (m). */
const INSIDE_M = 0.4;
/** Fans stand about this far outside the edge (m). */
const FANS_M = 1.1;
/** Heights further apart than this (m) are on different levels. */
const LEVEL_M = 3;

/** Per place (every `each` m from `first`) and side (left, right): NO_* bits. `step`: m between points. */
export function barred(p: Path, step: number, first: number, each: number): Uint8Array {
  const count = Math.max(0, Math.ceil(((p.n - 1) * step - first) / each));
  const out = new Uint8Array(2 * count);
  for (let i = 0; i < count; i++) {
    const u = (first + i * each) / step;
    const k = Math.min(Math.floor(u), p.n - 2);
    const f = u - k;
    const dx = p.x[k + 1]! - p.x[k]!;
    const dz = p.z[k + 1]! - p.z[k]!;
    const d = Math.hypot(dx, dz) || 1;
    const x = p.x[k]! + dx * f;
    const z = p.z[k]! + dz * f;
    const half = p.half[k]! + (p.half[k + 1]! - p.half[k]!) * f;
    for (let q = 0; q < 2; q++) {
      const at = (lat: number): boolean => {
        const l = q ? lat : -lat;
        return onCourse(p, k, x - (dz / d) * l, z + (dx / d) * l);
      };
      if (half < THIN_M) out[2 * i + q] = NO_FENCE | NO_FANS;
      else out[2 * i + q] = (at(half + 0.1) ? NO_FENCE : 0) | (at(half + FANS_M) ? NO_FANS : 0);
    }
  }
  return out;
}

/** Whether (x, z) lies inside the course, on the level of its stretch k0. */
function onCourse(p: Path, k0: number, x: number, z: number): boolean {
  const y0 = p.y[k0]!;
  for (let k = 0; k + 1 < p.n; k++) {
    if (k === k0) continue;
    const ax = p.x[k]!;
    const az = p.z[k]!;
    if (Math.abs(ax - x) > 24 || Math.abs(az - z) > 24) continue;
    // (a height only on one of them: a deck or a tunnel, and a street; next to each other it is one course)
    const y = p.y[k]!;
    if (Math.abs(k - k0) > 3 && (Number.isNaN(y) !== Number.isNaN(y0) || Math.abs(y - y0) > LEVEL_M))
      continue;
    const ex = p.x[k + 1]! - ax;
    const ez = p.z[k + 1]! - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    const half = p.half[k]! + (p.half[k + 1]! - p.half[k]!) * t - INSIDE_M;
    if (half > 0 && (x - ax - ex * t) ** 2 + (z - az - ez * t) ** 2 < half * half) return true;
  }
  return false;
}
