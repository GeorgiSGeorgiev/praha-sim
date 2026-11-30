// Output buffers of the building massing (worker/massing.ts) and the surface kinds and edge roles
// stamped on every vertex for the facade shader.
import { Grow } from './grow';

export const KIND = { wall: 0, roof: 1, upper: 2, cap: 3 } as const;
/** Edge role for walls under roof faces (gables, steps): not a footprint edge (section 3 has 1–4). */
export const ROLE_GABLE = 5;
/**
 * Edge role for windowed walls that are not footprint edges: tall level-topped walls under roof
 * edges (stepped buildings) and near-vertical LOD2 roof faces (facades modelled as roof faces).
 */
export const ROLE_UPPER = 6;
/** Edge role for walls of a slender volume rising far above the eave: a few small openings only. */
export const ROLE_TOWER = 7;
export const EDGE_BYTES = 4;

export interface BuildingMesh {
  position: Float32Array;
  normal: Int8Array;
  uv: Float32Array; // walls: (metres along the edge, metres above wall bottom); roofs: (x, z)
  building: Uint16Array; // tile-local building index
  kind: Uint8Array;
  /** Per vertex, EDGE_BYTES: tile section 3 record of the wall's footprint edge (zeros elsewhere). */
  edge: Uint8Array;
  /** Per vertex: length of the wall's edge in metres (0 for roofs and caps). */
  edgeLen: Float32Array;
  index: Uint32Array;
}

export class Out {
  pos = new Grow(Float32Array, 1 << 16);
  nrm = new Grow(Int8Array, 1 << 16);
  uv = new Grow(Float32Array, 1 << 15);
  bld = new Grow(Uint16Array, 1 << 14);
  kind = new Grow(Uint8Array, 1 << 14);
  edge = new Grow(Uint8Array, 1 << 16);
  elen = new Grow(Float32Array, 1 << 14);
  idx = new Grow(Uint32Array, 1 << 16);
  /** Edge record and length stamped on every vertex emitted until changed. */
  e0 = 0;
  e1 = 0;
  e2 = 0;
  e3 = 0;
  len = 0;
  setEdge(e0: number, e1: number, e2: number, e3: number, len: number) {
    this.e0 = e0;
    this.e1 = e1;
    this.e2 = e2;
    this.e3 = e3;
    this.len = len;
  }
  get vcount(): number {
    return this.bld.length;
  }
  vert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    b: number,
    k: number,
  ) {
    this.pos.push3(x, y, z);
    this.nrm.push3(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127));
    this.uv.push2(u, v);
    this.bld.push1(b);
    this.kind.push1(k);
    this.edge.push2(this.e0, this.e1);
    this.edge.push2(this.e2, this.e3);
    this.elen.push1(this.len);
  }
  tri(a: number, b: number, c: number) {
    this.idx.push3(a, b, c);
  }
  take(): BuildingMesh {
    return {
      position: this.pos.take(),
      normal: this.nrm.take(),
      uv: this.uv.take(),
      building: this.bld.take(),
      kind: this.kind.take(),
      edge: this.edge.take(),
      edgeLen: this.elen.take(),
      index: this.idx.take(),
    };
  }
}
