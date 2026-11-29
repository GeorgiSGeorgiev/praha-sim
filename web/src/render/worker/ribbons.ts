// Roads and rail as ribbons. Ground lines are draped on the tile's own terrain triangles. Bridges use
// their packed heights and become a separate solid deck mesh with side walls. Ground ribbons are
// emitted from minor to major, so with depthWrite off the major roads paint over the minor ones.
import { LFLAG, LINE_KIND, QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { Grow } from './grow';
import { heightAt, type MeshBuffers, type TerrainGrid } from './terrain-mesh';

const ROAD_LIFT = 0.25;
const RAIL_LIFT = 0.32;
const DECK_DEPTH = 1.2;
const MITER_LIMIT = 2.5;

type RGB = readonly [number, number, number];
const ASPHALT_MAJOR: RGB = [72, 74, 78];
const ASPHALT: RGB = [84, 86, 90];
const PAVING: RGB = [176, 168, 154];
const PATH: RGB = [164, 146, 116];
const BALLAST: RGB = [110, 102, 92];
const TRACK: RGB = [62, 58, 56];
const DECK_SIDE: RGB = [150, 144, 132];

/** Road class (docs/schemas.md) -> draw priority (higher paints later) and colour. */
function roadStyle(cls: number): { prio: number; color: RGB } {
  if (cls <= 3) return { prio: 30 - cls, color: ASPHALT_MAJOR };
  if (cls <= 9) return { prio: 20 - cls, color: ASPHALT };
  if (cls === 10 || cls === 11 || cls === 14) return { prio: 3, color: PAVING };
  if (cls === 12) return { prio: 4, color: ASPHALT };
  return { prio: 1, color: PATH };
}

function railStyle(cls: number): { prio: number; color: RGB } {
  return cls === 2 || cls === 4 ? { prio: 40, color: TRACK } : { prio: 35, color: BALLAST };
}

export interface RibbonMeshes {
  ground: MeshBuffers | null;
  bridges: MeshBuffers | null;
}

class Mesh {
  pos = new Grow(Float32Array, 1 << 14);
  nrm = new Grow(Float32Array, 1 << 14);
  col = new Grow(Uint8Array, 1 << 14);
  idx = new Grow(Uint32Array, 1 << 14);
  get v() {
    return this.pos.length / 3;
  }
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB) {
    this.pos.push3(x, y, z);
    this.nrm.push3(nx, ny, nz);
    this.col.push3(c[0], c[1], c[2]);
  }
  take(): MeshBuffers | null {
    if (!this.idx.length) return null;
    return {
      position: this.pos.take(),
      normal: this.nrm.take(),
      color: this.col.take(),
      index: this.idx.take(),
    };
  }
}

const q2m = (q: number) => q / QSCALE - QMARGIN;

/** Left/right offsets along per-vertex miter normals; returns flat [lx, lz, rx, rz] per vertex. */
export function offsets(xs: number[], zs: number[], half: number): Float64Array {
  const n = xs.length;
  const out = new Float64Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = Math.max(i - 1, 0);
    const b = Math.min(i + 1, n - 1);
    // segment normals (left of travel direction in x-right, z-down): (dz, -dx)
    let n0x = 0;
    let n0z = 0;
    let n1x = 0;
    let n1z = 0;
    if (i > 0) {
      const dx = xs[i]! - xs[a]!;
      const dz = zs[i]! - zs[a]!;
      const l = Math.hypot(dx, dz) || 1;
      n0x = dz / l;
      n0z = -dx / l;
    }
    if (i < n - 1) {
      const dx = xs[b]! - xs[i]!;
      const dz = zs[b]! - zs[i]!;
      const l = Math.hypot(dx, dz) || 1;
      n1x = dz / l;
      n1z = -dx / l;
    }
    if (i === 0) {
      n0x = n1x;
      n0z = n1z;
    }
    if (i === n - 1) {
      n1x = n0x;
      n1z = n0z;
    }
    let mx = n0x + n1x;
    let mz = n0z + n1z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) {
      mx = n1x;
      mz = n1z;
    } else {
      mx /= ml;
      mz /= ml;
    }
    const cos = mx * n1x + mz * n1z;
    const scale = Math.min(half / Math.max(cos, 1e-3), half * MITER_LIMIT);
    out[i * 4] = xs[i]! + mx * scale;
    out[i * 4 + 1] = zs[i]! + mz * scale;
    out[i * 4 + 2] = xs[i]! - mx * scale;
    out[i * 4 + 3] = zs[i]! - mz * scale;
  }
  return out;
}

/** Split segments longer than `step` so draped ribbons follow the terrain triangles closely. */
function densify(xs: number[], zs: number[], ys: number[] | null, step: number) {
  const ox: number[] = [xs[0]!];
  const oz: number[] = [zs[0]!];
  const oy: number[] | null = ys ? [ys[0]!] : null;
  for (let i = 1; i < xs.length; i++) {
    const dx = xs[i]! - xs[i - 1]!;
    const dz = zs[i]! - zs[i - 1]!;
    const parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / step));
    for (let k = 1; k <= parts; k++) {
      const t = k / parts;
      ox.push(xs[i - 1]! + dx * t);
      oz.push(zs[i - 1]! + dz * t);
      if (oy && ys) oy.push(ys[i - 1]! + (ys[i]! - ys[i - 1]!) * t);
    }
  }
  return { xs: ox, zs: oz, ys: oy };
}

