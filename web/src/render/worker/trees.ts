// Tree instances: one matrix (column-major 4×4) and colour per tree, standing on the tile terrain.
// The shared tree geometry is unit height; crowns are about 60 % of the height across.
import { QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { heightAt, type TerrainGrid } from './terrain-mesh';

export interface TreeInstances {
  count: number;
  matrices: Float32Array;
  colors: Float32Array;
}

export function buildTrees(tile: Tile, g: TerrainGrid): TreeInstances | null {
  const T = tile.trees;
  const n = T.height.length;
  if (!n) return null;
  const matrices = new Float32Array(n * 16);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = T.xz[2 * i]! / QSCALE - QMARGIN;
    const z = T.xz[2 * i + 1]! / QSCALE - QMARGIN;
    const h = T.height[i]! / 2;
    const conifer = (T.flags[i]! & 1) !== 0;
    // crown width / height (keep in sync with pipeline trees.CROWN_R × 2), with a seeded spread so
    // neighbouring crowns are not clones: squashed or stretched sideways, slightly taller or flatter
    const r0 = Math.sin(x * 7.13 + z * 3.71) * 13758.5453;
    const f0 = r0 - Math.floor(r0);
    const w = h * (conifer ? 0.38 : 0.5) * (0.85 + 0.3 * f0);
    const y = heightAt(g, x, z);
    // seeded per-position variation of rotation and tint
    const r = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    const f = r - Math.floor(r);
    const a = f * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const o = i * 16;
    const wz = w * (0.82 + 0.36 * ((f0 * 7.31) % 1));
    matrices[o] = c * w;
    matrices[o + 2] = -s * w;
    matrices[o + 5] = h;
    matrices[o + 8] = s * wz;
    matrices[o + 10] = c * wz;
    matrices[o + 12] = x;
    matrices[o + 13] = y;
    matrices[o + 14] = z;
    matrices[o + 15] = 1;
    // instance data for the season shader (render/tiles/tree-look.ts): tint, flags / 8, seeded value
    const q = Math.sin(x * 39.3468 + z * 11.135) * 24634.6345;
    colors[i * 3] = 0.85 + 0.3 * f;
    colors[i * 3 + 1] = (T.flags[i]! & 15) / 8;
    colors[i * 3 + 2] = q - Math.floor(q);
  }
  return { count: n, matrices, colors };
}
