// Landmark parts in the generic massing (pipeline prague_pipeline/landmarks/placement.py): a building
// replaced by a landmark model is dropped, and one a landmark tower rises out of (a town hall tower,
// a cathedral tower, a museum dome) loses the faces inside the tower's plan above the tower's base.
// The parametric model (render/landmarks/) draws the tower instead.
//
// Only faces whose three corners all lie inside the tower's own plan (square, hexagon, octagon or
// round, at its bearing, plus a small margin) are dropped. Clipping by a wider circle, or by face
// centroids, removed the roof around the foot of the tower and long nave and gable triangles, which
// left holes between the tower and the building (St Vitus, the Old Town Hall).
import { BFLAG, TILE } from '../../data/tile';
import type { Out } from './mesh-out';

/** Building id -> clips [x, z, r, y, half w, half d, azimuth, sides, top]* (scene coords, absolute m). */
export type Clips = Map<number, number[]>;

const STRIDE = 9; // per clip in a building's list (the flat list adds the id in front)
const MARGIN = 0.4; // m beyond the plan: a face on the tower's wall line still counts as inside
// a wall starting this far under the clip top (pipeline CLIP_ABOVE_M 0.5 over the model's top, plus
// 0.3 m) or higher stands on the tower's roof: it belongs to a taller neighbour and stays
const WALL_ON_TOP_M = 0.8;

/** Clips from the flat [id, x, z, r, y, hw, hd, az, sides, top]* list the main thread sends once. */
export function clipsFrom(flat: Float64Array | null): Clips {
  const out: Clips = new Map();
  if (!flat) return out;
  for (let i = 0; i + STRIDE < flat.length; i += STRIDE + 1) {
    const id = flat[i]!;
    let list = out.get(id);
    if (!list) out.set(id, (list = []));
    for (let k = 1; k <= STRIDE; k++) list.push(flat[i + k]!);
  }
  return out;
}

/** Is the point (dx, dz) from the plan centre inside the plan (u across, v along the front)? */
function inPlan(dx: number, dz: number, hw: number, hd: number, az: number, sides: number): boolean {
  const a = (az * Math.PI) / 180;
  const u = dx * Math.cos(a) + dz * Math.sin(a);
  const v = dx * Math.sin(a) - dz * Math.cos(a);
  const w = hw + MARGIN;
  const d = hd + MARGIN;
  if (sides === 0) return (u * u) / (w * w) + (v * v) / (d * d) <= 1; // round (or oval)
  if (sides === 4) return Math.abs(u) <= w && Math.abs(v) <= d;
  // regular polygons with flats at hw across: test the flats of every direction
  const n = sides;
  for (let k = 0; k < n; k++) {
    const t = Math.PI / n + (2 * Math.PI * k) / n; // the lathe puts corners at pi/n + 2 pi k/n
    const m = t + Math.PI / n; // flat normal between corners k and k + 1
    if (u * Math.cos(m) + v * Math.sin(m) > w) return false;
  }
  return true;
}

/**
 * Drop or clip the triangles building `b` emitted since index `t0` (call after its massing).
 * `tx`, `tz`, `base` place the tile-local output in the scene.
 */
export function landmarkFinish(
  o: Out,
  t0: number,
  flags: number,
  id: number,
  clips: Clips,
  tx: number,
  tz: number,
  base: number,
): void {
  if (flags & BFLAG.landmarkHide) {
    o.idx.length = t0;
    return;
  }
  if (!(flags & BFLAG.landmarkClip)) return;
  const c = clips.get(id);
  if (!c) return;
  const idx = o.idx.data;
  const p = o.pos.data;
  const ox = tx * TILE;
  const oz = tz * TILE;
  let w = t0;
  for (let t = t0; t < o.idx.length; t += 3) {
    const a = 3 * idx[t]!;
    const b = 3 * idx[t + 1]!;
    const d = 3 * idx[t + 2]!;
    const y = (p[a + 1]! + p[b + 1]! + p[d + 1]!) / 3 + base;
    const yHi = Math.max(p[a + 1]!, p[b + 1]!, p[d + 1]!) + base;
    // roof surfaces (not walls) above the model's top stay: walls inside the plan are always replaced
    const ux = p[b]! - p[a]!;
    const uy = p[b + 1]! - p[a + 1]!;
    const uz = p[b + 2]! - p[a + 2]!;
    const vx = p[d]! - p[a]!;
    const vy = p[d + 1]! - p[a + 1]!;
    const vz = p[d + 2]! - p[a + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const roofFace = Math.abs(ny) > 0.35 * Math.hypot(nx, ny, nz);
    const yLo = Math.min(p[a + 1]!, p[b + 1]!, p[d + 1]!) + base;
    let drop = false;
    for (let k = 0; k < c.length && !drop; k += STRIDE) {
      // above the tower's base; roof faces reaching above its top (the building's own dome over a
      // smaller model) stay rather than leave a pit, and so do walls standing on the tower's roof
      // (a taller block beside it: the Dancing House office block over Fred, 2026-12-04)
      const top = c[k + 8]!;
      if (y <= c[k + 3]! || (roofFace ? yHi > top : yLo >= top - WALL_ON_TOP_M)) continue;
      const cx = c[k]! - ox;
      const cz = c[k + 1]! - oz;
      const hw = c[k + 4]!;
      const hd = c[k + 5]!;
      const az = c[k + 6]!;
      const n = c[k + 7]!;
      drop =
        inPlan(p[a]! - cx, p[a + 2]! - cz, hw, hd, az, n) &&
        inPlan(p[b]! - cx, p[b + 2]! - cz, hw, hd, az, n) &&
        inPlan(p[d]! - cx, p[d + 2]! - cz, hw, hd, az, n);
    }
    if (drop) continue;
    idx[w] = idx[t]!;
    idx[w + 1] = idx[t + 1]!;
    idx[w + 2] = idx[t + 2]!;
    w += 3;
  }
  o.idx.length = w;
}