function strip(m: Mesh, off: Float64Array, yl: number[], yr: number[], c: RGB): void {
  const n = yl.length;
  const v0 = m.v;
  for (let i = 0; i < n; i++) {
    m.vert(off[i * 4]!, yl[i]!, off[i * 4 + 1]!, 0, 1, 0, c);
    m.vert(off[i * 4 + 2]!, yr[i]!, off[i * 4 + 3]!, 0, 1, 0, c);
  }
  for (let i = 0; i < n - 1; i++) {
    const l0 = v0 + 2 * i;
    const r0 = l0 + 1;
    const l1 = l0 + 2;
    const r1 = l0 + 3;
    // left is +normal (dz, -dx); seen from above (l0, l1, r0) is counter-clockwise
    m.idx.push3(l0, r0, l1);
    m.idx.push3(r0, r1, l1);
  }
}

function sideWall(m: Mesh, xs: number[], zs: number[], top: number[], sign: number, c: RGB): void {
  const v0 = m.v;
  const n = xs.length;
  for (let i = 0; i < n; i++) {
    const a = Math.max(i - 1, 0);
    const b = Math.min(i + 1, n - 1);
    const dx = xs[b]! - xs[a]!;
    const dz = zs[b]! - zs[a]!;
    const l = Math.hypot(dx, dz) || 1;
    const nx = (sign * dz) / l;
    const nz = (-sign * dx) / l;
    m.vert(xs[i]!, top[i]!, zs[i]!, nx, 0, nz, c);
    m.vert(xs[i]!, top[i]! - DECK_DEPTH, zs[i]!, nx, 0, nz, c);
  }
  for (let i = 0; i < n - 1; i++) {
    const t0 = v0 + 2 * i;
    const b0 = t0 + 1;
    const t1 = t0 + 2;
    const b1 = t0 + 3;
    // (t0, t1, b0) faces (dz, -dx), the left side of the travel direction
    if (sign > 0) {
      m.idx.push3(t0, t1, b0);
      m.idx.push3(b0, t1, b1);
    } else {
      m.idx.push3(t0, b0, t1);
      m.idx.push3(b0, b1, t1);
    }
  }
}

export function buildRibbons(tile: Tile, g: TerrainGrid): RibbonMeshes {
  const L = tile.lines;
  const starts = new Uint32Array(L.count + 1);
  const hstarts = new Uint32Array(L.count + 1);
  for (let i = 0; i < L.count; i++) {
    starts[i + 1] = starts[i]! + L.vertCount[i]!;
    hstarts[i + 1] = hstarts[i]! + (L.flags[i]! & LFLAG.heights ? L.vertCount[i]! : 0);
  }
  const order = Array.from({ length: L.count }, (_, i) => i);
  const style = (i: number) => (L.kind[i] === LINE_KIND.rail ? railStyle(L.cls[i]!) : roadStyle(L.cls[i]!));
  order.sort((a, b) => style(a).prio - style(b).prio || a - b);
  const ground = new Mesh();
  const bridges = new Mesh();
  const step = g.cell / 2;
  for (const i of order) {
    const n = L.vertCount[i]!;
    const s = starts[i]!;
    let xs: number[] = new Array(n);
    let zs: number[] = new Array(n);
    for (let k = 0; k < n; k++) {
      xs[k] = q2m(L.xz[2 * (s + k)]!);
      zs[k] = q2m(L.xz[2 * (s + k) + 1]!);
    }
    const bridge = (L.flags[i]! & LFLAG.bridge) !== 0 && (L.flags[i]! & LFLAG.heights) !== 0;
    const half = L.width[i]! / 8;
    const { color } = style(i);
    const lift = L.kind[i] === LINE_KIND.rail ? RAIL_LIFT : ROAD_LIFT;
    if (bridge) {
      const hs = hstarts[i]!;
      const ys: number[] = new Array(n);
      // packed heights are centimetres above the tile base
      for (let k = 0; k < n; k++) ys[k] = L.heights[hs + k]! / 100;
      const off = offsets(xs, zs, half);
      const top = ys.map((y) => y + lift);
      strip(bridges, off, top, top, color);
      const lx: number[] = [];
      const lz: number[] = [];
      const rx: number[] = [];
      const rz: number[] = [];
      for (let k = 0; k < n; k++) {
        lx.push(off[k * 4]!);
        lz.push(off[k * 4 + 1]!);
        rx.push(off[k * 4 + 2]!);
        rz.push(off[k * 4 + 3]!);
      }
      sideWall(bridges, lx, lz, top, 1, DECK_SIDE);
      sideWall(bridges, rx, rz, top, -1, DECK_SIDE);
      continue;
    }
    const d = densify(xs, zs, null, step);
    xs = d.xs;
    zs = d.zs;
    const off = offsets(xs, zs, half);
    const yl: number[] = new Array(xs.length);
    const yr: number[] = new Array(xs.length);
    for (let k = 0; k < xs.length; k++) {
      yl[k] = heightAt(g, off[k * 4]!, off[k * 4 + 1]!) + lift;
      yr[k] = heightAt(g, off[k * 4 + 2]!, off[k * 4 + 3]!) + lift;
    }
    strip(ground, off, yl, yr, color);
  }
  return { ground: ground.take(), bridges: bridges.take() };
}
