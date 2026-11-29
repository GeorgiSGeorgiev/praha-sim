// Building massing from a decoded tile: footprint walls, LOD2 roof faces, upper walls under outer
// roof edges, and flat caps (docs/schemas.md, "Buildings"). Output is tile-local (x, z from the tile
// corner; y above the tile base) with per-vertex building index, surface kind and wall UVs. The
// wall UVs and the building index are the hooks for the M2b facade shader.
import earcut from 'earcut';
import { BFLAG, QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { Grow } from './grow';

export const KIND = { wall: 0, roof: 1, upper: 2, cap: 3 } as const;
/** Edge role for walls under roof faces (gables, steps): not a footprint edge (section 3 has 1–4). */
export const ROLE_GABLE = 5;
export const EDGE_BYTES = 4;
const NO_EDGES = new Uint8Array(0);
const CAP_DROP = 0.15; // cap under real roof faces sits this far below roofMin to avoid z-fighting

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

class Out {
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

const q2m = (q: number) => q / QSCALE - QMARGIN;

/** Signed area in (x, z); positive for counter-clockwise with x right and z down. */
function signedArea(xs: number[], zs: number[]): number {
  let a = 0;
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) a += xs[j]! * zs[i]! - xs[i]! * zs[j]!;
  return a / 2;
}

/**
 * Vertical quad under edge (x0, z0) -> (x1, z1), from bottom to the tops t0/t1, facing `side` · (dz, -dx).
 * `side` = +1 when the solid is on the left of the edge direction (see signedArea), -1 otherwise.
 */
function wallQuad(
  o: Out,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  bottom: number,
  t0: number,
  t1: number,
  side: number,
  u0: number,
  vBase: number,
  b: number,
  kind: number,
): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4 || Math.max(t0, t1) - bottom < 0.02) return;
  const nx = (side * dz) / len;
  const nz = (-side * dx) / len;
  const v = o.vcount;
  o.vert(x0, bottom, z0, nx, 0, nz, u0, bottom - vBase, b, kind);
  o.vert(x1, bottom, z1, nx, 0, nz, u0 + len, bottom - vBase, b, kind);
  o.vert(x1, Math.max(t1, bottom), z1, nx, 0, nz, u0 + len, Math.max(t1, bottom) - vBase, b, kind);
  o.vert(x0, Math.max(t0, bottom), z0, nx, 0, nz, u0, Math.max(t0, bottom) - vBase, b, kind);
  // (p0, p1, p2) has geometric normal along (-dz, dx); flip when the wall faces (dz, -dx)
  if (side > 0) {
    o.tri(v, v + 2, v + 1);
    o.tri(v, v + 3, v + 2);
  } else {
    o.tri(v, v + 1, v + 2);
    o.tri(v, v + 2, v + 3);
  }
}

/** Triangulate a flat (or planar 3D) polygon given as flat xz coords; emits upward-facing triangles. */
function fillPolygon(
  o: Out,
  xz: number[],
  ys: number[],
  holes: number[],
  ny: number,
  nx: number,
  nz: number,
  b: number,
  kind: number,
) {
  const tris = earcut(xz, holes, 2);
  if (!tris.length) return;
  const v0 = o.vcount;
  for (let i = 0; i < ys.length; i++)
    o.vert(xz[2 * i]!, ys[i]!, xz[2 * i + 1]!, nx, ny, nz, xz[2 * i]!, xz[2 * i + 1]!, b, kind);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t]!;
    const c = tris[t + 1]!;
    const d = tris[t + 2]!;
    // y component of (c - a) × (d - a) in (x, y, z): (dz_c * dx_d - dx_c * dz_d)
    const cx = xz[2 * c]! - xz[2 * a]!;
    const cz = xz[2 * c + 1]! - xz[2 * a + 1]!;
    const dx = xz[2 * d]! - xz[2 * a]!;
    const dz = xz[2 * d + 1]! - xz[2 * a + 1]!;
    const up = cz * dx - cx * dz;
    if (up >= 0) o.tri(v0 + a, v0 + c, v0 + d);
    else o.tri(v0 + a, v0 + d, v0 + c);
  }
}

