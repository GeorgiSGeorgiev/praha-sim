// Water pieces -> flat triangulated surfaces at each piece's level (tile-local coordinates).
import earcut from 'earcut';
import { QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { Grow } from './grow';
import type { MeshBuffers } from './terrain-mesh';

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
