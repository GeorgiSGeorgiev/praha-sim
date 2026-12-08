// Terrain steps: retaining walls between ground at two levels (pipeline pack/steps.py, line kind 6).
//
// The terrain is one height grid, so a wall between a street and the tracks below it was a slope
// 10-20 m wide that zig-zagged along the cell diagonals. A step polyline cuts every cell it crosses
// from edge to edge along its chord (entry to exit point). Each side of a cut cell keeps the heights
// of its own corners: where a triangle edge crosses the chord, the crossing takes the height of the
// edge's corner on that side. A vertical wall closes the gap along the chord, and where the cut ends
// at an uncut cell an end cap closes the edge between them. `cutHeight` is the exact surface of the
// cut cells, so everything draped on the terrain (roads, trees, agents) stays on its own level.
import { LINE_KIND, QMARGIN, QSCALE, type TileLines } from '../../data/tile';
import type { Mesh, RGB } from './ribbon-mesh';
import type { TerrainGrid } from './terrain-mesh';

// Prague retaining walls: light sandstone and concrete blocks (Husitská, the quays), a paler coping,
// and a parapet on walls at least PARAPET_MIN_M high (Legerova over the cutting) (estimates)
const WALL: RGB = [181, 172, 152];
const COPING: RGB = [208, 203, 190];
const COPING_M = 0.35;
const PARAPET_H = 0.9;
const PARAPET_MIN_M = 2.5;
const FOOT_M = 0.3; // the wall reaches this far below the lower ground (no light gap at its foot)
const WALL_MIN_M = 0.05; // no wall where both sides meet
const EPS = 1e-6;
/** Step line class of the cut behind a tunnel portal's headwall: the terrain steps, no wall is drawn. */
export const STEP_CLS_PORTAL = 1;

const q2m = (q: number) => q / QSCALE - QMARGIN;

/** Build the cell table of `g` from the step lines of the tile (tile-local metres). */
export function addStepCuts(L: TileLines, g: TerrainGrid): number {
  const w = g.n + 2;
  const cells = (w - 1) * (w - 1);
  let cut: Int32Array | null = null;
  let cut2: Int32Array | null = null; // a second chord through a cell (another line crossing it)
  const chord: number[] = [];
  const bare: number[] = [];
  const owner: number[] = []; // per chord: its step line
  let start = 0;
  for (let li = 0; li < L.count; li++) {
    const n = L.vertCount[li]!;
    const s0 = start;
    start += n;
    if (L.kind[li] !== LINE_KIND.step || n < 2) continue;
    if (!cut) cut = new Int32Array(cells).fill(-1);
    if (!cut2) cut2 = new Int32Array(cells).fill(-1);
    const noWall = L.cls[li] === STEP_CLS_PORTAL ? 1 : 0;
    // grid coordinates: vertex (I, J) at fx = x / cell + 1, fz = z / cell + 1
    let px = q2m(L.xz[2 * s0]!) / g.cell + 1;
    let pz = q2m(L.xz[2 * s0 + 1]!) / g.cell + 1;
    let ex = NaN; // entry point of the current cell (NaN: the line started inside it)
    let ez = NaN;
    let ci = Number.NaN; // the current cell
    let cj = Number.NaN;
    for (let k = 1; k < n; k++) {
      const qx = q2m(L.xz[2 * (s0 + k)]!) / g.cell + 1;
      const qz = q2m(L.xz[2 * (s0 + k) + 1]!) / g.cell + 1;
      // crossings of grid lines on this segment split it into pieces, each inside one cell
      const ts: number[] = [0];
      const dx = qx - px;
      const dz = qz - pz;
      if (Math.abs(dx) > EPS) {
        for (let I = Math.ceil(Math.min(px, qx)); I <= Math.floor(Math.max(px, qx)); I++) {
          const t = (I - px) / dx;
          if (t > EPS && t < 1 - EPS) ts.push(t);
        }
      }
      if (Math.abs(dz) > EPS) {
        for (let J = Math.ceil(Math.min(pz, qz)); J <= Math.floor(Math.max(pz, qz)); J++) {
          const t = (J - pz) / dz;
          if (t > EPS && t < 1 - EPS) ts.push(t);
        }
      }
      ts.sort((a, b) => a - b);
      ts.push(1);
      for (let p = 0; p + 1 < ts.length; p++) {
        const t0 = ts[p]!;
        const t1 = ts[p + 1]!;
        if (t1 - t0 < EPS) continue;
        const i = Math.floor(px + dx * ((t0 + t1) / 2));
        const j = Math.floor(pz + dz * ((t0 + t1) / 2));
        if (i === ci && j === cj) continue;
        // into a new cell at the piece's start: snap the boundary point onto its grid line
        let bx = px + dx * t0;
        let bz = pz + dz * t0;
        if (Math.abs(bx - Math.round(bx)) < 1e-4) bx = Math.round(bx);
        if (Math.abs(bz - Math.round(bz)) < 1e-4) bz = Math.round(bz);
        if (
          !Number.isNaN(ci) &&
          !Number.isNaN(ex) &&
          record(cut, cut2!, chord, owner, li, w, ci, cj, ex, ez, bx, bz, g.cell)
        )
          bare.push(noWall);
        if (!Number.isNaN(ci)) {
          ex = bx;
          ez = bz;
        }
        ci = i;
        cj = j;
      }
      px = qx;
      pz = qz;
    }
  }
  if (!cut) return 0;
  g.cut = cut;
  if (cut2!.some((k) => k >= 0)) g.cut2 = cut2!;
  g.chord = new Float32Array(chord);
  g.bare = new Uint8Array(bare);
  return chord.length / 4;
}

