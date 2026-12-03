// Tunnel centre lines for the x-ray tubes (user item 9, 2026-12-03): GTFS has a shape per route
// variant and direction, so one tunnel came as many nearly identical runs, each simplified a little
// differently, and the tubes drawn along all of them braided into "spaghetti" (the rail tunnels by
// Praha hlavní nádraží). Here each corridor is drawn once — by its longest run, the others only
// where they leave it — and every run is smoothed and cut into straight pieces.

/** Runs are resampled at this spacing before they are compared (m). */
export const STEP_M = 4;
/** A sample this close to a run already laid with the same colour lies in the same tunnel (m). */
const SAME_XZ_M = 6;
const SAME_Y_M = 3.5;
const CELL_M = 8;
/** A piece left after the covered parts are removed is kept when it is this long (m). */
const MIN_PIECE_M = 12;
/** A piece reaches this many samples back into the shared tunnel, so a branch meets its trunk. */
const JOIN_SAMPLES = 2;
/** Straight pieces: a point is dropped when it is this close to the chord (m; heights count double). */
const STRAIGHT_TOL_M = 1.2;

export interface Run {
  pts: number[]; // x, y, z triples
  rx: number; // half width
  ry: number; // half height
  color: number;
}

/** Runs of one colour and width are the same kind of tunnel. */
const kindOf = (r: Run): number => r.color + Math.round(r.rx * 10) * 2 ** 24;

export function runLength(p: number[]): number {
  let len = 0;
  for (let i = 3; i < p.length; i += 3) len += Math.hypot(p[i]! - p[i - 3]!, p[i + 2]! - p[i - 1]!);
  return len;
}

/** Points every `step` metres along the polyline (ends kept), heights smoothed over ±2 samples. */
export function resample(p: number[], step = STEP_M): number[] {
  const n = p.length / 3;
  if (n < 2) return p.slice();
  const out = [p[0]!, p[1]!, p[2]!];
  let carry = 0;
  for (let i = 1; i < n; i++) {
    const ax = p[i * 3 - 3]!;
    const ay = p[i * 3 - 2]!;
    const az = p[i * 3 - 1]!;
    const dx = p[i * 3]! - ax;
    const dy = p[i * 3 + 1]! - ay;
    const dz = p[i * 3 + 2]! - az;
    const len = Math.hypot(dx, dz);
    let s = step - carry;
    while (s < len) {
      const f = s / len;
      out.push(ax + dx * f, ay + dy * f, az + dz * f);
      s += step;
    }
    carry = len - (s - step);
  }
  const k = out.length - 3;
  if (Math.hypot(out[k]! - p[n * 3 - 3]!, out[k + 2]! - p[n * 3 - 1]!) > 0.5)
    out.push(p[n * 3 - 3]!, 0, p[n * 3 - 1]!);
  out[out.length - 2] = p[n * 3 - 2]!;
  const m = out.length / 3;
  const ys = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    let sum = 0;
    let c = 0;
    for (let j = Math.max(i - 2, 0); j <= Math.min(i + 2, m - 1); j++) {
      sum += out[j * 3 + 1]!;
      c++;
    }
    ys[i] = sum / c;
  }
  for (let i = 0; i < m; i++) out[i * 3 + 1] = ys[i]!;
  return out;
}

/** Douglas–Peucker in 3D: the polyline as straight pieces within STRAIGHT_TOL_M. */
export function straighten(p: number[], tol = STRAIGHT_TOL_M): number[] {
  const n = p.length / 3;
  if (n <= 2) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const b = stack.pop()!;
    const a = stack.pop()!;
    let worst = -1;
    let wd = tol;
    const ax = p[a * 3]!;
    const ay = p[a * 3 + 1]!;
    const az = p[a * 3 + 2]!;
    const dx = p[b * 3]! - ax;
    const dy = p[b * 3 + 1]! - ay;
    const dz = p[b * 3 + 2]! - az;
    const l2 = dx * dx + dy * dy + dz * dz || 1;
    for (let i = a + 1; i < b; i++) {
      const px = p[i * 3]! - ax;
      const py = p[i * 3 + 1]! - ay;
      const pz = p[i * 3 + 2]! - az;
      const t = Math.min(Math.max((px * dx + py * dy + pz * dz) / l2, 0), 1);
      const d = Math.hypot(px - t * dx, 2 * (py - t * dy), pz - t * dz);
      if (d > wd) {
        wd = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push(a, worst, worst, b);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);
  return out;
}

/**
 * Each tunnel once: runs longest first; the parts of a run lying along a run already laid with the
 * same colour are dropped, the rest kept as pieces reaching JOIN_SAMPLES into the shared part (so a
 * branch joins its trunk). Returns resampled, smoothed and straightened runs.
 */
export function dedupeRuns(runs: Run[]): Run[] {
  const grid = new Map<string, number[]>(); // cell -> x, y, z, kind quadruples
  const order = runs.map((_, i) => i).sort((a, b) => runLength(runs[b]!.pts) - runLength(runs[a]!.pts));
  const out: Run[] = [];
  for (const ri of order) {
    const r = runs[ri]!;
    const kind = kindOf(r);
    const p = resample(r.pts);
    const n = p.length / 3;
    const cov = new Uint8Array(n);
    for (let i = 0; i < n; i++) cov[i] = covered(grid, p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, kind) ? 1 : 0;
    for (let i = 0; i < n;) {
      if (cov[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < n && !cov[j]) j++;
      const a = Math.max(i - JOIN_SAMPLES, 0);
      const b = Math.min(j + JOIN_SAMPLES - 1, n - 1);
      const piece = p.slice(a * 3, (b + 1) * 3);
      if (b > a && runLength(piece) >= MIN_PIECE_M) out.push({ ...r, pts: straighten(piece) });
      i = j;
    }
    for (let i = 0; i < n; i++) {
      const key = cell(p[i * 3]!, p[i * 3 + 2]!, 0, 0);
      let list = grid.get(key);
      if (!list) grid.set(key, (list = []));
      list.push(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, kind);
    }
  }
  return out;
}

function cell(x: number, z: number, di: number, dj: number): string {
  return `${Math.floor(x / CELL_M) + di},${Math.floor(z / CELL_M) + dj}`;
}

function covered(grid: Map<string, number[]>, x: number, y: number, z: number, kind: number): boolean {
  for (let di = -1; di <= 1; di++)
    for (let dj = -1; dj <= 1; dj++) {
      const list = grid.get(cell(x, z, di, dj));
      if (!list) continue;
      for (let k = 0; k < list.length; k += 4)
        if (
          list[k + 3] === kind &&
          Math.abs(list[k + 1]! - y) < SAME_Y_M &&
          Math.hypot(list[k]! - x, list[k + 2]! - z) < SAME_XZ_M
        )
          return true;
    }
  return false;
}
