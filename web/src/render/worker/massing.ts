// Building massing from a decoded tile: footprint walls, LOD2 roof faces, upper walls under outer
// roof edges, and flat caps (docs/schemas.md, "Buildings"). Output is tile-local (x, z from the tile
// corner; y above the tile base) with per-vertex building index, surface kind and wall UVs. The
// wall UVs and the building index are the hooks for the M2b facade shader.
import earcut from 'earcut';
import { BFLAG, QMARGIN, QSCALE, type Tile } from '../../data/tile';
import { EDGE_BYTES, KIND, Out, ROLE_GABLE, type BuildingMesh } from './mesh-out';
import { landmarkFinish, type Clips } from './landmark-clip';
import { partyTops } from './party';
import { steepFace, upperBays, upperRole, VERTICAL_NY } from './steep';
import { passagesOf, type LocalPassage, type Opening, type Tunnel } from './passage';

export { EDGE_BYTES, KIND, ROLE_GABLE, ROLE_TOWER, ROLE_UPPER, type BuildingMesh } from './mesh-out';

const UPPER_MIN_H = 2.4; // metres: lower upper walls are parapets and steps, left blank
const NO_EDGES = new Uint8Array(0);
const CAP_DROP = 0.15; // cap under real roof faces sits this far below roofMin to avoid z-fighting

const q2m = (q: number) => q / QSCALE - QMARGIN;

/** Signed area in (x, z); positive for counter-clockwise with x right and z down. */
function signedArea(xs: number[], zs: number[]): number {
  let a = 0;
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) a += xs[j]! * zs[i]! - xs[i]! * zs[j]!;
  return a / 2;
}

/**
 * Vertical quad under edge (x0, z0) -> (x1, z1), from bottom to the tops t0/t1, facing `side` · (dz, -dx).
 * `side` = +1 when the solid is on the left of the edge direction (see signedArea), -1 otherwise,
 * 0 for both windings.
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
  if (side === 0) {
    // orientation unknown (the edge of a steep face): both windings, see worker/steep.ts
    wallQuad(o, x0, z0, x1, z1, bottom, t0, t1, 1, u0, vBase, b, kind);
    wallQuad(o, x1, z1, x0, z0, bottom, t1, t0, 1, u0, vBase, b, kind);
    return;
  }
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

/** A footprint wall with the passage openings in it: full-height pieces beside, a lintel piece above. */
function openWall(
  o: Out,
  ops: Opening[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  bottom: number,
  top: number,
  side: number,
  vBase: number,
  b: number,
): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const at = (s: number): [number, number] => [x0 + ((x1 - x0) * s) / len, z0 + ((z1 - z0) * s) / len];
  ops.sort((a, c) => a.s0 - c.s0);
  let s = 0;
  for (const op of ops) {
    const a = Math.max(s, Math.min(len, op.s0));
    const c = Math.max(a, Math.min(len, op.s1));
    if (a > s) wallQuad(o, ...at(s), ...at(a), bottom, top, top, side, s, vBase, b, KIND.wall);
    if (c > a)
      wallQuad(o, ...at(a), ...at(c), Math.min(top, vBase + op.h), top, top, side, a, vBase, b, KIND.wall);
    s = c;
  }
  if (len > s) wallQuad(o, ...at(s), x1, z1, bottom, top, top, side, s, vBase, b, KIND.wall);
}

