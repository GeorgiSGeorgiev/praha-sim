// The segments of every transit shape by place, so a closure is compared only with the lines near it (a
// big flood closes hundreds of streets at once: against every segment that stopped the simulation for
// two seconds). Built once, on the first closure.
import type { TransitData } from '../data/transit';

const CELL_M = 100;

export class SegmentGrid {
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  /** Per cell (CSR): the segments (index of their first vertex) that may touch it. */
  private readonly start: Uint32Array;
  private readonly segs: Uint32Array;
  /** Per vertex: its shape. */
  readonly shapeOf: Int32Array;
  private readonly seen: Uint32Array;
  private stamp = 0;

  constructor(
    private readonly d: TransitData,
    use: (shape: number) => boolean,
  ) {
    const V = d.sx.length;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let v = 0; v < V; v++) {
      x0 = Math.min(x0, d.sx[v]!);
      x1 = Math.max(x1, d.sx[v]!);
      z0 = Math.min(z0, d.sz[v]!);
      z1 = Math.max(z1, d.sz[v]!);
    }
    this.x0 = x0;
    this.z0 = z0;
    this.nx = Math.max(1, Math.floor((x1 - x0) / CELL_M) + 1) || 1;
    this.nz = Math.max(1, Math.floor((z1 - z0) / CELL_M) + 1) || 1;
    this.shapeOf = new Int32Array(V);
    this.seen = new Uint32Array(V);
    this.start = new Uint32Array(this.nx * this.nz + 1);
    const each = (f: (cell: number, v: number) => void): void => {
      for (let s = 0; s + 1 < d.shapeStart.length; s++) {
        if (!use(s)) continue;
        for (let v = d.shapeStart[s]!; v < d.shapeStart[s + 1]! - 1; v++) {
          this.shapeOf[v] = s;
          this.cells(d.sx[v]!, d.sz[v]!, d.sx[v + 1]!, d.sz[v + 1]!, (c) => f(c, v));
        }
      }
    };
    each((c) => this.start[c + 1]!++);
    for (let c = 0; c < this.nx * this.nz; c++) this.start[c + 1] = this.start[c + 1]! + this.start[c]!;
    this.segs = new Uint32Array(this.start[this.nx * this.nz]!);
    const at = this.start.slice();
    each((c, v) => {
      this.segs[at[c]!] = v;
      at[c] = at[c]! + 1;
    });
  }

  private cells(ax: number, az: number, bx: number, bz: number, f: (cell: number) => void): void {
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - this.x0) / CELL_M));
    const i1 = Math.min(this.nx - 1, Math.floor((Math.max(ax, bx) - this.x0) / CELL_M));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - this.z0) / CELL_M));
    const j1 = Math.min(this.nz - 1, Math.floor((Math.max(az, bz) - this.z0) / CELL_M));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * this.nx + i);
  }

  /** Calls f once for each segment (its first vertex) whose box touches the box. */
  near(x0: number, z0: number, x1: number, z1: number, f: (v: number) => void): void {
    const { sx, sz } = this.d;
    const stamp = ++this.stamp;
    this.cells(x0, z0, x1, z1, (c) => {
      for (let k = this.start[c]!; k < this.start[c + 1]!; k++) {
        const v = this.segs[k]!;
        if (this.seen[v] === stamp) continue;
        this.seen[v] = stamp;
        const ax = sx[v]!;
        const bx = sx[v + 1]!;
        const az = sz[v]!;
        const bz = sz[v + 1]!;
        if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1) continue;
        if (Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
        f(v);
      }
    });
  }
}
