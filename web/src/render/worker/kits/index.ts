// LOD0 kits for one tile (M2b part 3): walks every building with a facade record, its windowed
// footprint edges (section 3) and its LOD2 roof faces, and emits the era's kit pieces. Pieces are
// self-authored low-poly geometry; nothing is modelled on a specific real facade.
import { BFLAG, QMARGIN, QSCALE, type Tile } from '../../../data/tile';
import { EDGE_BYTES } from '../mesh-out';
import { CORNER, ROLE, emptyRecord, readRecord } from './facade-rec';
import { CELLS, CELL_M, KitOut, type KitMesh } from './kit-out';
import { oriel, turret } from './corners';
import { chimneys, faceKits, resetRidge, type Ridge } from './roofs';
import { levels, wallKits, type Levels, type WallEdge } from './walls';
import { passagesOf, type LocalPassage, type Opening, type Tunnel } from '../passage';

const q2m = (q: number) => q / QSCALE - QMARGIN;

function signedArea(xs: number[], zs: number[]): number {
  let a = 0;
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) a += xs[j]! * zs[i]! - xs[i]! * zs[j]!;
  return a / 2;
}

const windowed = (role: number, bays: number) => bays > 0 && role >= ROLE.street && role <= ROLE.open;

export function buildKits(tile: Tile, passages: readonly LocalPassage[] = []): KitMesh | null {
  const B = tile.buildings;
  const E = B.edges;
  if (!B.count || !E.length) return null;
  const o = new KitOut();
  const r = emptyRecord();
  const lv: Levels = { y0: 0, gfTop: 0, top: 0, eave: 0 };
  const ridge: Ridge = { y: -Infinity, x0: 0, z0: 0, x1: 0, z1: 0, len: 0 };
  const edge: WallEdge = {
    f: { ox: 0, oz: 0, tx: 0, tz: 0, nx: 0, nz: 0 },
    len: 0,
    role: 0,
    bays: 0,
    ground: 0,
    entrance: -1,
    index: 0,
    extendStart: false,
    extendEnd: false,
  };
  const open: Opening[] = [];
  const tunnels: Tunnel[] = [];
  let ring = 0;
  let vq = 0;
  let face = 0;
  let fring = 0;
  let fv = 0;
  const xs: number[] = [];
  const zs: number[] = [];
  const ys: number[] = [];
  for (let b = 0; b < B.count; b++) {
    readRecord(B.facade, b, r);
    const nRings = B.rings[b]!;
    const nFaces = B.faces[b]!;
    const landmark = (B.flags[b]! & (BFLAG.landmarkHide | BFLAG.landmarkClip)) !== 0; // own model, no era kits
    if (
      landmark ||
      r.era === 0 ||
      (r.kit === 0 && r.dormers === 0 && r.extra === 0 && r.corner < CORNER.oriel)
    ) {
      // skip the building but keep the cursors in step
      for (let k = 0; k < nRings; k++, ring++) vq += B.ringVerts[ring]!;
      for (let f = 0; f < nFaces; f++, face++)
        for (let k = 0; k < B.faceRings[face]!; k++, fring++) fv += B.faceRingVerts[fring]!;
      continue;
    }
    const yb = B.wallBottom[b]! / 100;
    const yr = B.roofMin[b]! / 100;
    levels(r, yb, yr, lv);
    passagesOf(B, b, ring, vq, passages, open, tunnels);
    o.b = b;
    o.yb = yb;
    let cornerDone = false;
    let edgeNo = 0;
    for (let k = 0; k < nRings; k++, ring++) {
      const n = B.ringVerts[ring]!;
      const hole = B.hole[ring]! === 1;
      xs.length = 0;
      zs.length = 0;
      for (let i = 0; i < n; i++) {
        xs.push(q2m(B.xz[2 * (vq + i)]!));
        zs.push(q2m(B.xz[2 * (vq + i) + 1]!));
      }
      if (k === 0) {
        let cx = 0;
        let cz = 0;
        for (let i = 0; i < n; i++) {
          cx += xs[i]!;
          cz += zs[i]!;
        }
        const ci = Math.min(CELLS - 1, Math.max(0, Math.floor(cx / n / CELL_M)));
        const cj = Math.min(CELLS - 1, Math.max(0, Math.floor(cz / n / CELL_M)));
        o.cell = cj * CELLS + ci;
      }
      const side = (signedArea(xs, zs) > 0 ? 1 : -1) * (hole ? -1 : 1);
      for (let i = 0; i < n; i++, edgeNo++) {
        const e = (vq + i) * EDGE_BYTES;
        const role = E[e]! & 7;
        const bays = E[e + 1]!;
        if (!windowed(role, bays)) continue;
        const j = (i + 1) % n;
        const dx = xs[j]! - xs[i]!;
        const dz = zs[j]! - zs[i]!;
        const len = Math.hypot(dx, dz);
        if (len < 1) continue;
        const f = edge.f;
        f.ox = xs[i]!;
        f.oz = zs[i]!;
        f.tx = dx / len;
        f.tz = dz / len;
        f.nx = (side * dz) / len;
        f.nz = (-side * dx) / len;
        const prev = (vq + ((i + n - 1) % n)) * EDGE_BYTES;
        const next = (vq + j) * EDGE_BYTES;
        edge.len = len;
        edge.role = role;
        edge.bays = bays;
        // a wall with a passage through it keeps its pieces everywhere but in the opening
        o.holes.length = 0;
        for (const op of open) if (op.v === vq + i) o.holes.push(op.s0, op.s1, yb + op.h);
        edge.ground = role === ROLE.street ? E[e + 2]! : 0;
        edge.entrance = E[e + 3]! - 1;
        edge.index = edgeNo;
        edge.extendStart = windowed(E[prev]! & 7, E[prev + 1]!);
        edge.extendEnd = windowed(E[next]! & 7, E[next + 1]!);
        wallKits(o, r, edge, lv, yr);
        const atCorner = role === ROLE.street && ((E[e]! >> 3) & 1) === 1;
        if (atCorner && !cornerDone && r.corner >= CORNER.oriel && r.corner <= CORNER.turret) {
          if (r.corner === CORNER.oriel) oriel(o, r, f, len / bays, lv);
          else turret(o, r, f, lv);
          cornerDone = true;
        }
        o.holes.length = 0;
      }
      vq += n;
    }
    resetRidge(ridge);
    for (let fi = 0; fi < nFaces; fi++, face++) {
      const nr = B.faceRings[face]!;
      for (let k = 0; k < nr; k++, fring++) {
        const n = B.faceRingVerts[fring]!;
        if (k === 0) {
          xs.length = 0;
          zs.length = 0;
          ys.length = 0;
          for (let i = 0; i < n; i++) {
            const p = 3 * (fv + i);
            xs.push(q2m(B.faceXzy[p]!));
            zs.push(q2m(B.faceXzy[p + 1]!));
            ys.push(B.faceXzy[p + 2]! / 100);
          }
          faceKits(o, r, xs, zs, ys, n, fi, ridge);
        }
        fv += n;
      }
    }
    chimneys(o, r, ridge);
  }
  return o.take();
}
