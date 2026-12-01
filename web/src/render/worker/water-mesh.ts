// Water pieces -> flat triangulated surfaces at each piece's level (tile-local coordinates).
import earcut from 'earcut';
import { QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { Grow } from './grow';
import type { Mesh } from './ribbons';
import { heightAt, type MeshBuffers, type TerrainGrid } from './terrain-mesh';

const QUAY: [number, number, number] = [128, 124, 114]; // embankment stone
const QUAY_FOOT_M = 0.6; // walls reach this far below the water surface
const QUAY_STEP_M = 4; // wall columns along a shore edge (the terrain top follows the grid)
const QUAY_MIN_M = 0.15; // no wall where the bank is (nearly) at the water level
const EDGE_EPS = 0.05; // piece edges on the tile border are cuts, not shores

/**
 * Quay walls: vertical faces along every water-piece shore, from just below the water surface up to
 * the terrain at the bank. The terrain is see-through over the water (ground class 31), so these walls
 * close the gap between the water and the land and draw the stone embankments of the Vltava.
 */
export function quayWalls(tile: Tile, g: TerrainGrid, m: Mesh): void {
  const W = tile.water;
  let ring = 0;
  let v = 0;
  const size = g.n > 1 ? (g.n - 1) * g.cell : 1000;
  const onBorder = (x: number, z: number) =>
    Math.abs(x) < EDGE_EPS ||
    Math.abs(z) < EDGE_EPS ||
    Math.abs(x - size) < EDGE_EPS ||
    Math.abs(z - size) < EDGE_EPS;
  for (let p = 0; p < W.polyRings.length; p++) {
    const y0 = W.level[p]! / 100 - QUAY_FOOT_M;
    const level = W.level[p]! / 100;
    for (let r = 0; r < W.polyRings[p]!; r++, ring++) {
      const n = W.ringVerts[ring]!;
      const first = v;
      // which side is water: left of travel for a counter-clockwise outer ring (x, z as a plane);
      // holes (islands) have the water outside, so the side flips
      let area = 0;
      for (let i = 0; i < n; i++) {
        const a = first + i;
        const b = first + ((i + 1) % n);
        area += W.xz[2 * a]! * W.xz[2 * b + 1]! - W.xz[2 * b]! * W.xz[2 * a + 1]!;
      }
      const left = area > 0 === (r === 0); // water to the left of travel
      for (let i = 0; i < n; i++) {
        const a = first + i;
        const b = first + ((i + 1) % n);
        const ax = W.xz[2 * a]! / QSCALE - QMARGIN;
        const az = W.xz[2 * a + 1]! / QSCALE - QMARGIN;
        const bx = W.xz[2 * b]! / QSCALE - QMARGIN;
        const bz = W.xz[2 * b + 1]! / QSCALE - QMARGIN;
        if (onBorder(ax, az) && onBorder(bx, bz)) continue;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) continue;
        const k = Math.max(1, Math.ceil(len / QUAY_STEP_M));
        // the wall faces the water (front faces wind counter-clockwise towards the viewer)
        const sgn = left ? 1 : -1;
        const nx = (-sgn * (bz - az)) / len;
        const nz = (sgn * (bx - ax)) / len;
        for (let s = 0; s < k; s++) {
          const x0 = ax + ((bx - ax) * s) / k;
          const z0 = az + ((bz - az) * s) / k;
          const x1 = ax + ((bx - ax) * (s + 1)) / k;
          const z1 = az + ((bz - az) * (s + 1)) / k;
          const t0 = heightAt(g, x0, z0);
          const t1 = heightAt(g, x1, z1);
          if (t0 - level < QUAY_MIN_M && t1 - level < QUAY_MIN_M) continue;
          const i0 = m.v;
          m.vert(x0, y0, z0, nx, 0, nz, QUAY);
          m.vert(x1, y0, z1, nx, 0, nz, QUAY);
          m.vert(x1, Math.max(t1, level), z1, nx, 0, nz, QUAY);
          m.vert(x0, Math.max(t0, level), z0, nx, 0, nz, QUAY);
          if (left) {
            m.idx.push3(i0, i0 + 1, i0 + 2);
            m.idx.push3(i0, i0 + 2, i0 + 3);
          } else {
            m.idx.push3(i0, i0 + 2, i0 + 1);
            m.idx.push3(i0, i0 + 3, i0 + 2);
          }
        }
      }
      v += n;
    }
  }
}

export function buildWater(tile: Tile): MeshBuffers | null {
  const W = tile.water;
  if (!W.polyRings.length) return null;
  const pos = new Grow(Float32Array, 4096);
  const idx = new Grow(Uint32Array, 4096);
  let ring = 0;
  let v = 0;
  for (let p = 0; p < W.polyRings.length; p++) {
    const y = W.level[p]! / 100;
    const xz: number[] = [];
    const holes: number[] = [];
    for (let r = 0; r < W.polyRings[p]!; r++, ring++) {
      if (r > 0) holes.push(xz.length / 2);
      for (let i = 0; i < W.ringVerts[ring]!; i++, v++) {
        xz.push(W.xz[2 * v]! / QSCALE - QMARGIN, W.xz[2 * v + 1]! / QSCALE - QMARGIN);
      }
    }
    const tris = earcut(xz, holes, 2);
    const v0 = pos.length / 3;
    for (let i = 0; i < xz.length / 2; i++) pos.push3(xz[2 * i]!, y, xz[2 * i + 1]!);
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t]!;
      const b = tris[t + 1]!;
      const c = tris[t + 2]!;
      const up =
        (xz[2 * b + 1]! - xz[2 * a + 1]!) * (xz[2 * c]! - xz[2 * a]!) -
        (xz[2 * b]! - xz[2 * a]!) * (xz[2 * c + 1]! - xz[2 * a + 1]!);
      if (up >= 0) idx.push3(v0 + a, v0 + b, v0 + c);
      else idx.push3(v0 + a, v0 + c, v0 + b);
    }
  }
  if (!idx.length) return null;
  const position = pos.take();
  const normal = new Float32Array(position.length);
  for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
  return { position, normal, index: idx.take() };
}
