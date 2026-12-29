// Tree instances: one matrix (column-major 4×4) and colour per tree, standing on the tile terrain. The models are
// 1 high and 1 wide (render/trees/tree-build.ts); height, crown width and kind come from the tile.
import { QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { TREE_KIND } from '../trees/kinds';
import { heightAt, type TerrainGrid } from './terrain-mesh';

export interface TreeInstances {
  count: number;
  matrices: Float32Array;
  colors: Float32Array;
}

const frac = (v: number): number => v - Math.floor(v);
/** How far a tree leans at its top, as a share of its height: most stand nearly straight (estimate). */
const LEAN = 0.07;
/** Kinds that grow straight up whatever happens: poplar, spruce, redwood, thuja (kinds.ts). */
const STRAIGHT = new Set([9, 12, 14, 22]);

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
    const w = T.crown[i]! / 4;
    const flags = T.flags[i]!;
    // seeded by position: turn, tint, a crown a little longer one way than the other, a slight lean
    const f0 = frac(Math.sin(x * 7.13 + z * 3.71) * 13758.5453);
    const f = frac(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
    const q = frac(Math.sin(x * 39.3468 + z * 11.135) * 24634.6345);
    const c = Math.cos(f * Math.PI * 2);
    const s = Math.sin(f * Math.PI * 2);
    const wx = w * (0.92 + 0.16 * f0);
    const wz = w * (1.08 - 0.16 * f0);
    const lean = STRAIGHT.has(flags & TREE_KIND) ? 0.1 * LEAN : LEAN * (q * q);
    const to = frac(f0 * 7.31) * Math.PI * 2;
    const o = i * 16;
    matrices[o] = c * wx;
    matrices[o + 2] = -s * wx;
    matrices[o + 4] = Math.cos(to) * lean * h;
    matrices[o + 5] = h;
    matrices[o + 6] = Math.sin(to) * lean * h;
    matrices[o + 8] = s * wz;
    matrices[o + 10] = c * wz;
    matrices[o + 12] = x;
    matrices[o + 13] = heightAt(g, x, z);
    matrices[o + 14] = z;
    matrices[o + 15] = 1;
    // for the shaders (render/trees/tree-look.ts): tint, flag byte, seeded value
    colors[i * 3] = 0.88 + 0.24 * f;
    colors[i * 3 + 1] = flags;
    colors[i * 3 + 2] = q;
  }
  return { count: n, matrices, colors };
}
