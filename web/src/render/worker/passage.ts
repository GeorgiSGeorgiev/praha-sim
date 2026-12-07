// Passages through buildings (editor, user request 2026-12-03: "holes and tunnels inside buildings";
// Prague's průchody and průjezdy). A passage is a straight tunnel at ground level along a direction
// through the point it was placed at: the two footprint walls it crosses get an opening, and the
// tunnel gets side walls and a ceiling. Pure geometry for massing.ts and the kits.
import { QMARGIN, QSCALE, TILE, type TileBuildings } from '../../data/tile';

/** A passage in tile-local metres: point inside the building, unit direction, width and height (m). */
export interface LocalPassage {
  x: number;
  z: number;
  dx: number;
  dz: number;
  w: number;
  h: number;
}

/** An opening in footprint edge `v` (global footprint vertex index; the edge to the next vertex). */
export interface Opening {
  v: number;
  s0: number;
  s1: number;
  /** Opening height above the wall bottom (m). */
  h: number;
}

/** The tunnel between the two openings: entry and exit on the axis, width, height. */
export interface Tunnel {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  w: number;
  h: number;
}

const q2m = (q: number) => q / QSCALE - QMARGIN;

/** Margin around a tile for passages of buildings that reach into it (m). */
const TILE_REACH = 200;

/**
 * Append the data passages ([x, z, a, w, h]* in scene metres, pipeline pack/passages.py) near the
 * tile with origin (ox, oz) to `out`, in tile-local metres. Called once per tile mesh.
 */
export function tilePassages(flat: Float32Array, ox: number, oz: number, out: LocalPassage[]): void {
  for (let i = 0; i + 4 < flat.length; i += 5) {
    const x = flat[i]! - ox;
    const z = flat[i + 1]! - oz;
    if (x < -TILE_REACH || x > TILE + TILE_REACH || z < -TILE_REACH || z > TILE + TILE_REACH) continue;
    const a = flat[i + 2]!;
    out.push({ x, z, dx: Math.cos(a), dz: Math.sin(a), w: flat[i + 3]!, h: flat[i + 4]! });
  }
}

/**
 * Openings and tunnels of building b (its footprint starts at ring `ring0`, vertex `vq0`) for the
 * passages whose point lies inside its footprint.
 */
export function passagesOf(
  B: TileBuildings,
  b: number,
  ring0: number,
  vq0: number,
  passages: readonly LocalPassage[],
  open: Opening[],
  tunnels: Tunnel[],
): void {
  open.length = 0;
  tunnels.length = 0;
  if (!passages.length) return;
  // the building's edges: [v, x0, z0, x1, z1]
  const edges: number[] = [];
  let v = vq0;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let r = 0; r < B.rings[b]!; r++) {
    const n = B.ringVerts[ring0 + r]!;
    for (let i = 0; i < n; i++) {
      const a = v + i;
      const c = v + ((i + 1) % n);
      const ax = q2m(B.xz[2 * a]!);
      const az = q2m(B.xz[2 * a + 1]!);
      edges.push(a, ax, az, q2m(B.xz[2 * c]!), q2m(B.xz[2 * c + 1]!));
      x0 = Math.min(x0, ax);
      z0 = Math.min(z0, az);
      x1 = Math.max(x1, ax);
      z1 = Math.max(z1, az);
    }
    v += n;
  }
  for (const p of passages) {
    if (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue;
    // inside (even-odd over all rings), and the nearest crossings ahead and behind
    let inside = false;
    let tf = Infinity;
    let tb = -Infinity;
    let ef = -1;
    let eb = -1;
    let uf = 0;
    let ub = 0;
    for (let k = 0; k < edges.length; k += 5) {
      const ax = edges[k + 1]!;
      const az = edges[k + 2]!;
      const bx = edges[k + 3]!;
      const bz = edges[k + 4]!;
      if (az > p.z !== bz > p.z && p.x < ax + ((p.z - az) * (bx - ax)) / (bz - az)) inside = !inside;
      // p + t·d = a + u·(b − a)
      const ex = bx - ax;
      const ez = bz - az;
      const den = p.dx * ez - p.dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - p.x) * ez - (az - p.z) * ex) / den;
      const u = ((ax - p.x) * p.dz - (az - p.z) * p.dx) / den;
      if (u < 0 || u > 1) continue;
      if (t > 0 && t < tf) {
        tf = t;
        ef = k;
        uf = u;
      } else if (t <= 0 && t > tb) {
        tb = t;
        eb = k;
        ub = u;
      }
    }
    if (!inside || ef < 0 || eb < 0) continue;
    for (const [k, u] of [
      [ef, uf],
      [eb, ub],
    ] as const) {
      const ex = edges[k + 3]! - edges[k + 1]!;
      const ez = edges[k + 4]! - edges[k + 2]!;
      const len = Math.hypot(ex, ez);
      // the opening along a wall the passage crosses at an angle is wider than the passage
      const sin = Math.abs(ex * p.dz - ez * p.dx) / len;
      const half = p.w / 2 / Math.max(sin, 0.35);
      open.push({ v: edges[k]!, s0: u * len - half, s1: u * len + half, h: p.h });
    }
    tunnels.push({
      ax: p.x + tb * p.dx,
      az: p.z + tb * p.dz,
      bx: p.x + tf * p.dx,
      bz: p.z + tf * p.dz,
      w: p.w,
      h: p.h,
    });
  }
}