function record(
  cut: Int32Array,
  cut2: Int32Array,
  chord: number[],
  owner: number[],
  line: number,
  w: number,
  i: number,
  j: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cell: number,
): boolean {
  if (i < 0 || j < 0 || i >= w - 1 || j >= w - 1) return false;
  // entry and exit on the same side of the cell: the line only grazes it
  const sameX =
    (Math.abs(ax - i) < EPS && Math.abs(bx - i) < EPS) ||
    (Math.abs(ax - i - 1) < EPS && Math.abs(bx - i - 1) < EPS);
  const sameZ =
    (Math.abs(az - j) < EPS && Math.abs(bz - j) < EPS) ||
    (Math.abs(az - j - 1) < EPS && Math.abs(bz - j - 1) < EPS);
  if (sameX || sameZ || Math.hypot(bx - ax, bz - az) < 1e-3) return false;
  const c = j * (w - 1) + i;
  for (const slot of [cut, cut2]) {
    const k = slot[c]!;
    if (k < 0 || owner[k] !== line) continue;
    // the same wall wiggling back into this cell: one chord from its first entry to its last exit
    // (a conflict left the cell uncut, and the wall broke into pieces with sloped gaps, 2026-12-04)
    const ex0 = chord[4 * k]! / cell + 1;
    const ez0 = chord[4 * k + 1]! / cell + 1;
    const onSide =
      (Math.abs(ex0 - i) < EPS && Math.abs(bx - i) < EPS) ||
      (Math.abs(ex0 - i - 1) < EPS && Math.abs(bx - i - 1) < EPS) ||
      (Math.abs(ez0 - j) < EPS && Math.abs(bz - j) < EPS) ||
      (Math.abs(ez0 - j - 1) < EPS && Math.abs(bz - j - 1) < EPS);
    if (onSide) {
      // in and out through one side: it only bulges into the cell
      slot[c] = -1;
      if (slot === cut) {
        cut[c] = cut2[c]!;
        cut2[c] = -1;
      }
    }
    chord[4 * k + 2] = (bx - 1) * cell;
    chord[4 * k + 3] = (bz - 1) * cell;
    return false;
  }
  // another line already cuts this cell: it keeps that chord and this one is the cell's second (an
  // approach wall crossing a tunnel headwall's line: with one chord the street over the Těšnov tram
  // mouth's corner dipped 5 m, 2026-12-08). Two walls meeting end to end keep both: left uncut, the
  // cell sloped from the foot to the top between the two pieces (Letná, 2026-12-07). A third is dropped.
  let slot = cut;
  if (cut[c] !== -1) {
    if (cut2[c] !== -1) return false;
    slot = cut2;
  }
  slot[c] = chord.length / 4;
  owner.push(line);
  chord.push((ax - 1) * cell, (az - 1) * cell, (bx - 1) * cell, (bz - 1) * cell);
  return true;
}

