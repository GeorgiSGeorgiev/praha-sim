// Output buffers for LOD0 kit pieces. The vertex layout matches BuildingMesh, so kits draw with the
// tile's building material (same record texture). Triangles are bucketed by cell (CELLS × CELLS per
// tile) and band (0 = far radius: silhouette pieces such as cornices, dormers, chimneys, oriels and
// shop fascias; 1 = mid radius: balconies, loggias, string courses; 2 = near radius: sills, hoods,
// pilasters), so the main thread can draw only the cells near the camera with a few draw ranges.
// The band also rides in the kind byte (kind + 16 · band) so the kit material fades each band out
// towards its own radius.
import { Grow } from '../grow';
import type { BuildingMesh } from '../mesh-out';

export const CELLS = 8;
export const CELL_M = 1000 / CELLS;
export const BANDS = 3;
export const BAND = { far: 0, mid: 1, near: 2 } as const;
/** The kind byte of a kit vertex is kind + KIND_BAND · band. */
export const KIND_BAND = 16;

export interface KitMesh extends BuildingMesh {
  /** Per (cell, band) in row-major cell order: [first index, index count]; cell = cz * CELLS + cx. */
  ranges: Uint32Array;
}

/** Edge-aligned frame: point(u, y, d) = origin + t·u + n·d (n = outward wall normal), y up. */
export interface Frame {
  ox: number;
  oz: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
}

export class KitOut {
  pos = new Grow(Float32Array, 1 << 16);
  nrm = new Grow(Int8Array, 1 << 16);
  uv = new Grow(Float32Array, 1 << 15);
  bld = new Grow(Uint16Array, 1 << 14);
  kind = new Grow(Uint8Array, 1 << 14);
  edge = new Grow(Uint8Array, 1 << 16);
  elen = new Grow(Float32Array, 1 << 14);
  private readonly buckets: (Grow<Uint32Array> | null)[] = new Array(CELLS * CELLS * BANDS).fill(null);
  /** Current building, cell, band, kind and the wall-y origin used for the facade uv. */
  b = 0;
  cell = 0;
  band: number = BAND.far;
  k = 4;
  yb = 0;
  /** Edge record for kind-0 pieces (oriel faces get windows from the facade shader). */
  e: [number, number, number, number] = [0, 0, 0, 0];
  eLen = 0;
  /**
   * Openings in the current wall (passages through the building, flat [s0, s1, top]*: u range along
   * the edge and the opening's top in tile y). No piece stands in one: boxes are cut round them and
   * other polygons reaching into one are dropped, so the rest of the facade keeps its details.
   */
  readonly holes: number[] = [];
  private readonly p = new Float32Array(12);
  private readonly pu = new Float32Array(4);

  get vcount(): number {
    return this.bld.length;
  }

