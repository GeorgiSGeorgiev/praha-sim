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
          record(cut, chord, owner, li, w, ci, cj, ex, ez, bx, bz, g.cell)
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
  g.chord = new Float32Array(chord);
  g.bare = new Uint8Array(bare);
  return chord.length / 4;
}

function record(
  cut: Int32Array,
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
  const k = cut[c]!;
  if (k >= 0 && owner[k] === line) {
    // the same wall wiggling back into this cell: one chord from its first entry to its last exit
    // (a conflict left the cell uncut, and the wall broke into pieces with sloped gaps, 2026-12-04)
    const ex0 = chord[4 * k]! / cell + 1;
    const ez0 = chord[4 * k + 1]! / cell + 1;
    const onSide =
      (Math.abs(ex0 - i) < EPS && Math.abs(bx - i) < EPS) ||
      (Math.abs(ex0 - i - 1) < EPS && Math.abs(bx - i - 1) < EPS) ||
      (Math.abs(ez0 - j) < EPS && Math.abs(bz - j) < EPS) ||
      (Math.abs(ez0 - j - 1) < EPS && Math.abs(bz - j - 1) < EPS);
    if (onSide) cut[c] = -1; // in and out through one side: it only bulges into the cell
    chord[4 * k + 2] = (bx - 1) * cell;
    chord[4 * k + 3] = (bz - 1) * cell;
    return false;
  }
  // another wall already cuts this cell (two walls meeting end to end): it keeps that chord. Left
  // uncut, the cell sloped from the foot to the top between the two pieces (Letná, 2026-12-07)
  if (k !== -1) return false;
  cut[c] = chord.length / 4;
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

// scratch for one clipped triangle (at most 4 corners): x, z, h
const PX = new Float64Array(4);
const PZ = new Float64Array(4);
const PH = new Float64Array(4);
const TX = new Float64Array(3);
const TZ = new Float64Array(3);
const TH = new Float64Array(3);
const TS = new Float64Array(3);

/** Corners of triangle `upper` (u >= v) or lower of cell (i, j), into TX/TZ/TH/TS. */
function triangle(g: TerrainGrid, k: number, i: number, j: number, upper: boolean): void {
  const w = g.n + 2;
  const c = g.cell;
  const ci = [i, upper ? i + 1 : i, i + 1];
  const cj = [j, upper ? j : j + 1, j + 1];
  for (let t = 0; t < 3; t++) {
    TX[t] = (ci[t]! - 1) * c;
    TZ[t] = (cj[t]! - 1) * c;
    TH[t] = g.h[cj[t]! * w + ci[t]!]!;
    const s = side(g, k, TX[t]!, TZ[t]!);
    TS[t] = s === 0 ? EPS : s;
  }
}

/** Clip the current triangle to one side (sgn > 0: left); returns the corner count (0, 3 or 4). */
function clip(sgn: number): number {
  let m = 0;
  for (let t = 0; t < 3; t++) {
    const u = (t + 1) % 3;
    const st = TS[t]! * sgn > 0;
    const su = TS[u]! * sgn > 0;
    if (st) {
      PX[m] = TX[t]!;
      PZ[m] = TZ[t]!;
      PH[m++] = TH[t]!;
    }
    if (st !== su) {
      const f = TS[t]! / (TS[t]! - TS[u]!);
      PX[m] = TX[t]! + (TX[u]! - TX[t]!) * f;
      PZ[m] = TZ[t]! + (TZ[u]! - TZ[t]!) * f;
      PH[m++] = st ? TH[t]! : TH[u]!; // the crossing keeps the height of this side's corner
    }
  }
  return m;
}

/** Height of a cut cell (i, j) at tile-local (x, z) on the side `sgn` (0: the point's own side). */
export function cutHeight(g: TerrainGrid, i: number, j: number, x: number, z: number, sgn = 0): number {
  const k = g.cut![j * (g.n + 1) + i]!;
  const u = x / g.cell + 1 - i;
  const v = z / g.cell + 1 - j;
  triangle(g, k, i, j, u >= v);
  const s = sgn || (side(g, k, x, z) >= 0 ? 1 : -1);
  const m = clip(s);
  if (m < 3) return TH[0]!; // cannot happen for a point inside the triangle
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
  const k = g.cut![j * (g.n + 1) + i]!;
  for (const upper of [true, false]) {
    for (const sgn of [1, -1]) {
      triangle(g, k, i, j, upper);
      const m = clip(sgn);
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
  const c = g.chord;
  for (let j = 1; j < w - 2; j++) {
    for (let i = 1; i < w - 2; i++) {
      const k = g.cut[j * (w - 1) + i]!;
      if (k < 0 || g.bare?.[k]) continue; // a portal's headwall is the wall there
      const ax = c[4 * k]!;
      const az = c[4 * k + 1]!;
      const bx = c[4 * k + 2]!;
      const bz = c[4 * k + 3]!;
      // the chord, split where it crosses the cell diagonal (the two triangles' shared edge)
      const xs = [ax];
      const zs = [az];
      const ua = ax / g.cell + 1 - i - (az / g.cell + 1 - j);
      const ub = bx / g.cell + 1 - i - (bz / g.cell + 1 - j);
      if (ua * ub < 0) {
        const f = ua / (ua - ub);
        xs.push(ax + (bx - ax) * f);
        zs.push(az + (bz - az) * f);
      }
      xs.push(bx);
      zs.push(bz);
      const top: number[] = [];
      const bot: number[] = [];
      for (let p = 0; p < xs.length; p++) {
        // nudge along the chord into the cell, so a point on the diagonal picks either triangle
        const hp = cutHeight(g, i, j, xs[p]!, zs[p]!, 1);
        const hm = cutHeight(g, i, j, xs[p]!, zs[p]!, -1);
        top.push(Math.max(hp, hm));
        bot.push(Math.min(hp, hm));
      }
      for (let p = 0; p + 1 < xs.length; p++) {
        if (top[p]! - bot[p]! < WALL_MIN_M && top[p + 1]! - bot[p + 1]! < WALL_MIN_M) continue;
        const x0 = xs[p]!;
        const z0 = zs[p]!;
        const x1 = xs[p + 1]!;
        const z1 = zs[p + 1]!;
        const t0 = top[p]!;
        const t1 = top[p + 1]!;
        const c0 = Math.max(bot[p]!, t0 - COPING_M);
        const c1 = Math.max(bot[p + 1]!, t1 - COPING_M);
        quad(m, x0, z0, bot[p]! - FOOT_M, c0, x1, z1, bot[p + 1]! - FOOT_M, c1);
        const tall = Math.min(t0 - bot[p]!, t1 - bot[p + 1]!) >= PARAPET_MIN_M;
        const p0 = tall ? t0 + PARAPET_H : t0;
        const p1 = tall ? t1 + PARAPET_H : t1;
        quad(m, x0, z0, c0, p0, x1, z1, c1, p1, COPING);
      }
      endCap(g, m, i, j, ax, az, top[0]!, bot[0]!);
      endCap(g, m, i, j, bx, bz, top[top.length - 1]!, bot[bot.length - 1]!);
    }
  }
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