/** Signed side of tile-local (x, z) against chord k (> 0 left of entry -> exit). */
function side(g: TerrainGrid, k: number, x: number, z: number): number {
  const c = g.chord!;
  const ax = c[4 * k]!;
  const az = c[4 * k + 1]!;
  return (c[4 * k + 2]! - ax) * (z - az) - (c[4 * k + 3]! - az) * (x - ax);
}

// scratch for one clipped triangle (at most 5 corners after two chords): x, z, h
const PX = new Float64Array(6);
const PZ = new Float64Array(6);
const PH = new Float64Array(6);
const TX = new Float64Array(6);
const TZ = new Float64Array(6);
const TH = new Float64Array(6);
const TS = new Float64Array(6);
// the grid corner each polygon corner takes its height from (x, z)
const PCX = new Float64Array(6);
const PCZ = new Float64Array(6);
const TCX = new Float64Array(6);
const TCZ = new Float64Array(6);

/** Corners of triangle `upper` (u >= v) or lower of cell (i, j), into TX/TZ/TH. */
function triangle(g: TerrainGrid, i: number, j: number, upper: boolean): void {
  const w = g.n + 2;
  const c = g.cell;
  const ci = [i, upper ? i + 1 : i, i + 1];
  const cj = [j, upper ? j : j + 1, j + 1];
  for (let t = 0; t < 3; t++) {
    TX[t] = (ci[t]! - 1) * c;
    TZ[t] = (cj[t]! - 1) * c;
    TH[t] = g.h[cj[t]! * w + ci[t]!]!;
    TCX[t] = TX[t]!;
    TCZ[t] = TZ[t]!;
  }
}

/** Clip the n-corner polygon in TX/TZ/TH to one side of chord k (sgn > 0: left) into PX/PZ/PH;
 * returns the corner count. */
function clip(g: TerrainGrid, k: number, n: number, sgn: number): number {
  for (let t = 0; t < n; t++) {
    const sd = side(g, k, TX[t]!, TZ[t]!);
    TS[t] = sd === 0 ? EPS : sd;
  }
  let m = 0;
  for (let t = 0; t < n; t++) {
    const u = (t + 1) % n;
    const st = TS[t]! * sgn > 0;
    const su = TS[u]! * sgn > 0;
    if (st) {
      PX[m] = TX[t]!;
      PZ[m] = TZ[t]!;
      PCX[m] = TCX[t]!;
      PCZ[m] = TCZ[t]!;
      PH[m++] = TH[t]!;
    }
    if (st !== su) {
      const f = TS[t]! / (TS[t]! - TS[u]!);
      const o = st ? t : u; // the crossing keeps the height of this side's corner
      PX[m] = TX[t]! + (TX[u]! - TX[t]!) * f;
      PZ[m] = TZ[t]! + (TZ[u]! - TZ[t]!) * f;
      PCX[m] = TCX[o]!;
      PCZ[m] = TCZ[o]!;
      PH[m++] = TH[o]!;
    }
  }
  return m;
}

/** The piece of triangle `upper` of cut cell (i, j) on side s1 of its chord and s2 of its second
 * chord (if any), into PX/PZ/PH; returns the corner count. */
function piece(g: TerrainGrid, i: number, j: number, upper: boolean, s1: number, s2: number): number {
  const c = j * (g.n + 1) + i;
  triangle(g, i, j, upper);
  let m = clip(g, g.cut![c]!, 3, s1);
  const k2 = g.cut2 ? g.cut2[c]! : -1;
  if (k2 < 0 || m < 3) return m;
  for (let t = 0; t < m; t++) {
    TX[t] = PX[t]!;
    TZ[t] = PZ[t]!;
    TH[t] = PH[t]!;
    TCX[t] = PCX[t]!;
    TCZ[t] = PCZ[t]!;
  }
  m = clip(g, k2, m, s2);
  // a corner whose height came from a grid corner across the second chord takes the nearest cell
  // corner of its own piece instead (a sliver under the Těšnov street fell to the cutting's floor)
  const k1 = g.cut![c]!;
  const w = g.n + 2;
  for (let t = 0; t < m; t++) {
    if (inPiece(g, k1, s1, k2, s2, PCX[t]!, PCZ[t]!)) continue;
    let best = Infinity;
    for (let q = 0; q < 4; q++) {
      const I = i + (q & 1);
      const J = j + (q >> 1);
      const x = (I - 1) * g.cell;
      const z = (J - 1) * g.cell;
      if (!inPiece(g, k1, s1, k2, s2, x, z)) continue;
      const d = Math.hypot(x - PX[t]!, z - PZ[t]!);
      if (d < best) {
        best = d;
        PH[t] = g.h[J * w + I]!;
      }
    }
  }
  return m;
}

