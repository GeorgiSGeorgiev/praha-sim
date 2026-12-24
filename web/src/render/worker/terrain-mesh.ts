// Terrain grid -> mesh buffers (tile-local coordinates), plus an exact height sampler for draping.
// Positions are relative to the tile corner (x, z) and the tile base elevation (y).
import type { Tile } from '../../data/tile';
import { cutCellTriangles, cutHeight, side } from './terrain-steps';

export interface MeshBuffers {
  position: Float32Array;
  normal: Float32Array;
  uv?: Float32Array;
  color?: Uint8Array;
  index: Uint32Array;
}

export interface TerrainGrid {
  n: number; // vertices per side (without border)
  cell: number; // metres
  h: Float32Array; // (n+2)^2 heights, metres above base, row-major over z then x, border included
  /** Per cell of the bordered grid ((n+1)^2): the chord cutting it (terrain-steps.ts), or < 0. */
  cut?: Int32Array;
  /** Per cell: a second chord cutting it (another step line crossing the first), or < 0. */
  cut2?: Int32Array;
  chord?: Float32Array; // entry x, z, exit x, z per chord (tile-local metres)
  /** Per chord: 1 where no wall is drawn (a tunnel portal's headwall stands there). */
  bare?: Uint8Array;
}

export function terrainGrid(tile: Tile): TerrainGrid {
  const src = tile.terrain.h;
  const h = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) h[i] = (src[i] as number) / 100;
  return { n: tile.terrain.n, cell: tile.terrain.cell, h };
}

/**
 * Height (m above base) at tile-local (x, z) on the same triangles the mesh uses: each cell is split
 * along the diagonal from (i, j) to (i+1, j+1). Points beyond the bordered grid are clamped.
 */
export function heightAt(g: TerrainGrid, x: number, z: number): number {
  const w = g.n + 2;
  let fx = x / g.cell + 1; // +1: border column
  let fz = z / g.cell + 1;
  fx = Math.min(Math.max(fx, 0), w - 1.000001);
  fz = Math.min(Math.max(fz, 0), w - 1.000001);
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  if (g.cut && g.cut[j * (w - 1) + i]! >= 0) return cutHeight(g, i, j, (fx - 1) * g.cell, (fz - 1) * g.cell);
  const u = fx - i;
  const v = fz - j;
  const h00 = g.h[j * w + i] as number;
  const h11 = g.h[(j + 1) * w + i + 1] as number;
  if (u >= v) {
    const h10 = g.h[j * w + i + 1] as number;
    return h00 + u * (h10 - h00) + v * (h11 - h10);
  }
  const h01 = g.h[(j + 1) * w + i] as number;
  return h00 + v * (h01 - h00) + u * (h11 - h01);
}

/** Does the step in the cell (bordered index) part the grid points a and b (tile-local metres)? */
function parts(
  g: TerrainGrid,
  ci: number,
  cj: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  const w = g.n + 1;
  if (ci < 0 || cj < 0 || ci >= w || cj >= w) return false;
  const c = cj * w + ci;
  for (const cut of [g.cut, g.cut2]) {
    const k = cut ? cut[c]! : -1;
    if (k >= 0 && side(g, k, ax, az) * side(g, k, bx, bz) < 0) return true;
  }
  return false;
}

/**
 * Slope of the ground (m/m) at grid point (i, j) along x (di = 1) or z (dj = 1), for the light on it. A neighbour
 * beyond a retaining wall does not count: the paving on top of a wall is level, not a five-metre slope (it was
 * shaded in teeth, one dark spike per grid point).
 */
export function slope(g: TerrainGrid, i: number, j: number, di: number, dj: number): number {
  const w = g.n + 2;
  const h0 = g.h[(j + 1) * w + i + 1]!;
  let sum = 0;
  let n = 0;
  for (const s of [-1, 1]) {
    const [i1, j1] = [i + s * di, j + s * dj];
    if (g.cut) {
      // the two cells that share the edge between the points
      const [ci, cj] = [Math.min(i, i1) + 1, Math.min(j, j1) + 1];
      const [ax, az, bx, bz] = [i * g.cell, j * g.cell, i1 * g.cell, j1 * g.cell];
      if (parts(g, ci, cj, ax, az, bx, bz) || parts(g, ci - dj, cj - di, ax, az, bx, bz)) continue;
    }
    sum += (s * (g.h[(j1 + 1) * w + i1 + 1]! - h0)) / g.cell;
    n++;
  }
  return n ? sum / n : 0;
}

