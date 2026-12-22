// The course of a city event for the drawing (render/fx/crowd-layer.ts; user 2026-12-22: "make the Marathon
// visible as a race"): the closed streets come as loose pieces (city_events.json); here they are joined into
// long paths, a point every few metres with the street's height (decks) and the width between its kerbs.
// Asked for once per event over the query channel (core.ts 'course:<event id>').

/** Numbers per point of a course: x, z, y (null: on the terrain), half the width the race takes (m). */
export const COURSE_ROW = 4;

/** Pieces whose ends are this close (m) are one street; paths shorter than this are left out (m). */
const JOIN_M = 18;
const SHORT_M = 90;
const STEP_M = 8;
/** A path beside a longer one (the other carriageway) is cut where it is closer to it than this (m). */
const BESIDE_M = 24;
/** The race takes the middle of the street, at least and at most this far to each side (m). */
const HALF_M: readonly [number, number] = [2.2, 3.4];

export type RoadAt = (x: number, z: number, out: Float64Array) => boolean;

/** Loose polylines joined end to end into paths, the longest first; each piece is used once. */
export function joined(lines: readonly number[][]): number[][] {
  const left = lines.filter((l) => l.length >= 4).map((l) => l.slice());
  left.sort((a, b) => lengthOf(b) - lengthOf(a));
  const out: number[][] = [];
  while (left.length) {
    let path = left.shift()!;
    for (let turn = 0; turn < 2; turn++) {
      for (;;) {
        const k = next(path, left);
        if (k < 0) break;
        const add = left.splice(k, 1)[0]!;
        const n = path.length;
        const near = Math.hypot(add[0]! - path[n - 2]!, add[1]! - path[n - 1]!);
        const far = Math.hypot(add[add.length - 2]! - path[n - 2]!, add[add.length - 1]! - path[n - 1]!);
        path = path.concat(near <= far ? add : reversed(add));
      }
      path = reversed(path);
    }
    out.push(path);
  }
  return out.sort((a, b) => lengthOf(b) - lengthOf(a));
}

/** The piece that goes on from the end of `path` most nearly straight ahead, or -1. */
function next(path: number[], left: readonly number[][]): number {
  const n = path.length;
  const x = path[n - 2]!;
  const z = path[n - 1]!;
  const dx = x - path[n - 4]!;
  const dz = z - path[n - 3]!;
  const d = Math.hypot(dx, dz) || 1;
  let best = -1;
  let bestC = -0.35; // (not back the way it came: the other carriageway)
  left.forEach((l, k) => {
    for (const e of [0, 1]) {
      const m = l.length;
      const ex = e ? l[m - 2]! : l[0]!;
      const ez = e ? l[m - 1]! : l[1]!;
      if (Math.hypot(ex - x, ez - z) > JOIN_M) continue;
      const fx = (e ? l[m - 4]! : l[2]!) - ex;
      const fz = (e ? l[m - 3]! : l[3]!) - ez;
      const c = (fx * dx + fz * dz) / (d * (Math.hypot(fx, fz) || 1));
      if (c > bestC) {
        bestC = c;
        best = k;
      }
    }
  });
  return best;
}

function reversed(l: readonly number[]): number[] {
  const out: number[] = [];
  for (let k = l.length - 2; k >= 0; k -= 2) out.push(l[k]!, l[k + 1]!);
  return out;
}

export function lengthOf(l: readonly number[]): number {
  let s = 0;
  for (let k = 2; k < l.length; k += 2) s += Math.hypot(l[k]! - l[k - 2]!, l[k + 1]! - l[k - 1]!);
  return s;
}

/** The courses of an event: paths of COURSE_ROW numbers per point. */
export function courseOf(lines: readonly number[][], road: RoadAt | null): (number | null)[][] {
  const out: (number | null)[][] = [];
  const kept: number[][] = [];
  const pt = new Float64Array(10);
  for (const path of joined(lines)) {
    let row: (number | null)[] = [];
    let pts: number[] = [];
    const mine: number[][] = [];
    const flush = (): void => {
      if (lengthOf(pts) >= SHORT_M || (!out.length && !kept.length)) {
        out.push(row);
        mine.push(pts);
      }
      row = [];
      pts = [];
    };
    for (const [x, z] of steps(path)) {
      if (kept.some((q) => closeTo(q, x, z))) {
        if (pts.length) flush();
        continue;
      }
      let y: number | null = null;
      let half = HALF_M[0] + 0.4;
      if (road?.(x, z, pt)) {
        y = Number.isNaN(pt[9]!) ? null : pt[9]!;
        half = Math.min(Math.max(Math.min(pt[5]!, pt[6]!), HALF_M[0]), HALF_M[1]);
      }
      row.push(x, z, y, half);
      pts.push(x, z);
    }
    if (pts.length) flush();
    kept.push(...mine);
  }
  return out;
}

function closeTo(q: readonly number[], x: number, z: number): boolean {
  for (let k = 0; k < q.length; k += 2)
    if (Math.abs(q[k]! - x) < BESIDE_M && Math.hypot(q[k]! - x, q[k + 1]! - z) < BESIDE_M) return true;
  return false;
}

function steps(l: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  let carry = 0;
  for (let k = 2; k < l.length; k += 2) {
    const dx = l[k]! - l[k - 2]!;
    const dz = l[k + 1]! - l[k - 1]!;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) continue;
    let s = carry;
    for (; s < d; s += STEP_M) out.push([l[k - 2]! + (dx * s) / d, l[k - 1]! + (dz * s) / d]);
    carry = s - d;
  }
  out.push([l[l.length - 2]!, l[l.length - 1]!]);
  return out;
}