/** Whether (x, z) lies on side s1 of chord k1 and s2 of chord k2 (on a line counts as left). */
function inPiece(
  g: TerrainGrid,
  k1: number,
  s1: number,
  k2: number,
  s2: number,
  x: number,
  z: number,
): boolean {
  return (side(g, k1, x, z) >= 0 ? 1 : -1) === s1 && (side(g, k2, x, z) >= 0 ? 1 : -1) === s2;
}

/** Height of a cut cell (i, j) at tile-local (x, z). `sgn` (0: the point's own side) picks the side
 * of chord `slot` (0: the cell's first chord, 1: its second); of the other chord, the point's own. */
export function cutHeight(
  g: TerrainGrid,
  i: number,
  j: number,
  x: number,
  z: number,
  sgn = 0,
  slot = 0,
): number {
  const c = j * (g.n + 1) + i;
  const k = g.cut![c]!;
  const k2 = g.cut2 ? g.cut2[c]! : -1;
  const u = x / g.cell + 1 - i;
  const v = z / g.cell + 1 - j;
  const s1 = slot === 0 && sgn ? sgn : side(g, k, x, z) >= 0 ? 1 : -1;
  const s2 = k2 < 0 ? 1 : slot === 1 && sgn ? sgn : side(g, k2, x, z) >= 0 ? 1 : -1;
  const m = piece(g, i, j, u >= v, s1, s2);
  if (m < 3) {
    triangle(g, i, j, u >= v);
    return TH[0]!; // a sliver: cannot happen for a point inside it
  }
  // fan from corner 0; take the sub-triangle the point is most inside
  let best = -Infinity;
  let out = PH[0]!;
  for (let f = 1; f + 1 < m; f++) {
    const ax = PX[0]!;
    const az = PZ[0]!;
    const bx = PX[f]! - ax;
    const bz = PZ[f]! - az;
    const cx = PX[f + 1]! - ax;
    const cz = PZ[f + 1]! - az;
    const det = bx * cz - bz * cx;
    if (Math.abs(det) < 1e-12) continue;
    const l1 = ((x - ax) * cz - (z - az) * cx) / det;
    const l2 = (bx * (z - az) - bz * (x - ax)) / det;
    const inside = Math.min(1 - l1 - l2, l1, l2);
    if (inside > best) {
      best = inside;
      out = PH[0]! * (1 - l1 - l2) + PH[f]! * l1 + PH[f + 1]! * l2;
    }
  }
  return out;
}

/** The clipped polygons of cut cell (i, j) as triangles: xyz triples into `pos`, CCW from above. */
export function cutCellTriangles(g: TerrainGrid, i: number, j: number, pos: number[]): void {
  const two = !!g.cut2 && g.cut2[j * (g.n + 1) + i]! >= 0;
  for (const upper of [true, false]) {
    for (const s1 of [1, -1]) {
      for (const s2 of two ? [1, -1] : [1]) {
        const m = piece(g, i, j, upper, s1, s2);
        for (let f = 1; f + 1 < m; f++) {
          const a = 0;
          let b = f;
          let c = f + 1;
          // CCW seen from above (+y) with x right and z towards the viewer: negative x-z cross
          const cr = (PX[b]! - PX[a]!) * (PZ[c]! - PZ[a]!) - (PZ[b]! - PZ[a]!) * (PX[c]! - PX[a]!);
          if (Math.abs(cr) < 1e-9) continue;
          if (cr > 0) [b, c] = [c, b];
          for (const t of [a, b, c]) pos.push(PX[t]!, PH[t]!, PZ[t]!);
        }
      }
    }
  }
}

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
  if (k < 0 || g.bare?.[k]) return; // a portal's headwall is the wall there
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
    const tall = Math.min(t0 - b0, t1 - b1) >= PARAPET_MIN_M;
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
