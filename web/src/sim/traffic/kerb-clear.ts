// What stands beside the kerbs (kerbs.json, pack/kerbs.py): house walls, garden walls and tree trunks. No car
// parks in one (user 2026-12-24: cars stood inside a church and inside trees).

/** kerbs.json (scene decimetres): walls [x, z, then the steps to the next point …], trees x, z, …. */
export interface KerbsFile {
  version: 1;
  walls: number[][];
  trees: number[];
}

const CELL_M = 8;
/** Half a parked car or van, with room to open a door or squeeze by (m). */
const HALF_LEN = 2.6;
const HALF_WID = 1.05;
const TRUNK_R = 0.3;
const REACH_M = HALF_LEN + 0.5;

export class KerbThings {
  /** Per thing x0, z0, x1, z1 (a trunk: a point). */
  private readonly v: Float32Array;
  private readonly cells = new Map<number, number[]>();

  constructor(file: KerbsFile) {
    const rows: number[] = [];
    for (const W of file.walls) {
      let [x, z] = [W[0]! / 10, W[1]! / 10];
      for (let k = 2; k + 1 < W.length; k += 2) {
        const [a, b] = [x + W[k]! / 10, z + W[k + 1]! / 10];
        rows.push(x, z, a, b);
        [x, z] = [a, b];
      }
    }
    for (let k = 0; k + 1 < file.trees.length; k += 2) {
      const [x, z] = [file.trees[k]! / 10, file.trees[k + 1]! / 10];
      rows.push(x, z, x, z);
    }
    this.v = Float32Array.from(rows);
    const at = (c: number): number => Math.floor(c / CELL_M);
    for (let o = 0; o < rows.length; o += 4) {
      const [x0, z0, x1, z1] = [rows[o]!, rows[o + 1]!, rows[o + 2]!, rows[o + 3]!];
      for (let j = at(Math.min(z0, z1) - REACH_M); j <= at(Math.max(z0, z1) + REACH_M); j++)
        for (let i = at(Math.min(x0, x1) - REACH_M); i <= at(Math.max(x0, x1) + REACH_M); i++) {
          const key = this.key(i, j);
          const list = this.cells.get(key);
          if (list) list.push(o);
          else this.cells.set(key, [o]);
        }
    }
  }

  private key(i: number, j: number): number {
    return (i + 32768) * 65536 + (j + 32768);
  }

  /** A car parked with its middle at (x, z), facing h, stands in one of them. */
  hits(x: number, z: number, h: number): boolean {
    const list = this.cells.get(this.key(Math.floor(x / CELL_M), Math.floor(z / CELL_M)));
    if (!list) return false;
    const [c, s] = [Math.cos(h), Math.sin(h)];
    const v = this.v;
    for (const o of list) {
      const ax = v[o]! - x;
      const az = v[o + 1]! - z;
      const bx = v[o + 2]! - x;
      const bz = v[o + 3]! - z;
      const trunk = ax === bx && az === bz ? TRUNK_R : 0;
      if (crosses(ax * c + az * s, az * c - ax * s, bx * c + bz * s, bz * c - bx * s, HALF_LEN + trunk, HALF_WID + trunk)) return true; // prettier-ignore
    }
    return false;
  }
}

/** The segment a → b meets the box of half sizes L, W round the origin. */
function crosses(ax: number, az: number, bx: number, bz: number, L: number, W: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, d: number, half: number): boolean => {
    if (Math.abs(d) < 1e-9) return Math.abs(p) <= half;
    const [u, w] = [(-half - p) / d, (half - p) / d];
    t0 = Math.max(t0, Math.min(u, w));
    t1 = Math.min(t1, Math.max(u, w));
    return t0 <= t1;
  };
  return clip(ax, bx - ax, L) && clip(az, bz - az, W);
}