/**
 * Party walls: for every footprint edge (indexed by its first vertex), the highest roofMin (m above
 * base) of the *other* buildings in the tile that share that exact edge, or -Infinity. A wall is only
 * built above its neighbours, so walls between adjoining buildings cost nothing. M2b's facade edge
 * roles (party / exposed party) start from the same matching.
 */
export function partyTops(tile: Tile): Float32Array {
  const B = tile.buildings;
  const nv = B.xz.length / 2;
  const owner = new Map<string, number[]>(); // edge key -> [building, roofMin, building, roofMin, ...]
  const keys: string[] = new Array(nv);
  const bOf = new Uint32Array(nv);
  let ring = 0;
  let v = 0;
  for (let b = 0; b < B.count; b++) {
    const top = B.roofMin[b]! / 100;
    for (let r = 0; r < B.rings[b]!; r++, ring++) {
      const n = B.ringVerts[ring]!;
      for (let i = 0; i < n; i++) {
        const a = v + i;
        const c = v + ((i + 1) % n);
        const ka = B.xz[2 * a]! * 65536 + B.xz[2 * a + 1]!;
        const kc = B.xz[2 * c]! * 65536 + B.xz[2 * c + 1]!;
        const key = ka < kc ? `${ka},${kc}` : `${kc},${ka}`;
        keys[a] = key;
        bOf[a] = b;
        const list = owner.get(key);
        if (list) list.push(b, top);
        else owner.set(key, [b, top]);
      }
      v += n;
    }
  }
  const out = new Float32Array(nv).fill(-Infinity);
  for (let a = 0; a < nv; a++) {
    const list = owner.get(keys[a]!)!;
    if (list.length < 4) continue;
    let best = -Infinity;
    for (let k = 0; k < list.length; k += 2)
      if (list[k] !== bOf[a] && list[k + 1]! > best) best = list[k + 1]!;
    out[a] = best;
  }
  return out;
}

