// The retaining walls drawn along the terrain steps (terrain-steps.ts cuts the ground; split out of it):
// a vertical wall with its coping and parapet along every cut, and end caps where a cut stops.
import type { Mesh, RGB } from './ribbon-mesh';
import type { TerrainGrid } from './terrain-mesh';
import { cutHeight, side } from './terrain-steps';

// Prague retaining walls: light sandstone and concrete blocks (Husitská, the quays), a paler coping,
// and a parapet on walls at least PARAPET_MIN_M high (Legerova over the cutting) (estimates)
const WALL: RGB = [181, 172, 152];
const COPING: RGB = [208, 203, 190];
const COPING_M = 0.35;
const PARAPET_H = 0.9;
const PARAPET_MIN_M = 2.5;
const FOOT_M = 0.3; // the wall reaches this far below the lower ground (no light gap at its foot)
const WALL_MIN_M = 0.05; // no wall where both sides meet

function quad(
  m: Mesh,
  x0: number,
  z0: number,
  y0a: number,
  y0b: number,
  x1: number,
  z1: number,
  y1a: number,
  y1b: number,
  col: RGB = WALL,
): void {
  // both windings: from either side the camera sees the copy that faces it
  const dx = x1 - x0;
  const dz = z1 - z0;
  const l = Math.hypot(dx, dz) || 1;
  const nx = -dz / l;
  const nz = dx / l;
  for (const s of [1, -1]) {
    const v = m.v;
    m.vert(x0, y0a, z0, s * nx, 0, s * nz, col);
    m.vert(x1, y1a, z1, s * nx, 0, s * nz, col);
    m.vert(x1, y1b, z1, s * nx, 0, s * nz, col);
    m.vert(x0, y0b, z0, s * nx, 0, s * nz, col);
    if (s > 0) {
      m.idx.push3(v, v + 2, v + 1);
      m.idx.push3(v, v + 3, v + 2);
    } else {
      m.idx.push3(v, v + 1, v + 2);
      m.idx.push3(v, v + 2, v + 3);
    }
  }
}

/** Walls along every cut of the meshed cells, and end caps where a cut meets an uncut cell. */
export function stepWalls(g: TerrainGrid, m: Mesh): void {
  if (!g.cut || !g.chord) return;
  const w = g.n + 2;
  for (let j = 1; j < w - 2; j++) {
    for (let i = 1; i < w - 2; i++) {
      const c = j * (w - 1) + i;
      const k2 = g.cut2 ? g.cut2[c]! : -1;
      chordWall(g, m, i, j, g.cut[c]!, k2, 0);
      if (k2 >= 0) chordWall(g, m, i, j, k2, g.cut[c]!, 1);
    }
  }
}

const XS: number[] = [];
const ZS: number[] = [];
const TS_: number[] = [];

/** The wall along chord k of cell (i, j) (`slot` 0: its first chord, 1: its second; `other`: the
 * cell's other chord or < 0), split where it crosses the cell diagonal and the other chord. */
