// Walls (line kind 4, pack/walls.py): the Castle and Vyšehrad fortifications, the Hunger Wall, the
// Baroque bastions and garden walls, as solids standing on the terrain. Height (¼ m in the line's
// class) and thickness (¼ m in its width) come from the data; the top follows the ground along the
// wall smoothed over TOP_RUN_M (the 5 m terrain grid on the cliff edges made the Vyšehrad and Castle
// wall tops hump and zig-zag, user 2026-12-08), the foot reaches a little below it so slopes never
// show a gap.
import { heightAt, type TerrainGrid } from './terrain-mesh';
import { densify, offsets, type Mesh, type RGB } from './ribbon-mesh';

const STONE: RGB = [150, 142, 128];
const CAP: RGB = [118, 112, 102];
const FOOT_M = 0.6;
/** The top follows the mean of the higher ground beside the wall within this distance along it (m). */
const TOP_RUN_M = 10;
/** ... but stands at least this share of the wall's height over the ground at each point. */
const TOP_MIN_SHARE = 0.6;

/**
 * Wall top heights along a polyline: `upper` (the higher ground beside the wall at each point)
 * averaged over ±TOP_RUN_M along the wall, plus `h`; never less than TOP_MIN_SHARE · h over `upper`.
 */
export function smoothTop(xs: number[], zs: number[], upper: number[], h: number): number[] {
  const n = xs.length;
  const s = new Array<number>(n);
  s[0] = 0;
  for (let i = 1; i < n; i++) s[i] = s[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, zs[i]! - zs[i - 1]!);
  const top = new Array<number>(n);
  let lo = 0;
  let hi = 0;
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < n; i++) {
    while (hi < n && s[hi]! <= s[i]! + TOP_RUN_M) {
      if (Number.isFinite(upper[hi]!)) {
        sum += upper[hi]!;
        cnt++;
      }
      hi++;
    }
    while (s[lo]! < s[i]! - TOP_RUN_M) {
      if (Number.isFinite(upper[lo]!)) {
        sum -= upper[lo]!;
        cnt--;
      }
      lo++;
    }
    const mean = cnt ? sum / cnt : upper[i]!;
    top[i] = Math.max(mean + h, upper[i]! + h * TOP_MIN_SHARE);
  }
  return top;
}

function quad(
  m: Mesh,
  a: number[],
  b: number[],
  c: number[],
  d: number[],
  nx: number,
  ny: number,
  nz: number,
  col: RGB,
): void {
  const v0 = m.v;
  for (const p of [a, b, c, d]) m.vert(p[0]!, p[1]!, p[2]!, nx, ny, nz, col);
  // wind to face (nx, ny, nz)
  const ux = b[0]! - a[0]!;
  const uy = b[1]! - a[1]!;
  const uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!;
  const vy = c[1]! - a[1]!;
  const vz = c[2]! - a[2]!;
  const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
  if (dot < 0) {
    m.idx.push3(v0, v0 + 2, v0 + 1);
    m.idx.push3(v0, v0 + 3, v0 + 2);
  } else {
    m.idx.push3(v0, v0 + 1, v0 + 2);
    m.idx.push3(v0, v0 + 2, v0 + 3);
  }
}

/** A wall along (xs, zs): `h` metres high, `thick` metres thick, on the terrain grid. */
export function wallLine(
  m: Mesh,
  g: TerrainGrid,
  xs: number[],
  zs: number[],
  h: number,
  thick: number,
): void {
  const d = densify(xs, zs, null, Math.max(g.cell / 2, 2));
  const n = d.xs.length;
  if (n < 2) return;
  const off = offsets(d.xs, d.zs, thick / 2);
  const foot: number[] = new Array(n);
  const upper: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const yl = heightAt(g, off[i * 4]!, off[i * 4 + 1]!);
    const yr = heightAt(g, off[i * 4 + 2]!, off[i * 4 + 3]!);
    foot[i] = Math.min(yl, yr) - FOOT_M;
    upper[i] = Math.max(yl, yr);
  }
  const top = smoothTop(d.xs, d.zs, upper, h);
  for (let i = 0; i < n - 1; i++) {
    const dx = d.xs[i + 1]! - d.xs[i]!;
    const dz = d.zs[i + 1]! - d.zs[i]!;
    const l = Math.hypot(dx, dz) || 1;
    const nx = dz / l; // left of travel (offsets' left side is +normal (dz, -dx) in x-right, z-down)
    const nz = -dx / l;
    for (const [s, sx, sz] of [
      [0, nx, nz],
      [2, -nx, -nz],
    ] as const) {
      const ax = off[i * 4 + s]!;
      const az = off[i * 4 + s + 1]!;
      const bx = off[(i + 1) * 4 + s]!;
      const bz = off[(i + 1) * 4 + s + 1]!;
      quad(
        m,
        [ax, foot[i]!, az],
        [bx, foot[i + 1]!, bz],
        [bx, top[i + 1]!, bz],
        [ax, top[i]!, az],
        sx,
        0,
        sz,
        STONE,
      );
    }
    // the cap
    quad(
      m,
      [off[i * 4]!, top[i]!, off[i * 4 + 1]!],
      [off[(i + 1) * 4]!, top[i + 1]!, off[(i + 1) * 4 + 1]!],
      [off[(i + 1) * 4 + 2]!, top[i + 1]!, off[(i + 1) * 4 + 3]!],
      [off[i * 4 + 2]!, top[i]!, off[i * 4 + 3]!],
      0,
      1,
      0,
      CAP,
    );
  }
  // end faces
  for (const [i, sgn] of [
    [0, -1],
    [n - 1, 1],
  ] as const) {
    const j = sgn < 0 ? 1 : n - 2;
    const ex = (d.xs[i]! - d.xs[j]!) * 1;
    const ez = (d.zs[i]! - d.zs[j]!) * 1;
    const l = Math.hypot(ex, ez) || 1;
    quad(
      m,
      [off[i * 4]!, foot[i]!, off[i * 4 + 1]!],
      [off[i * 4 + 2]!, foot[i]!, off[i * 4 + 3]!],
      [off[i * 4 + 2]!, top[i]!, off[i * 4 + 3]!],
      [off[i * 4]!, top[i]!, off[i * 4 + 1]!],
      ex / l,
      0,
      ez / l,
      STONE,
    );
  }
}
