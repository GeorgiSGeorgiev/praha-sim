// Mesh helpers shared by the road, rail and bridge ribbons (ribbons.ts) and their details
// (ribbon-details.ts): a growable coloured mesh, miter offsets, flat strips and vertical walls.
import { Grow } from './grow';
import type { MeshBuffers } from './terrain-mesh';

export const DECK_DEPTH = 1.2;
export const MITER_LIMIT = 2.5;

export type RGB = readonly [number, number, number];

export class Mesh {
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

/** Two colour meshes as one (b after a, so with depthWrite off b paints over a). */
export function merge(a: MeshBuffers, b: MeshBuffers): MeshBuffers {
  const n = a.position.length / 3;
  const cat = <T extends Float32Array | Uint8Array | Uint32Array>(x: T, y: T, k: new (n: number) => T): T => {
    const o = new k(x.length + y.length);
    o.set(x);
    o.set(y, x.length);
    return o;
  };
  const index = cat(a.index, b.index, Uint32Array);
  for (let i = a.index.length; i < index.length; i++) index[i] = index[i]! + n;
  return {
    position: cat(a.position, b.position, Float32Array),
    normal: cat(a.normal, b.normal, Float32Array),
    color: cat(a.color!, b.color!, Uint8Array),
    index,
  };
}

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
export function densify(xs: number[], zs: number[], ys: number[] | null, step: number) {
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

export function strip(m: Mesh, off: Float64Array, yl: number[], yr: number[], c: RGB): void {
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

export function sideWall(
  m: Mesh,
  xs: number[],
  zs: number[],
  top: number[],
  sign: number,
  c: RGB,
  depth = DECK_DEPTH,
): void {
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
    m.vert(xs[i]!, top[i]! - depth, zs[i]!, nx, 0, nz, c);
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