function chordWall(
  g: TerrainGrid,
  m: Mesh,
  i: number,
  j: number,
  k: number,
  other: number,
  slot: number,
): void {
  if (k < 0 || g.bare?.[k] === 1) return; // a portal's headwall is the wall there
  const c = g.chord!;
  const ax = c[4 * k]!;
  const az = c[4 * k + 1]!;
  const bx = c[4 * k + 2]!;
  const bz = c[4 * k + 3]!;
  // split parameters along the chord: the diagonal (the two triangles' shared edge), the other chord
  TS_.length = 0;
  TS_.push(0);
  const ua = ax / g.cell + 1 - i - (az / g.cell + 1 - j);
  const ub = bx / g.cell + 1 - i - (bz / g.cell + 1 - j);
  if (ua * ub < 0) TS_.push(ua / (ua - ub));
  if (other >= 0) {
    const sa = side(g, other, ax, az);
    const sb = side(g, other, bx, bz);
    if (sa * sb < 0) TS_.push(sa / (sa - sb));
  }
  TS_.push(1);
  TS_.sort((p, q) => p - q);
  XS.length = 0;
  ZS.length = 0;
  for (const t of TS_) {
    XS.push(ax + (bx - ax) * t);
    ZS.push(az + (bz - az) * t);
  }
  let top0 = 0;
  let bot0 = 0;
  let topN = 0;
  let botN = 0;
  for (let p = 0; p + 1 < XS.length; p++) {
    const x0 = XS[p]!;
    const z0 = ZS[p]!;
    const x1 = XS[p + 1]!;
    const z1 = ZS[p + 1]!;
    if (Math.hypot(x1 - x0, z1 - z0) < 1e-4) continue;
    // each end nudged into the piece, so a point on the diagonal or the other chord picks this piece
    const nx = (x1 - x0) * 1e-3;
    const nz = (z1 - z0) * 1e-3;
    const hp0 = cutHeight(g, i, j, x0 + nx, z0 + nz, 1, slot);
    const hm0 = cutHeight(g, i, j, x0 + nx, z0 + nz, -1, slot);
    const hp1 = cutHeight(g, i, j, x1 - nx, z1 - nz, 1, slot);
    const hm1 = cutHeight(g, i, j, x1 - nx, z1 - nz, -1, slot);
    const t0 = Math.max(hp0, hm0);
    const b0 = Math.min(hp0, hm0);
    const t1 = Math.max(hp1, hm1);
    const b1 = Math.min(hp1, hm1);
    if (p === 0) {
      top0 = t0;
      bot0 = b0;
    }
    topN = t1;
    botN = b1;
    if (t0 - b0 < WALL_MIN_M && t1 - b1 < WALL_MIN_M) continue;
    const c0 = Math.max(b0, t0 - COPING_M);
    const c1 = Math.max(b1, t1 - COPING_M);
    quad(m, x0, z0, b0 - FOOT_M, c0, x1, z1, b1 - FOOT_M, c1);
    const tall = g.bare?.[k] !== 2 && Math.min(t0 - b0, t1 - b1) >= PARAPET_MIN_M;
    const p0 = tall ? t0 + PARAPET_H : t0;
    const p1 = tall ? t1 + PARAPET_H : t1;
    quad(m, x0, z0, c0, p0, x1, z1, c1, p1, COPING);
  }
  endCap(g, m, i, j, ax, az, top0, bot0);
  endCap(g, m, i, j, bx, bz, topN, botN);
}

/** At a chord end on the cell edge towards an uncut cell, close the edge: that cell's surface runs
 * straight between the edge's corners, this one's steps at the chord. */
function endCap(
  g: TerrainGrid,
  m: Mesh,
  i: number,
  j: number,
  x: number,
  z: number,
  top: number,
  bot: number,
): void {
  if (top - bot < WALL_MIN_M) return;
  const w = g.n + 2;
  const fx = x / g.cell + 1;
  const fz = z / g.cell + 1;
  let ni = i;
  let nj = j;
  let c0: [number, number];
  let c1: [number, number];
  if (Math.abs(fx - i) < 1e-4) {
    ni = i - 1;
    c0 = [i, j];
    c1 = [i, j + 1];
  } else if (Math.abs(fx - i - 1) < 1e-4) {
    ni = i + 1;
    c0 = [i + 1, j];
    c1 = [i + 1, j + 1];
  } else if (Math.abs(fz - j) < 1e-4) {
    nj = j - 1;
    c0 = [i, j];
    c1 = [i + 1, j];
  } else if (Math.abs(fz - j - 1) < 1e-4) {
    nj = j + 1;
    c0 = [i, j + 1];
    c1 = [i + 1, j + 1];
  } else return;
  if (ni < 0 || nj < 0 || ni >= w - 1 || nj >= w - 1) return;
  if (g.cut![nj * (w - 1) + ni]! >= 0) return;
  const x0 = (c0[0] - 1) * g.cell;
  const z0 = (c0[1] - 1) * g.cell;
  const x1 = (c1[0] - 1) * g.cell;
  const z1 = (c1[1] - 1) * g.cell;
  const h0 = g.h[c0[1] * w + c0[0]]!;
  const h1 = g.h[c1[1] * w + c1[0]]!;
  const t = Math.hypot(x - x0, z - z0) / (Math.hypot(x1 - x0, z1 - z0) || 1);
  const lin = h0 + (h1 - h0) * t;
  // corner 0's side of the cut keeps h0 up to the chord, corner 1's keeps h1
  quad(m, x0, z0, h0, h0, x, z, lin, h0);
  quad(m, x, z, lin, h1, x1, z1, h1, h1);
}