/** n×n grid mesh with border-aware normals and skirts (depth = one cell) to hide LOD cracks. */
export function terrainMesh(g: TerrainGrid): MeshBuffers {
  const { n, cell, h } = g;
  const w = n + 2;
  const skirt = 4 * (n - 1);
  // cells cut by a terrain step (terrain-steps.ts) are drawn from their clipped triangles instead
  const extra: number[] = [];
  const isCut = (i: number, j: number) => !!g.cut && g.cut[(j + 1) * (n + 1) + i + 1]! >= 0;
  if (g.cut) {
    for (let j = 0; j < n - 1; j++)
      for (let i = 0; i < n - 1; i++) if (isCut(i, j)) cutCellTriangles(g, i + 1, j + 1, extra);
  }
  const vcount = n * n + 2 * skirt + extra.length / 3;
  const position = new Float32Array(vcount * 3);
  const normal = new Float32Array(vcount * 3);
  const uv = new Float32Array(vcount * 2);
  const size = (n - 1) * cell;
  const at = (i: number, j: number) => h[(j + 1) * w + (i + 1)] as number; // i, j in [-1, n]
  let v = 0;
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    position[v * 3] = x;
    position[v * 3 + 1] = y;
    position[v * 3 + 2] = z;
    normal[v * 3] = nx;
    normal[v * 3 + 1] = ny;
    normal[v * 3 + 2] = nz;
    uv[v * 2] = x / size;
    uv[v * 2 + 1] = z / size;
    v++;
  };
  const nrm = (i: number, j: number): [number, number, number] => {
    const dx = slope(g, i, j, 1, 0);
    const dz = slope(g, i, j, 0, 1);
    const l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [nx, ny, nz] = nrm(i, j);
      put(i * cell, at(i, j), j * cell, nx, ny, nz);
    }
  }
  const quads = (n - 1) * (n - 1) + skirt;
  const index = new Uint32Array(quads * 6 + extra.length / 3);
  let k = 0;
  // CCW seen from above (+y): with x right and z towards the viewer, (a, c, b) is counter-clockwise
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      if (isCut(i, j)) continue;
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      index[k++] = a;
      index[k++] = d;
      index[k++] = b;
      index[k++] = a;
      index[k++] = c;
      index[k++] = d;
    }
  }
  // skirts: walk the boundary, duplicate each vertex lowered by one cell
  const ring: number[] = [];
  for (let i = 0; i < n - 1; i++) ring.push(i); // north edge (z = 0), west -> east
  for (let j = 0; j < n - 1; j++) ring.push(j * n + n - 1); // east edge
  for (let i = n - 1; i > 0; i--) ring.push((n - 1) * n + i); // south edge
  for (let j = n - 1; j > 0; j--) ring.push(j * n); // west edge
  const top0 = v;
  for (const r of ring) {
    put(position[r * 3]!, position[r * 3 + 1]!, position[r * 3 + 2]!, 0, 1, 0);
  }
  const bot0 = v;
  for (const r of ring) {
    put(position[r * 3]!, position[r * 3 + 1]! - cell, position[r * 3 + 2]!, 0, 1, 0);
  }
  for (let s = 0; s < ring.length; s++) {
    const t0 = top0 + s;
    const t1 = top0 + ((s + 1) % ring.length);
    const b0 = bot0 + s;
    const b1 = bot0 + ((s + 1) % ring.length);
    // the ring runs clockwise seen from above, so (t0, t1, b0) faces outwards
    index[k++] = t0;
    index[k++] = t1;
    index[k++] = b0;
    index[k++] = t1;
    index[k++] = b1;
    index[k++] = b0;
  }
  // the cut cells' triangles, flat-shaded (each side of a step is its own plane)
  for (let t = 0; t < extra.length; t += 9) {
    const ax = extra[t]!;
    const ay = extra[t + 1]!;
    const az = extra[t + 2]!;
    const ux = extra[t + 3]! - ax;
    const uy = extra[t + 4]! - ay;
    const uz = extra[t + 5]! - az;
    const wx = extra[t + 6]! - ax;
    const wy = extra[t + 7]! - ay;
    const wz = extra[t + 8]! - az;
    let nx = uz * wy - uy * wz;
    let ny = ux * wz - uz * wx;
    let nz = uy * wx - ux * wy;
    const l = Math.hypot(nx, ny, nz) || 1;
    const sg = ny < 0 ? -1 / l : 1 / l; // up
    nx *= sg;
    ny *= sg;
    nz *= sg;
    for (let c = 0; c < 9; c += 3) {
      index[k++] = v;
      put(extra[t + c]!, extra[t + c + 1]!, extra[t + c + 2]!, nx, ny, nz);
    }
  }
  return { position, normal, uv, index: k === index.length ? index : index.slice(0, k) };
}
