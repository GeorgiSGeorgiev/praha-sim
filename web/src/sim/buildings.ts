// Buildings as bodies in the simulation (user 2026-12-22: "the water stream gets through another
// building"): the outlines and heights of fire.bin in a grid, for lines of sight (a jet of water, a hose)
// and for a vehicle that leaves the carriageway (a fire engine on the walkway). Built once; no
// allocations in the queries.
import type { FireData } from './data/fire';

/** Grid cell (m). */
const CELL = 32;
/** A building of unknown height counts as this high (m). */
const UNKNOWN_M = 10;
/** A line may touch the building it goes to at its very end (share of the line). */
const END = 0.985;

export class Buildings {
  private readonly minX: number;
  private readonly minZ: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly start: Int32Array;
  private readonly list: Int32Array;

  constructor(private readonly d: FireData) {
    const n = d.id.length;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    const box = new Float64Array(4 * n);
    for (let b = 0; b < n; b++) {
      let ax = d.x[b]!;
      let az = d.z[b]!;
      let bx = ax;
      let bz = az;
      for (let v = d.oStart[b]!; v < d.oStart[b + 1]!; v++) {
        const x = d.x[b]! + d.oxz[2 * v]!;
        const z = d.z[b]! + d.oxz[2 * v + 1]!;
        ax = Math.min(ax, x);
        az = Math.min(az, z);
        bx = Math.max(bx, x);
        bz = Math.max(bz, z);
      }
      box.set([ax, az, bx, bz], 4 * b);
      x0 = Math.min(x0, ax);
      z0 = Math.min(z0, az);
      x1 = Math.max(x1, bx);
      z1 = Math.max(z1, bz);
    }
    if (!n) x0 = z0 = x1 = z1 = 0;
    this.minX = x0;
    this.minZ = z0;
    this.cols = Math.floor((x1 - x0) / CELL) + 1;
    this.rows = Math.floor((z1 - z0) / CELL) + 1;
    const count = new Int32Array(this.cols * this.rows + 1);
    const each = (f: (cell: number, b: number) => void): void => {
      for (let b = 0; b < n; b++) {
        const c0 = Math.floor((box[4 * b]! - x0) / CELL);
        const r0 = Math.floor((box[4 * b + 1]! - z0) / CELL);
        const c1 = Math.floor((box[4 * b + 2]! - x0) / CELL);
        const r1 = Math.floor((box[4 * b + 3]! - z0) / CELL);
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) f(r * this.cols + c, b);
      }
    };
    each((cell) => count[cell + 1]!++);
    for (let c = 0; c < count.length - 1; c++) count[c + 1]! += count[c]!;
    this.start = count;
    const fill = count.slice();
    this.list = new Int32Array(count[count.length - 1]!);
    each((cell, b) => {
      this.list[fill[cell]!++] = b;
    });
  }

  /**
   * Whether the way from (ax, ay, az) to (bx, by, bz), rising `arch` m above the straight line in its
   * middle, passes every building (heights above the street). `to` is the building it goes to (-1:
   * none): its own walls stop it too, save at the very end.
   */
  clear(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    arch: number,
    to: number,
  ): boolean {
    const d = this.d;
    const dx = bx - ax;
    const dz = bz - az;
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - this.minX) / CELL));
    const c1 = Math.min(this.cols - 1, Math.floor((Math.max(ax, bx) - this.minX) / CELL));
    const r0 = Math.max(0, Math.floor((Math.min(az, bz) - this.minZ) / CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((Math.max(az, bz) - this.minZ) / CELL));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const cell = r * this.cols + c;
        for (let k = this.start[cell]!; k < this.start[cell + 1]!; k++) {
          const b = this.list[k]!;
          const h = d.height[b]! || UNKNOWN_M;
          const v0 = d.oStart[b]!;
          const v1 = d.oStart[b + 1]!;
          let px = d.x[b]! + d.oxz[2 * v1 - 2]!;
          let pz = d.z[b]! + d.oxz[2 * v1 - 1]!;
          for (let v = v0; v < v1; v++) {
            const qx = d.x[b]! + d.oxz[2 * v]!;
            const qz = d.z[b]! + d.oxz[2 * v + 1]!;
            const ex = qx - px;
            const ez = qz - pz;
            const det = dx * ez - dz * ex;
            if (Math.abs(det) > 1e-9) {
              const t = ((px - ax) * ez - (pz - az) * ex) / det;
              const g = ((px - ax) * dz - (pz - az) * dx) / det;
              if (
                g >= 0 &&
                g <= 1 &&
                t > 0 &&
                t < (b === to ? END : 1) &&
                ay + (by - ay) * t + arch * 4 * t * (1 - t) < h
              )
                return false;
            }
            px = qx;
            pz = qz;
          }
        }
      }
    return true;
  }

  /** Whether (x, z) lies inside a building, or within `margin` m of one. */
  at(x: number, z: number, margin = 0): boolean {
    const d = this.d;
    const c0 = Math.max(0, Math.floor((x - margin - this.minX) / CELL));
    const c1 = Math.min(this.cols - 1, Math.floor((x + margin - this.minX) / CELL));
    const r0 = Math.max(0, Math.floor((z - margin - this.minZ) / CELL));
    const r1 = Math.min(this.rows - 1, Math.floor((z + margin - this.minZ) / CELL));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const cell = r * this.cols + c;
        for (let k = this.start[cell]!; k < this.start[cell + 1]!; k++) {
          const b = this.list[k]!;
          const v1 = d.oStart[b + 1]!;
          let px = d.x[b]! + d.oxz[2 * v1 - 2]!;
          let pz = d.z[b]! + d.oxz[2 * v1 - 1]!;
          let inside = false;
          for (let v = d.oStart[b]!; v < v1; v++) {
            const qx = d.x[b]! + d.oxz[2 * v]!;
            const qz = d.z[b]! + d.oxz[2 * v + 1]!;
            if (pz > z !== qz > z && x < ((qx - px) * (z - pz)) / (qz - pz) + px) inside = !inside;
            if (margin > 0) {
              const ex = qx - px;
              const ez = qz - pz;
              const l2 = ex * ex + ez * ez || 1;
              const f = Math.min(Math.max(((x - px) * ex + (z - pz) * ez) / l2, 0), 1);
              if ((px + ex * f - x) ** 2 + (pz + ez * f - z) ** 2 < margin * margin) return true;
            }
            px = qx;
            pz = qz;
          }
          if (inside) return true;
        }
      }
    return false;
  }
}
