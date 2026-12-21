// Smoother rail lines (user item 9, 2026-12-03): GTFS rail shapes are snapped to the OSM tracks
// segment by segment, and in station throats (Praha hlavní nádraží) neighbouring segments land on
// different parallel tracks, so trains zig-zagged across the yard and turned their noses at every
// hop. Train and metro shapes are smoothed once at load: each vertex moves to the weighted mean of
// its neighbours within WINDOW_M along the shape (a triangle kernel), so a hop between tracks becomes
// a gentle S-bend and a straight run stays straight. Distances along the shape (`sd`, and with them
// stops and timetables) are left as they are: the path changes by a few metres, its length hardly.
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
  }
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