  private bucket(): Grow<Uint32Array> {
    const i = this.cell * BANDS + this.band;
    let g = this.buckets[i];
    if (!g) {
      g = new Grow(Uint32Array, 1 << 10);
      this.buckets[i] = g;
    }
    return g;
  }

  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) {
    this.pos.push3(x, y, z);
    this.nrm.push3(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127));
    this.uv.push2(u, v);
    this.bld.push1(this.b);
    this.kind.push1(this.k + KIND_BAND * this.band);
    this.edge.push2(this.e[0], this.e[1]);
    this.edge.push2(this.e[2], this.e[3]);
    this.elen.push1(this.eLen);
  }

  /**
   * Planar polygon (3 or 4 points, xyz in `p`) facing (nx, ny, nz); the winding is fixed from the
   * normal, so callers never think about it. `us`/`vs` give the facade uv per point (or world xz).
   */
  poly(n: number, nx: number, ny: number, nz: number, us?: number[], vs?: number[]): void {
    const p = this.p;
    if (this.holes.length && this.inHole(n)) return;
    const v0 = this.vcount;
    for (let i = 0; i < n; i++) {
      const x = p[3 * i]!;
      const y = p[3 * i + 1]!;
      const z = p[3 * i + 2]!;
      this.vert(x, y, z, nx, ny, nz, us ? us[i]! : x, vs ? vs[i]! : y - this.yb);
    }
    const ax = p[3]! - p[0]!;
    const ay = p[4]! - p[1]!;
    const az = p[5]! - p[2]!;
    const bx = p[6]! - p[0]!;
    const by = p[7]! - p[1]!;
    const bz = p[8]! - p[2]!;
    const dot = (ay * bz - az * by) * nx + (az * bx - ax * bz) * ny + (ax * by - ay * bx) * nz;
    const g = this.bucket();
    const flip = dot < 0;
    for (let i = 1; i + 1 < n; i++) {
      if (flip) g.push3(v0, v0 + i + 1, v0 + i);
      else g.push3(v0, v0 + i, v0 + i + 1);
    }
  }

  /** Whether the scratch polygon (its u range along the edge and lowest y) reaches into an opening. */
  private inHole(n: number): boolean {
    let u0 = Infinity;
    let u1 = -Infinity;
    let y0 = Infinity;
    for (let i = 0; i < n; i++) {
      u0 = Math.min(u0, this.pu[i]!);
      u1 = Math.max(u1, this.pu[i]!);
      y0 = Math.min(y0, this.p[3 * i + 1]!);
    }
    const h = this.holes;
    for (let k = 0; k < h.length; k += 3) if (u1 > h[k]! && u0 < h[k + 1]! && y0 < h[k + 2]!) return true;
    return false;
  }

  /** Set point i of the scratch polygon in an edge frame. */
  at(i: number, f: Frame, u: number, y: number, d: number): void {
    this.pu[i] = u;
    this.p[3 * i] = f.ox + f.tx * u + f.nx * d;
    this.p[3 * i + 1] = y;
    this.p[3 * i + 2] = f.oz + f.tz * u + f.nz * d;
  }

  /** Box u0..u1 × y0..y1 × d0..d1 in a frame; the back face (against the wall) is skipped. */
  box(f: Frame, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, ends = true): void {
    if (u1 - u0 < 1e-3 || y1 - y0 < 1e-3 || d1 - d0 < 1e-3) return;
    const h = this.holes;
    for (let k = 0; k < h.length; k += 3) {
      const s0 = h[k]!;
      const s1 = h[k + 1]!;
      const top = h[k + 2]!;
      if (u1 <= s0 || u0 >= s1 || y0 >= top) continue;
      // the parts beside the opening and over it
      this.box(f, u0, Math.min(u1, s0), y0, y1, d0, d1, ends);
      this.box(f, Math.max(u0, s1), u1, y0, y1, d0, d1, ends);
      this.box(f, Math.max(u0, s0), Math.min(u1, s1), top, y1, d0, d1, ends);
      return;
    }
    this.at(0, f, u0, y0, d1);
    this.at(1, f, u1, y0, d1);
    this.at(2, f, u1, y1, d1);
    this.at(3, f, u0, y1, d1);
    this.poly(4, f.nx, 0, f.nz, [u0, u1, u1, u0]);
    this.at(0, f, u0, y1, d0);
    this.at(1, f, u1, y1, d0);
    this.at(2, f, u1, y1, d1);
    this.at(3, f, u0, y1, d1);
    this.poly(4, 0, 1, 0);
    this.at(0, f, u0, y0, d0);
    this.at(1, f, u1, y0, d0);
    this.at(2, f, u1, y0, d1);
    this.at(3, f, u0, y0, d1);
    this.poly(4, 0, -1, 0);
    if (!ends) return;
    for (const [u, s] of [
      [u0, -1],
      [u1, 1],
    ] as const) {
      this.at(0, f, u, y0, d0);
      this.at(1, f, u, y0, d1);
      this.at(2, f, u, y1, d1);
      this.at(3, f, u, y1, d0);
      this.poly(4, s * f.tx, 0, s * f.tz);
    }
  }

  take(): KitMesh {
    const ranges = new Uint32Array(CELLS * CELLS * BANDS * 2);
    let total = 0;
    for (const g of this.buckets) total += g ? g.length : 0;
    const index = new Uint32Array(total);
    let at = 0;
    for (let i = 0; i < this.buckets.length; i++) {
      const g = this.buckets[i];
      ranges[2 * i] = at;
      if (!g) continue;
      const a = g.take();
      index.set(a, at);
      ranges[2 * i + 1] = a.length;
      at += a.length;
    }
    return {
      position: this.pos.take(),
      normal: this.nrm.take(),
      uv: this.uv.take(),
      building: this.bld.take(),
      kind: this.kind.take(),
      edge: this.edge.take(),
      edgeLen: this.elen.take(),
      index,
      ranges,
    };
  }
}
