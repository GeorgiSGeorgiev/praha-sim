// Two coarse maps the happiness of a house reads (M8 part 6): how far the nearest incident is, stamped anew
// when one begins or ends, and how much traffic has stood around here lately.

const CELL_M = 50;

class Cells {
  readonly nx: number;
  readonly nz: number;
  constructor(
    readonly x0: number,
    readonly z0: number,
    x1: number,
    z1: number,
  ) {
    this.nx = Math.max(1, Math.ceil((x1 - x0) / CELL_M));
    this.nz = Math.max(1, Math.ceil((z1 - z0) / CELL_M));
  }
  /** The cell of a point, or -1 outside. */
  at(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / CELL_M);
    const j = Math.floor((z - this.z0) / CELL_M);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }
}

export const FAR = 9999;

/** Distance to the nearest of some places, up to `reach`. */
export class NearMap {
  private readonly c: Cells;
  private readonly d: Float32Array;

  constructor(
    box: readonly [number, number, number, number],
    private readonly reach: number,
  ) {
    this.c = new Cells(...box);
    this.d = new Float32Array(this.c.nx * this.c.nz).fill(FAR);
  }

  clear(): void {
    this.d.fill(FAR);
  }

  /** A place that takes up r metres around (x, z). */
  add(x: number, z: number, r = 0): void {
    const { c, d } = this;
    const R = Math.ceil((this.reach + r) / CELL_M);
    const ci = Math.floor((x - c.x0) / CELL_M);
    const cj = Math.floor((z - c.z0) / CELL_M);
    for (let j = Math.max(0, cj - R); j <= Math.min(c.nz - 1, cj + R); j++)
      for (let i = Math.max(0, ci - R); i <= Math.min(c.nx - 1, ci + R); i++) {
        const m = Math.hypot(c.x0 + (i + 0.5) * CELL_M - x, c.z0 + (j + 0.5) * CELL_M - z) - r;
        const k = j * c.nx + i;
        if (m < d[k]!) d[k] = Math.max(0, m);
      }
  }

  /** The same for a line (x, z pairs), every `step` metres. */
  line(path: readonly number[], r = 0, step = 60): void {
    if (path.length === 2) this.add(path[0]!, path[1]!, r);
    for (let k = 0; k + 3 < path.length; k += 2) {
      const [ax, az, bx, bz] = [path[k]!, path[k + 1]!, path[k + 2]!, path[k + 3]!];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
      for (let i = 0; i <= n; i++) this.add(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, r);
    }
  }

  at(x: number, z: number): number {
    const k = this.c.at(x, z);
    return k < 0 ? FAR : this.d[k]!;
  }
}

/** Minutes a queue adds per vehicle that has been standing for long in the cell (estimate). */
const PER_VEHICLE = 4;

/** Vehicles standing for long, a mean over the last minutes: it comes and goes slowly. */
export class QueueMap {
  private readonly c: Cells;
  private readonly now: Float32Array;
  private readonly mean: Float32Array;

  constructor(box: readonly [number, number, number, number]) {
    this.c = new Cells(...box);
    this.now = new Float32Array(this.c.nx * this.c.nz);
    this.mean = new Float32Array(this.now.length);
  }

  add(x: number, z: number, n = 1): void {
    const k = this.c.at(x, z);
    if (k >= 0) this.now[k] = this.now[k]! + n;
  }

  /** Takes in what was added since the last call; `share` of the new count, the rest of the old mean. */
  settle(share: number): void {
    const { now, mean } = this;
    for (let k = 0; k < now.length; k++) {
      const q = mean[k]! + (now[k]! - mean[k]!) * share;
      mean[k] = q < 1e-4 ? 0 : q;
      now[k] = 0;
    }
  }

  /** The fullest cell: its count and middle, to out. */
  worst(out: Float64Array): void {
    const { c, mean } = this;
    let k = 0;
    for (let q = 1; q < mean.length; q++) if (mean[q]! > mean[k]!) k = q;
    out[0] = mean[k] ?? 0;
    out[1] = c.x0 + ((k % c.nx) + 0.5) * CELL_M;
    out[2] = c.z0 + (Math.floor(k / c.nx) + 0.5) * CELL_M;
  }

  /** Extra minutes for a house at (x, z): the cell it is in and the four beside it. */
  minutes(x: number, z: number): number {
    const { c, mean } = this;
    let s = 0;
    for (let q = 0; q < 5; q++) {
      const k = c.at(
        x + (q === 1 ? CELL_M : q === 2 ? -CELL_M : 0),
        z + (q === 3 ? CELL_M : q === 4 ? -CELL_M : 0),
      );
      if (k >= 0) s += mean[k]!;
    }
    return s * PER_VEHICLE;
  }
}
