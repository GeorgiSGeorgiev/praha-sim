// Smoother rail lines (user item 9, 2026-12-03): GTFS rail shapes are snapped to the OSM tracks
// segment by segment, and in station throats (Praha hlavní nádraží) neighbouring segments land on
// different parallel tracks, so trains zig-zagged across the yard and turned their noses at every
// hop. Train and metro shapes are smoothed once at load: each vertex moves to the weighted mean of
// its neighbours within WINDOW_M along the shape (a triangle kernel), so a hop between tracks becomes
// a gentle S-bend and a straight run stays straight. Distances along the shape (`sd`, and with them
// stops and timetables) are left as they are: the path changes by a few metres, its length hardly.
// Tram shapes get a second step that eases only what still zig-zags (relaxKinks).
import { MODE, type TransitData } from '../data/transit';

/**
 * Half the kernel width along the shape (m), per mode. Trams (user 2026-12-21: wagons swayed left and
 * right while the front ran straight, rear ones fell behind and caught up): their shapes step sideways
 * by up to 2 m over a few metres where snapping changed segment (230 such places in the pilot,
 * simQuery('kinks')); 5 m smooths those and moves a real curve of 20 m radius by about 0.1 m.
 */
const WINDOW_M: Partial<Record<number, number>> = { [MODE.rail]: 30, [MODE.metro]: 15, [MODE.tram]: 5 };

/** Mode of the routes run on each shape (-1: no trip uses it). */
export function shapeModes(d: TransitData): Int16Array {
  const S = d.shapeStart.length - 1;
  const mode = new Int16Array(S).fill(-1);
  for (let t = 0; t < d.tripRoute.length; t++) {
    const s = d.patShape[d.profPattern[d.tripProfile[t]!]!]!;
    if (mode[s]! < 0) mode[s] = d.routeMode[d.tripRoute[t]!]!;
  }
  return mode;
}

/** Smooth the train, metro and tram shapes in place (x and z; heights and distances unchanged). */
export function smoothRailShapes(d: TransitData): void {
  const mode = shapeModes(d);
  const tmp = { buf: new Float64Array(0) };
  for (let s = 0; s < mode.length; s++) {
    const w = WINDOW_M[mode[s]!];
    if (!w) continue;
    for (let pass = 0; pass < PASSES; pass++) smoothShape(d, s, w, tmp);
    if (mode[s] === MODE.tram) relaxKinks(d, s);
  }
}

/** A turn of at least this (rad) and an opposite one within PAIR_M along the shape are a zig-zag (kinks.ts). */
const TURN_MIN = 0.12;
const PAIR_M = 12;
/** Vertices this far to either side of a zig-zag are eased (m), in at most ROUNDS rounds. */
const EASE_M = 10;
const ROUNDS = 40;
/** No vertex moves further than this from where it was: the tram stays on its track (m). */
const MOVE_MAX_M = 1.2;

/**
 * Eases the zig-zags left in shape s: only the vertices about one move, each towards the line between its
 * neighbours (by their distances: vertices are 1 to 6 m apart), until the path no longer turns one way
 * and back. A curve that turns one way only is never touched.
 */
function relaxKinks(d: TransitData, s: number): void {
  const a = d.shapeStart[s]!;
  const b = d.shapeStart[s + 1]!;
  const n = b - a;
  if (n < 5) return;
  const x0 = d.sx.slice(a, b);
  const z0 = d.sz.slice(a, b);
  const move = new Uint8Array(n);
  for (let round = 0; round < ROUNDS; round++) {
    move.fill(0);
    let any = false;
    for (let i = 1; i < n - 1; i++) {
      const t = turnAt(d, a + i);
      if (Math.abs(t) < TURN_MIN) continue;
      for (let j = i + 1; j < n - 1 && d.sd[a + j]! - d.sd[a + i]! <= PAIR_M; j++) {
        const u = turnAt(d, a + j);
        if (Math.abs(u) < TURN_MIN || u * t > 0) continue;
        any = true;
        for (let k = i; k > 0 && d.sd[a + i]! - d.sd[a + k]! <= EASE_M; k--) move[k] = 1;
        for (let k = i; k < n - 1 && d.sd[a + k]! - d.sd[a + j]! <= EASE_M; k++) move[k] = 1;
        break;
      }
    }
    if (!any) return;
    for (let k = 1; k < n - 1; k++) {
      if (!move[k]) continue;
      const v = a + k;
      const p = Math.hypot(d.sx[v]! - d.sx[v - 1]!, d.sz[v]! - d.sz[v - 1]!);
      const q = Math.hypot(d.sx[v + 1]! - d.sx[v]!, d.sz[v + 1]! - d.sz[v]!);
      const f = p + q > 0 ? p / (p + q) : 0.5;
      const mx = d.sx[v - 1]! + (d.sx[v + 1]! - d.sx[v - 1]!) * f;
      const mz = d.sz[v - 1]! + (d.sz[v + 1]! - d.sz[v - 1]!) * f;
      const dx = d.sx[v]! + 0.5 * (mx - d.sx[v]!) - x0[k]!;
      const dz = d.sz[v]! + 0.5 * (mz - d.sz[v]!) - z0[k]!;
      const m = Math.max(1, Math.hypot(dx, dz) / MOVE_MAX_M);
      d.sx[v] = x0[k]! + dx / m;
      d.sz[v] = z0[k]! + dz / m;
    }
  }
}

/** Signed heading change at vertex i (rad). */
function turnAt(d: TransitData, i: number): number {
  const ax = d.sx[i]! - d.sx[i - 1]!;
  const az = d.sz[i]! - d.sz[i - 1]!;
  const bx = d.sx[i + 1]! - d.sx[i]!;
  const bz = d.sz[i + 1]! - d.sz[i]!;
  return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
}

/** Two passes of the triangle kernel: hops a little shorter than the window leave no ripple. */
const PASSES = 2;

function smoothShape(d: TransitData, s: number, w: number, scratch: { buf: Float64Array }): void {
  const a = d.shapeStart[s]!;
  const b = d.shapeStart[s + 1]!;
  const n = b - a;
  if (n < 3) return;
  if (scratch.buf.length < n * 2) scratch.buf = new Float64Array(n * 2);
  const tmp = scratch.buf;
  let lo = a;
  let hi = a;
  for (let i = a; i < b; i++) {
    const di = d.sd[i]!;
    // shrink the window near the ends so the end points stay where they are
    const r = Math.min(w, di - d.sd[a]!, d.sd[b - 1]! - di);
    while (d.sd[lo]! < di - r) lo++;
    while (hi + 1 < b && d.sd[hi + 1]! <= di + r) hi++;
    let sx = 0;
    let sz = 0;
    let sw = 0;
    for (let j = lo; j <= hi; j++) {
      const k = r > 0 ? 1 - Math.abs(d.sd[j]! - di) / (r * 1.0001) : 1;
      if (k <= 0) continue;
      sx += d.sx[j]! * k;
      sz += d.sz[j]! * k;
      sw += k;
    }
    tmp[(i - a) * 2] = sw > 0 ? sx / sw : d.sx[i]!;
    tmp[(i - a) * 2 + 1] = sw > 0 ? sz / sw : d.sz[i]!;
  }
  for (let i = a; i < b; i++) {
    d.sx[i] = tmp[(i - a) * 2]!;
    d.sz[i] = tmp[(i - a) * 2 + 1]!;
  }
}
