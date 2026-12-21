// Zig-zags in transit shapes (tools: simQuery('kinks'); user 2026-12-21: tram wagons swayed left and
// right while the front went straight, and rear sections fell behind and caught up). A zig-zag is a
// pair of opposite turns close together along a shape: the path steps sideways and back. Each pair is
// reported once per place with its sideways step, so the worst places can be looked at and fixed.
import { MODE, type TransitData } from '../data/transit';
import { shapeModes } from './smooth';

/** Turns smaller than this are not counted (rad). */
const TURN_MIN = 0.12;
/** Two opposite turns within this distance along the shape form a zig-zag (m). */
const PAIR_M = 12;

/**
 * Zig-zags of the shapes run by `mode` (default trams): `count`, and the worst `limit` as
 * [x, z, sideways step (m), length (m), shape] sorted by step.
 */
export function shapeKinks(
  d: TransitData,
  mode: number = MODE.tram,
  limit = 25,
): { count: number; hist: number[]; worst: number[][]; small: number[][] } {
  const modes = shapeModes(d);
  const out: number[][] = [];
  const seen = new Set<number>();
  for (let s = 0; s < modes.length; s++) {
    if (modes[s] !== mode) continue;
    const a = d.shapeStart[s]!;
    const b = d.shapeStart[s + 1]!;
    for (let i = a + 1; i < b - 1; i++) {
      const t1 = turn(d, i);
      if (Math.abs(t1) < TURN_MIN) continue;
      for (let j = i + 1; j < b - 1 && d.sd[j]! - d.sd[i]! <= PAIR_M; j++) {
        const t2 = turn(d, j);
        if (Math.abs(t2) < TURN_MIN || Math.sign(t2) === Math.sign(t1)) continue;
        // the sideways step: how far the vertex after the pair lies from the line before it
        const hx = d.sx[i]! - d.sx[i - 1]!;
        const hz = d.sz[i]! - d.sz[i - 1]!;
        const hl = Math.hypot(hx, hz) || 1;
        const k = Math.min(j + 1, b - 1);
        const step = Math.abs(((d.sx[k]! - d.sx[i]!) * hz - (d.sz[k]! - d.sz[i]!) * hx) / hl);
        const cell = Math.round(d.sx[i]! / 10) * 100000 + Math.round(d.sz[i]! / 10);
        if (!seen.has(cell)) {
          seen.add(cell);
          out.push([
            Math.round(d.sx[i]!),
            Math.round(d.sz[i]!),
            Math.round(step * 100) / 100,
            Math.round(d.sd[j]! - d.sd[i]!),
            s,
          ]);
        }
        break;
      }
    }
  }
  out.sort((p, q) => q[2]! - p[2]!);
  // by sideways step: under 0.5, 1, 2, 4 m, and more (small ones are snapping noise, big ones real S-bends)
  const hist = [0, 0, 0, 0, 0];
  for (const k of out) hist[k[2]! < 0.5 ? 0 : k[2]! < 1 ? 1 : k[2]! < 2 ? 2 : k[2]! < 4 ? 3 : 4]!++;
  const small = out.filter((k) => k[2]! < 2).slice(0, limit);
  return { count: out.length, hist, worst: out.slice(0, limit), small };
}

/** Signed heading change at vertex i (rad). */
function turn(d: TransitData, i: number): number {
  const h0 = Math.atan2(d.sz[i]! - d.sz[i - 1]!, d.sx[i]! - d.sx[i - 1]!);
  const h1 = Math.atan2(d.sz[i + 1]! - d.sz[i]!, d.sx[i + 1]! - d.sx[i]!);
  let t = h1 - h0;
  if (t > Math.PI) t -= 2 * Math.PI;
  if (t < -Math.PI) t += 2 * Math.PI;
  return t;
}

/**
 * Shape vertices within r m of (x, z) (tools: simQuery('shape-near:x,z,r')): [shape, mode, x, z, y
 * (NaN: draped), flags (VF_*), distance along]; at most 200.
 */
export function shapeNear(d: TransitData, x: number, z: number, r: number, only = -1): number[][] {
  const modes = shapeModes(d);
  const out: number[][] = [];
  for (let s = 0; s < modes.length && out.length < 200; s++) {
    if (modes[s]! < 0 || (only >= 0 && s !== only)) continue;
    for (let i = d.shapeStart[s]!; i < d.shapeStart[s + 1]! && out.length < 200; i++) {
      if (Math.hypot(d.sx[i]! - x, d.sz[i]! - z) > r) continue;
      out.push([
        s,
        modes[s]!,
        Math.round(d.sx[i]! * 10) / 10,
        Math.round(d.sz[i]! * 10) / 10,
        Math.round(d.sy[i]! * 10) / 10,
        d.svf[i]!,
        Math.round(d.sd[i]!),
      ]);
    }
  }
  return out;
}
