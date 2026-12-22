// Where the carriageways are (M6b Part 2): signal poles, and anything else that stands beside a road,
// must stand outside every carriageway near it (user 2026-12-18: "traffic lights directly on the road
// and cars drive through them"). A carriageway is an edge's centreline with the lanes of both its
// directions (links.ts offset0: two-way lanes lie right of the centreline per direction, one-way
// lanes are centred). Queries go through the links' grid; meant for set-up, not per tick.
import type { NetworkData } from '../data/network';
import { GRID, LANE_W, type Links } from './links';

/** The right edge of link l's lanes, metres right of its edge's centreline. */
export function rightKerb(L: Links, l: number): number {
  return L.offset0[l]! + (L.lanes[l]! - 1) * LANE_W + LANE_W / 2;
}

/** How far edge e's carriageway reaches right (side 0) and left (side 1) of its centreline (m). */
function reach(L: Links, e: number, side: number): number {
  const f = L.valid[2 * e] ? rightKerb(L, 2 * e) : 0;
  const b = L.valid[2 * e + 1] ? rightKerb(L, 2 * e + 1) : 0;
  // one direction only: its lanes are centred
  if (!L.valid[2 * e + 1]) return f;
  if (!L.valid[2 * e]) return b;
  return side === 0 ? f : b;
}

/** True if (x, z) lies on a carriageway, or within `margin` m of one (levels ignored). */
export function inCarriageway(net: NetworkData, L: Links, x: number, z: number, margin: number): boolean {
  const c = Math.floor((x - L.minX) / GRID);
  const r = Math.floor((z - L.minZ) / GRID);
  for (let rr = Math.max(0, r - 1); rr <= Math.min(L.rows - 1, r + 1); rr++)
    for (let cc = Math.max(0, c - 1); cc <= Math.min(L.cols - 1, c + 1); cc++) {
      const cell = rr * L.cols + cc;
      for (let k = L.gridStart[cell]!; k < L.gridStart[cell + 1]!; k++) {
        const l = L.gridList[k]!;
        if (l & 1 && L.valid[l - 1]) continue; // each edge once
        const e = l >> 1;
        const right = reach(L, e, 0) + margin;
        const left = reach(L, e, 1) + margin;
        const h = Math.max(right, left);
        for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]! - 1; v++) {
          const ax = net.vx[v]!;
          const az = net.vz[v]!;
          const dx = net.vx[v + 1]! - ax;
          const dz = net.vz[v + 1]! - az;
          const len2 = dx * dx + dz * dz || 1;
          const u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2));
          const ex = x - (ax + u * dx);
          const ez = z - (az + u * dz);
          const d2 = ex * ex + ez * ez;
          if (d2 >= h * h) continue;
          // right of travel along the edge is (-dz, dx)
          const side = -dz * ex + dx * ez >= 0 ? right : left;
          if (d2 < side * side) return true;
        }
      }
    }
  return false;
}

/**
 * Moves (out[0], out[1]) along (ux, uz) in 0.5 m steps, up to `maxM`, until `free` holds there.
 * False if it never does (the caller then draws nothing there).
 */
export function stepOff(
  free: (x: number, z: number) => boolean,
  out: Float64Array,
  ux: number,
  uz: number,
  maxM: number,
): boolean {
  const x0 = out[0]!;
  const z0 = out[1]!;
  for (let d = 0; d <= maxM; d += 0.5) {
    const x = x0 + ux * d;
    const z = z0 + uz * d;
    if (free(x, z)) {
      out[0] = x;
      out[1] = z;
      return true;
    }
  }
  return false;
}

/** Moves (out[0], out[1]) to the nearest place within `maxM` where `free` holds, any way from it. */
export function stepNear(free: (x: number, z: number) => boolean, out: Float64Array, maxM: number): boolean {
  const x0 = out[0]!;
  const z0 = out[1]!;
  for (let d = 0.5; d <= maxM; d += 0.5) {
    const n = Math.max(8, Math.ceil((2 * Math.PI * d) / 0.8));
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      const x = x0 + Math.cos(a) * d;
      const z = z0 + Math.sin(a) * d;
      if (!free(x, z)) continue;
      out[0] = x;
      out[1] = z;
      return true;
    }
  }
  return false;
}
