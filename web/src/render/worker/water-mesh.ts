// Water pieces -> their surface (tile-local coordinates), a lighter shallow strip along the shores, and the banks:
// a stone wall where the land stands high over the river, sloping earth everywhere else.
import earcut from 'earcut';
import { QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { Grow } from './grow';
import type { Mesh, RGB } from './ribbon-mesh';
import { RISE_M, RIVER, STREAM, shores, type Shore } from './shore';
import { heightAt, type MeshBuffers, type TerrainGrid } from './terrain-mesh';

const QUAY: RGB = [128, 124, 114]; // embankment stone
const RIM: RGB = [106, 108, 66]; // trodden grass and earth at the top of a bank
const EARTH: RGB = [104, 94, 70];
const MUD: RGB = [80, 75, 60];
const QUAY_FOOT_M = 0.6; // walls reach this far below the water surface
const QUAY_STEP_M = 4; // wall columns along a shore edge (the terrain top follows the grid)
const BANK_STEP_M = 2;
const QUAY_MIN_M = 1.4; // the river's banks lower than this are no quays
const RIM_M = 0.55; // a bank begins this far out on the land: over the ground's cut edge, no gap is left
const FOOT_M = 0.4; // and ends this far under the water
/** Width of the shallow strip (m): a stream is shallow all over. */
const SHALLOW_M = { pond: 2.8, stream: 1.6, river: 2 };

const sizeOf = (g: TerrainGrid): number => (g.n > 1 ? (g.n - 1) * g.cell : 1000);

/** The terrain is see-through over the water (ground class 31): the banks close the gap between both. */
export function quayWalls(tile: Tile, g: TerrainGrid, m: Mesh): void {
  for (const s of shores(tile, sizeOf(g))) {
    const n = s.x.length;
    for (let i = 0; i < n; i++) {
      if (s.cut[i] || s.len[i]! < 1e-3) continue;
      const j = (i + 1) % n;
      const wall =
        s.kind === RIVER &&
        Math.max(heightAt(g, s.x[i]!, s.z[i]!) - s.y[i]!, heightAt(g, s.x[j]!, s.z[j]!) - s.y[j]!) >
          QUAY_MIN_M;
      if (wall) quay(s, i, j, g, m);
      else bank(s, i, j, g, m);
    }
  }
}

function quay(s: Shore, i: number, j: number, g: TerrainGrid, m: Mesh): void {
  const ax = s.x[i]!;
  const az = s.z[i]!;
  const bx = s.x[j]!;
  const bz = s.z[j]!;
  const len = s.len[i]!;
  const k = Math.max(1, Math.ceil(len / QUAY_STEP_M));
  const sgn = s.left ? 1 : -1; // the wall faces the water
  const nx = (-sgn * (bz - az)) / len;
  const nz = (sgn * (bx - ax)) / len;
  for (let c = 0; c < k; c++) {
    const x0 = ax + ((bx - ax) * c) / k;
    const z0 = az + ((bz - az) * c) / k;
    const x1 = ax + ((bx - ax) * (c + 1)) / k;
    const z1 = az + ((bz - az) * (c + 1)) / k;
    const y = s.y[i]!;
    const v = m.v;
    m.vert(x0, y - QUAY_FOOT_M, z0, nx, 0, nz, QUAY);
    m.vert(x1, y - QUAY_FOOT_M, z1, nx, 0, nz, QUAY);
    m.vert(x1, Math.max(heightAt(g, x1, z1), y), z1, nx, 0, nz, QUAY);
    m.vert(x0, Math.max(heightAt(g, x0, z0), y), z0, nx, 0, nz, QUAY);
    quad(m, v, v + 1, v + 2, v + 3, s.left);
  }
}

function quad(m: Mesh, a: number, b: number, c: number, d: number, left: boolean): void {
  if (left) {
    m.idx.push3(a, b, c);
    m.idx.push3(a, c, d);
  } else {
    m.idx.push3(a, c, b);
    m.idx.push3(a, d, c);
  }
}

const wave = (x: number, z: number): number =>
  Math.sin(x * 1.31 + z * 0.57) * 0.5 + Math.sin(z * 1.73 - x * 0.41) * 0.5;

/** Earth from the lawn's edge down into the water, as steep as its height needs, never quite straight. */
function bank(s: Shore, i: number, j: number, g: TerrainGrid, m: Mesh): void {
  const k = Math.max(1, Math.ceil(s.len[i]! / BANK_STEP_M));
  let last = -1;
  for (let c = 0; c <= k; c++) {
    const t = c / k;
    const x = s.x[i]! + (s.x[j]! - s.x[i]!) * t;
    const z = s.z[i]! + (s.z[j]! - s.z[i]!) * t;
    const y = s.y[i]! + (s.y[j]! - s.y[i]!) * t;
    const nx = s.inX[i]! + (s.inX[j]! - s.inX[i]!) * t;
    const nz = s.inZ[i]! + (s.inZ[j]! - s.inZ[i]!) * t;
    const w = wave(x, z);
    const top = Math.max(heightAt(g, x, z), y + 0.06);
    const out = RIM_M + 0.2 * w;
    const rim = Math.max(heightAt(g, x - nx * out, z - nz * out), y + 0.06);
    const run = Math.min(2.4, Math.max(0.5, (top - y) * 1.1 + 0.45 + 0.25 * w));
    // (a normal that leans over the water: the slope's own)
    const up = run / Math.hypot(run, top - y + FOOT_M);
    const side = Math.sqrt(1 - up * up);
    const v = m.v;
    m.vert(x - nx * out, rim + 0.012, z - nz * out, 0, 1, 0, RIM);
    m.vert(x, top + 0.02, z, nx * side * 0.6, up, nz * side * 0.6, EARTH);
    m.vert(x + nx * run * 0.6, y + 0.03, z + nz * run * 0.6, nx * side, up, nz * side, MUD);
    m.vert(x + nx * run, y - FOOT_M, z + nz * run, nx * side, up, nz * side, MUD);
    if (last >= 0) for (let q = 0; q < 3; q++) quad(m, last + q + 1, v + q + 1, v + q, last + q, s.left);
    last = v;
  }
}

/** Which way a stream runs at corner i: along its shore, downhill; 128, 128 on a pond, 0, 0: the river. */
function flow(s: Shore, i: number): [number, number] {
  const n = s.x.length;
  const a = (i + n - 2) % n;
  const b = (i + 2) % n;
  const dy = s.y[b]! - s.y[a]!;
  const d = Math.hypot(s.x[b]! - s.x[a]!, s.z[b]! - s.z[a]!);
  if (s.kind === RIVER) return [0, 0];
  if (s.kind !== STREAM || d < 0.1 || Math.abs(dy) < 1e-3) return [128, 128];
  const k = (-Math.sign(dy) * 120) / d;
  return [128 + (s.x[b]! - s.x[a]!) * k, 128 + (s.z[b]! - s.z[a]!) * k];
}

/** The surfaces. Colour: how shallow (0 open water, 255 at the shore), then which way it runs (x, z). */
export function buildWater(tile: Tile): MeshBuffers | null {
  const W = tile.water;
  if (!W.polyRings.length) return null;
  const pos = new Grow(Float32Array, 4096);
  const col = new Grow(Uint8Array, 4096);
  const idx = new Grow(Uint32Array, 4096);
  const list = shores(tile, 1000);
  let ring = 0;
  let v = 0;
  for (let p = 0; p < W.polyRings.length; p++) {
    const level = W.level[p]! / 100;
    const run: number[] = [];
    const xz: number[] = [];
    const ys: number[] = [];
    const holes: number[] = [];
    for (let r = 0; r < W.polyRings[p]!; r++, ring++) {
      if (r > 0) holes.push(xz.length / 2);
      for (let i = 0; i < W.ringVerts[ring]!; i++, v++) {
        run.push(...flow(list[ring]!, i));
        xz.push(W.xz[2 * v]! / QSCALE - QMARGIN, W.xz[2 * v + 1]! / QSCALE - QMARGIN);
        ys.push(level + W.rise[v]! * RISE_M);
      }
    }
    const tris = earcut(xz, holes, 2);
    const v0 = pos.length / 3;
    for (let i = 0; i < ys.length; i++) {
      pos.push3(xz[2 * i]!, ys[i]!, xz[2 * i + 1]!);
      col.push3(0, run[2 * i]!, run[2 * i + 1]!);
    }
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
  for (const s of list) shallow(s, pos, col, idx);
  const position = pos.take();
  const normal = new Float32Array(position.length);
  for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
  return { position, normal, color: col.take(), index: idx.take() };
}

const OVER_M = 0.008; // the strip lies this far over the open water

function shallow(s: Shore, pos: Grow<Float32Array>, col: Grow<Uint8Array>, idx: Grow<Uint32Array>): void {
  const n = s.x.length;
  const w = s.kind === RIVER ? SHALLOW_M.river : s.kind === STREAM ? SHALLOW_M.stream : SHALLOW_M.pond;
  const v0 = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const [fx, fz] = flow(s, i);
    pos.push3(s.x[i]!, s.y[i]! + OVER_M, s.z[i]!);
    col.push3(255, fx, fz);
    pos.push3(s.x[i]! + s.inX[i]! * w, s.y[i]! + OVER_M, s.z[i]! + s.inZ[i]! * w);
    col.push3(0, fx, fz);
  }
  for (let i = 0; i < n; i++) {
    if (s.cut[i]) continue;
    const a = v0 + 2 * i;
    const b = v0 + 2 * ((i + 1) % n);
    // (the same way up as the open water: seen from above)
    if (s.left) {
      idx.push3(a, a + 1, b + 1);
      idx.push3(a, b + 1, b);
    } else {
      idx.push3(a, b + 1, a + 1);
      idx.push3(a, b, b + 1);
    }
  }
}