export function buildBuildings(tile: Tile): BuildingMesh {
  const B = tile.buildings;
  const o = new Out();
  const party = partyTops(tile);
  const E = tile.buildings.edges ?? NO_EDGES;
  let ring = 0;
  let vq = 0; // footprint vertex cursor (pairs)
  let face = 0;
  let fring = 0;
  let fv = 0; // face vertex cursor (triples)
  const edges = new Map<string, number>();
  const ed: number[] = []; // per edge: x0, z0, y0, x1, z1, y1, side, count
  for (let b = 0; b < B.count; b++) {
    const yb = B.wallBottom[b]! / 100;
    const yr = B.roofMin[b]! / 100;
    const hasFaces = (B.flags[b]! & BFLAG.roofFaces) !== 0;
    const cap = (B.flags[b]! & BFLAG.cap) !== 0;
    // footprint: walls and optional cap ------------------------------------------------------
    let polyXz: number[] = [];
    let polyHoles: number[] = [];
    const flushCap = () => {
      if (cap && polyXz.length >= 6) {
        const y = yr - (hasFaces ? CAP_DROP : 0);
        fillPolygon(o, polyXz, new Array(polyXz.length / 2).fill(y), polyHoles, 1, 0, 0, b, KIND.cap);
      }
      polyXz = [];
      polyHoles = [];
    };
    const nRings = B.rings[b]!;
    for (let r = 0; r < nRings; r++, ring++) {
      const n = B.ringVerts[ring]!;
      const hole = B.hole[ring]! === 1;
      if (!hole) flushCap();
      const xs: number[] = new Array(n);
      const zs: number[] = new Array(n);
      for (let i = 0; i < n; i++, vq++) {
        xs[i] = q2m(B.xz[2 * vq]!);
        zs[i] = q2m(B.xz[2 * vq + 1]!);
      }
      if (hole) polyHoles.push(polyXz.length / 2);
      for (let i = 0; i < n; i++) polyXz.push(xs[i]!, zs[i]!);
      const side = (signedArea(xs, zs) > 0 ? 1 : -1) * (hole ? -1 : 1);
      const v0 = vq - n;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const bottom = Math.max(yb, party[v0 + i]!);
        const len = Math.hypot(xs[j]! - xs[i]!, zs[j]! - zs[i]!);
        const e = (v0 + i) * EDGE_BYTES;
        if (E.length) o.setEdge(E[e]!, E[e + 1]!, E[e + 2]!, E[e + 3]!, len);
        else o.setEdge(0, 0, 0, 0, len);
        wallQuad(o, xs[i]!, zs[i]!, xs[j]!, zs[j]!, bottom, yr, yr, side, 0, yb, b, KIND.wall);
      }
      o.setEdge(0, 0, 0, 0, 0);
    }
    flushCap();
    // roof faces and upper walls ------------------------------------------------------------
    edges.clear();
    ed.length = 0;
    const nFaces = B.faces[b]!;
    for (let f = 0; f < nFaces; f++, face++) {
      const nr = B.faceRings[face]!;
      const xz: number[] = [];
      const ys: number[] = [];
      const holes: number[] = [];
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (let r = 0; r < nr; r++, fring++) {
        const n = B.faceRingVerts[fring]!;
        if (r > 0) holes.push(xz.length / 2);
        const start = fv;
        const xs: number[] = new Array(n);
        const zs: number[] = new Array(n);
        for (let i = 0; i < n; i++, fv++) {
          const x = q2m(B.faceXzy[3 * fv]!);
          const z = q2m(B.faceXzy[3 * fv + 1]!);
          xs[i] = x;
          zs[i] = z;
          xz.push(x, z);
          ys.push(B.faceXzy[3 * fv + 2]! / 100);
        }
        const base = ys.length - n;
        if (r === 0) {
          // Newell normal of the exterior ring
          for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            const yi = ys[base + i]!;
            const yj = ys[base + j]!;
            nx += (yi - yj) * (zs[i]! + zs[j]!);
            ny += (zs[i]! - zs[j]!) * (xs[i]! + xs[j]!);
            nz += (xs[i]! - xs[j]!) * (yi + yj);
          }
        }
        const side = (signedArea(xs, zs) > 0 ? 1 : -1) * (r > 0 ? -1 : 1);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const a = start + i;
          const c = start + j;
          const ka = `${B.faceXzy[3 * a]},${B.faceXzy[3 * a + 1]},${B.faceXzy[3 * a + 2]}`;
          const kc = `${B.faceXzy[3 * c]},${B.faceXzy[3 * c + 1]},${B.faceXzy[3 * c + 2]}`;
          if (ka === kc) continue;
          const key = ka < kc ? `${ka}|${kc}` : `${kc}|${ka}`;
          const hit = edges.get(key);
          if (hit !== undefined) ed[hit * 8 + 7]!++;
          else {
            edges.set(key, ed.length / 8);
            ed.push(xs[i]!, zs[i]!, ys[base + i]!, xs[j]!, zs[j]!, ys[base + j]!, side, 1);
          }
        }
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      const flip = ny < 0 ? -1 : 1;
      fillPolygon(o, xz, ys, holes, (flip * ny) / l, (flip * nx) / l, (flip * nz) / l, b, KIND.roof);
    }
    for (let e = 0; e < ed.length; e += 8) {
      if (ed[e + 7] !== 1) continue;
      o.setEdge(ROLE_GABLE, 0, 0, 0, Math.hypot(ed[e + 3]! - ed[e]!, ed[e + 4]! - ed[e + 1]!));
      wallQuad(
        o,
        ed[e]!,
        ed[e + 1]!,
        ed[e + 3]!,
        ed[e + 4]!,
        yr,
        ed[e + 2]!,
        ed[e + 5]!,
        ed[e + 6]!,
        0,
        yb,
        b,
        KIND.upper,
      );
    }
    o.setEdge(0, 0, 0, 0, 0);
  }
  return o.take();
}
