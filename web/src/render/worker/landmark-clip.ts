// Landmark parts in the generic massing (M2b round 7 part 4, pipeline pack/landmarks.py): a building
// replaced by a landmark model is dropped, and one a landmark part rises out of (a town hall tower,
// a museum dome) loses the faces inside the part's circle above the part's base. The parametric
// model (render/landmarks/) draws those parts instead.
import { BFLAG, TILE } from '../../data/tile';
import type { Out } from './mesh-out';

const PLAN_SLACK = 1.1; // squared-radius slack for vertices on the circle edge

function inside(p: ArrayLike<number>, i: number, cx: number, cz: number, r2: number): boolean {
  const dx = p[i]! - cx;
  const dz = p[i + 2]! - cz;
  return dx * dx + dz * dz < r2;
}

/** Building id -> clip circles [x, z, r, y]* in scene coords and absolute metres. */
export type Clips = Map<number, number[]>;

/** Clip circles from the flat [id, x, z, r, y]* list the main thread sends once. */
export function clipsFrom(flat: Float64Array | null): Clips {
  const out: Clips = new Map();
  if (!flat) return out;
  for (let i = 0; i + 4 < flat.length; i += 5) {
    const id = flat[i]!;
    let list = out.get(id);
    if (!list) out.set(id, (list = []));
    list.push(flat[i + 1]!, flat[i + 2]!, flat[i + 3]!, flat[i + 4]!);
  }
  return out;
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
    const x = (p[a]! + p[b]! + p[d]!) / 3 + ox;
    const y = (p[a + 1]! + p[b + 1]! + p[d + 1]!) / 3 + base;
    const z = (p[a + 2]! + p[b + 2]! + p[d + 2]!) / 3 + oz;
    let drop = false;
    for (let k = 0; k < c.length && !drop; k += 4) {
      const cx = c[k]! - ox;
      const cz = c[k + 1]! - oz;
      const r2 = c[k + 2]! * c[k + 2]! * PLAN_SLACK;
      const dx = x - c[k]!;
      const dz = z - c[k + 1]!;
      // only faces wholly inside the circle in plan: a long nave roof or gable triangle whose centre
      // happens to fall in the circle stays (the model covers its inner part) instead of leaving a hole
      drop =
        y > c[k + 3]! &&
        dx * dx + dz * dz < c[k + 2]! * c[k + 2]! &&
        inside(p, a, cx, cz, r2) &&
        inside(p, b, cx, cz, r2) &&
        inside(p, d, cx, cz, r2);
    }
    if (drop) continue;
    idx[w] = idx[t]!;
    idx[w + 1] = idx[t + 1]!;
    idx[w + 2] = idx[t + 2]!;
    w += 3;
  }
  o.idx.length = w;
}
