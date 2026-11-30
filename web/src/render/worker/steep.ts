// Steep LOD2 roof faces: near-vertical ones (facades modelled as roof faces: towers, stepped
// volumes) become windowed walls; mansard slopes, spires and helmets stay roofs.
//
// Which side of a near-vertical face is outside cannot be told reliably (the ring orientation of the
// source model is not consistent, and a tower stands off the footprint centre), so steep faces are
// emitted with both windings: from any side the camera sees the copy that faces it, and inside a
// closed volume the other copy is culled. Before, faces of off-centre spires and towers vanished
// whenever their single copy pointed the wrong way.
import earcut from 'earcut';
import { FACADE_BYTES } from '../../data/tile';
import { KIND, ROLE_TOWER, ROLE_UPPER, type Out } from './mesh-out';

/** Roof faces steeper than ~66° take this path (both windings); see WALL_MAX_NY for walls. */
export const VERTICAL_NY = 0.4;
/** A face narrowing to under this share of its base width (top vs bottom fifth) is a spire. */
const SPIRE_TOP_SHARE = 0.35;
const SPIRE_MIN_NY = 0.06; // truly vertical faces are walls even when they taper (lookout towers)
/**
 * Only faces steeper than ~80° are walls with windows (facades modelled as roof faces); 66–80°
 * faces are mansard slopes and stay roof, dormers come from the kits (a museum roof otherwise got
 * windows on some slopes and not on others).
 */
const WALL_MAX_NY = 0.17;
/** A wall rising this far above the eave (and at least 0.6 × the body height) belongs to a tower ... */
const TOWER_RISE_M = 8;
/** ... when it is at most this wide: wider high volumes are ordinary upper storeys. */
const TOWER_MAX_W = 14;

/** Window bays on a synthetic facade `len` metres long, from the building's record bay width. */
export function upperBays(facade: Uint8Array, b: number, len: number): number {
  const bw = facade[b * FACADE_BYTES + 10]! / 10 || 3;
  return len >= 0.6 * bw ? Math.max(1, Math.round(len / bw)) : 0;
}

/** Edge role of a windowed upper wall of width `w` whose top is at `top`: tower or upper storey. */
export function upperRole(top: number, w: number, yb: number, yr: number): number {
  return top - yr > Math.max(TOWER_RISE_M, 0.6 * (yr - yb)) && w <= TOWER_MAX_W ? ROLE_TOWER : ROLE_UPPER;
}

/**
 * A steep roof face (|ny| / |n| < VERTICAL_NY) given as flat xz coords and heights. Emits it as a
 * windowed wall, or as a roof when it narrows to a point. `n` is its (unnormalised) Newell normal.
 */
export function steepFace(
  o: Out,
  xz: number[],
  ys: number[],
  holes: number[],
  nx: number,
  ny: number,
  nz: number,
  yb: number,
  yr: number,
  b: number,
  facade: Uint8Array,
): void {
  const hl = Math.hypot(nx, nz) || 1;
  const ox = nx / hl;
  const oz = nz / hl;
  const n = ys.length;
  // (u, y) plane of the face: u runs along it horizontally
  const tx = oz;
  const tz = -ox;
  const uv: number[] = new Array(2 * n);
  let umin = Infinity;
  let umax = -Infinity;
  let ymin = Infinity;
  let ymax = -Infinity;
  for (let i = 0; i < n; i++) {
    const u = xz[2 * i]! * tx + xz[2 * i + 1]! * tz;
    uv[2 * i] = u;
    uv[2 * i + 1] = ys[i]!;
    umin = Math.min(umin, u);
    umax = Math.max(umax, u);
    ymin = Math.min(ymin, ys[i]!);
    ymax = Math.max(ymax, ys[i]!);
  }
  const tris = earcut(uv, holes, 2);
  if (!tris.length) return;
  const len = umax - umin;
  const l = Math.hypot(nx, ny, nz) || 1;
  const slope = Math.abs(ny) / l;
  const spire = slope > WALL_MAX_NY || (slope > SPIRE_MIN_NY && narrowsToTop(uv, ymin, ymax));
  let k: number;
  let wnx = ox;
  let wny = 0;
  let wnz = oz;
  if (spire) {
    k = KIND.roof;
    const s = ny < 0 ? -1 : 1; // roof normals point up
    wnx = (s * nx) / l;
    wny = (s * ny) / l;
    wnz = (s * nz) / l;
    o.setEdge(0, 0, 0, 0, 0);
  } else {
    k = KIND.wall;
    o.setEdge(upperRole(ymax, len, yb, yr), upperBays(facade, b, len), 0, 0, len);
  }
  // both windings, each with the normal of the side it faces; u mirrors on the back copy so its
  // windows read left to right as well
  for (let side = 1; side >= -1; side -= 2) {
    const v0 = o.vcount;
    for (let i = 0; i < n; i++) {
      const u = side > 0 ? uv[2 * i]! - umin : umax - uv[2 * i]!;
      const fu = spire ? xz[2 * i]! : u;
      const fv = spire ? xz[2 * i + 1]! : ys[i]! - yb;
      o.vert(xz[2 * i]!, ys[i]!, xz[2 * i + 1]!, side * wnx, side * wny, side * wnz, fu, fv, b, k);
    }
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t]!;
      const c = tris[t + 1]!;
      const d = tris[t + 2]!;
      // front face = counter-clockwise seen from the side the normal points to: check in 3D
      const ax = xz[2 * a]!;
      const az = xz[2 * a + 1]!;
      const e1x = xz[2 * c]! - ax;
      const e1y = ys[c]! - ys[a]!;
      const e1z = xz[2 * c + 1]! - az;
      const e2x = xz[2 * d]! - ax;
      const e2y = ys[d]! - ys[a]!;
      const e2z = xz[2 * d + 1]! - az;
      const gx = e1y * e2z - e1z * e2y;
      const gy = e1z * e2x - e1x * e2z;
      const gz = e1x * e2y - e1y * e2x;
      const dot = gx * side * wnx + gy * side * wny + gz * side * wnz;
      if (dot >= 0) o.tri(v0 + a, v0 + c, v0 + d);
      else o.tri(v0 + a, v0 + d, v0 + c);
    }
  }
  o.setEdge(0, 0, 0, 0, 0);
}

/** True when the face's top fifth is much narrower than its bottom fifth (spire, helmet, hip end). */
function narrowsToTop(uv: number[], ymin: number, ymax: number): boolean {
  const band = 0.2 * (ymax - ymin);
  let tlo = Infinity;
  let thi = -Infinity;
  let blo = Infinity;
  let bhi = -Infinity;
  for (let i = 0; i < uv.length; i += 2) {
    const u = uv[i]!;
    const y = uv[i + 1]!;
    if (y >= ymax - band) {
      tlo = Math.min(tlo, u);
      thi = Math.max(thi, u);
    }
    if (y <= ymin + band) {
      blo = Math.min(blo, u);
      bhi = Math.max(bhi, u);
    }
  }
  const bw = bhi - blo;
  return bw > 0.5 && thi - tlo < SPIRE_TOP_SHARE * bw;
}