/** A passage's tunnel: plain side walls facing the axis and a ceiling (no windows: edge role 0). */
function tunnelWalls(o: Out, t: Tunnel, yb: number, b: number): void {
  const len = Math.hypot(t.bx - t.ax, t.bz - t.az);
  if (len < 0.1) return;
  const px = (-(t.bz - t.az) / len) * (t.w / 2);
  const pz = ((t.bx - t.ax) / len) * (t.w / 2);
  const top = yb + t.h;
  o.setEdge(0, 0, 0, 0, len);
  wallQuad(o, t.ax + px, t.az + pz, t.bx + px, t.bz + pz, yb, top, top, 1, 0, yb, b, KIND.wall);
  wallQuad(o, t.ax - px, t.az - pz, t.bx - px, t.bz - pz, yb, top, top, -1, 0, yb, b, KIND.wall);
  const v = o.vcount;
  for (const [x, z] of [
    [t.ax + px, t.az + pz],
    [t.bx + px, t.bz + pz],
    [t.bx - px, t.bz - pz],
    [t.ax - px, t.az - pz],
  ] as const)
    o.vert(x, top, z, 0, -1, 0, x, z, b, KIND.wall);
  // facing down: the y component of (p1 − p0) × (p2 − p0) must be negative
  const up = (t.bz - t.az) * -2 * px - (t.bx - t.ax) * -2 * pz;
  if (up < 0) {
    o.tri(v, v + 1, v + 2);
    o.tri(v, v + 2, v + 3);
  } else {
    o.tri(v, v + 2, v + 1);
    o.tri(v, v + 3, v + 2);
  }
}

export function buildBuildings(
  tile: Tile,
  clips: Clips = new Map(),
  passages: readonly LocalPassage[] = [],
): BuildingMesh {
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
  const open: Opening[] = [];
  const tunnels: Tunnel[] = [];
  const here: Opening[] = [];
  for (let b = 0; b < B.count; b++) {
    const t0 = o.idx.length;
    const yb = B.wallBottom[b]! / 100;
    const yr = B.roofMin[b]! / 100;
    passagesOf(B, b, ring, vq, passages, open, tunnels);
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
        here.length = 0;
        for (const op of open) if (op.v === v0 + i) here.push(op);
        if (here.length) openWall(o, here, xs[i]!, zs[i]!, xs[j]!, zs[j]!, bottom, yr, side, yb, b);
        else wallQuad(o, xs[i]!, zs[i]!, xs[j]!, zs[j]!, bottom, yr, yr, side, 0, yb, b, KIND.wall);
      }
      o.setEdge(0, 0, 0, 0, 0);
    }
    flushCap();
    for (const t of tunnels) tunnelWalls(o, t, yb, b);
    o.setEdge(0, 0, 0, 0, 0);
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
        const steep = Math.abs(ny) < VERTICAL_NY * Math.hypot(nx, ny, nz);
        const side = steep ? 0 : (signedArea(xs, zs) > 0 ? 1 : -1) * (r > 0 ? -1 : 1);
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
      if (Math.abs(ny) / l < VERTICAL_NY && Math.hypot(nx, nz) > 0)
        steepFace(o, xz, ys, holes, nx, ny, nz, yb, yr, b, B.facade);
      else fillPolygon(o, xz, ys, holes, (flip * ny) / l, (flip * nx) / l, (flip * nz) / l, b, KIND.roof);
    }
    for (let e = 0; e < ed.length; e += 8) {
      if (ed[e + 7] !== 1) continue;
      const len = Math.hypot(ed[e + 3]! - ed[e]!, ed[e + 4]! - ed[e + 1]!);
      // a tall wall with a level top is a facade of a higher volume; sloped tops are gables
      const level = Math.abs(ed[e + 2]! - ed[e + 5]!) < 0.6;
      const facade = level && Math.min(ed[e + 2]!, ed[e + 5]!) - yr > UPPER_MIN_H;
      const top = Math.max(ed[e + 2]!, ed[e + 5]!);
      if (facade) o.setEdge(upperRole(top, len, yb, yr), upperBays(B.facade, b, len), 0, 0, len);
      else o.setEdge(ROLE_GABLE, 0, 0, 0, len);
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
        facade ? KIND.wall : KIND.upper,
      );
    }
    o.setEdge(0, 0, 0, 0, 0);
    landmarkFinish(o, t0, B.flags[b]!, B.id[b]!, clips, tile.tx, tile.tz, tile.base);
  }
  return o.take();
}
