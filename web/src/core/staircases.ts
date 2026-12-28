// The staircases of the city (staircases.json, pipeline pack/staircases.py): where every tread lies. No three.js here:
// the renderer builds them, film sets walk on them, and the simulation finds the places to sit.

/** Heights are packed as those of the ways, which are drawn this much higher (render/surface.ts ROAD_LIFT). */
export const STAIR_LIFT = 0.25;
export const STAIR = { left: 1, right: 2, middle: 4, ownRail: 8, ownWidth: 16, ownCount: 32 } as const;
const CELL = 50;

/** xz, width, foot, rise, risers (cm from the one before), flags, material, name, where people come to who sit down. */
export type StairRow = [
  number[],
  number,
  number,
  number,
  number[],
  number,
  number,
  string,
  [number, number]?,
];
export interface StairsFile {
  version: number;
  stairs: StairRow[];
}

export class Staircase {
  readonly width: number;
  /** Height of the way at its foot, as drawn, and of each step (m). */
  readonly foot: number;
  readonly rise: number;
  /** How far up the way each riser stands (m). */
  readonly risers: Float64Array;
  /** How far up the way its corners are. */
  readonly cum: Float64Array;
  readonly length: number;
  readonly flags: number;
  readonly material: number;

  constructor(
    readonly row: StairRow,
    readonly xz: number[] = row[0],
  ) {
    [, this.width, , this.rise, , this.flags, this.material] = row;
    this.foot = row[2] + STAIR_LIFT;
    let s = 0;
    this.risers = Float64Array.from(row[4], (d) => (s += d / 100));
    this.cum = new Float64Array(xz.length / 2);
    for (let k = 1; k < this.cum.length; k++)
      this.cum[k] =
        this.cum[k - 1]! + Math.hypot(xz[2 * k]! - xz[2 * k - 2]!, xz[2 * k + 1]! - xz[2 * k - 1]!);
    this.length = this.cum[this.cum.length - 1]!;
  }

  /** The leg of the way s lies on. */
  leg(s: number): number {
    let k = 1;
    while (k < this.cum.length - 1 && this.cum[k]! < s) k++;
    return k;
  }

  /** x, z, and the bearing up the way, at s metres and v metres to the right of its middle. */
  at(s: number, v = 0): [number, number, number] {
    const { xz, cum } = this;
    const k = this.leg(s);
    const [ax, az, bx, bz] = [xz[2 * k - 2]!, xz[2 * k - 1]!, xz[2 * k]!, xz[2 * k + 1]!];
    const l = Math.max(cum[k]! - cum[k - 1]!, 1e-6);
    const [c, d] = [(bx - ax) / l, (bz - az) / l];
    const t = s - cum[k - 1]!;
    return [ax + c * t - d * v, az + d * t + c * v, Math.atan2(d, c)];
  }

  /** How many steps are below s. */
  steps(s: number): number {
    let [a, b] = [0, this.risers.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.risers[m]! <= s) a = m + 1;
      else b = m;
    }
    return a;
  }

  /** The height of the tread at s. */
  tread(s: number): number {
    return this.foot + this.steps(s) * this.rise;
  }
}

export class Staircases {
  readonly all: Staircase[];
  private readonly cells = new Map<number, number[]>();

  constructor(f: StairsFile) {
    this.all = f.stairs.map((r) => new Staircase(r));
    this.all.forEach((q, i) => {
      const seen = new Set<number>();
      const n = Math.ceil(q.length / 5) + 1;
      for (let k = 0; k <= n; k++)
        for (const v of [-q.width / 2, 0, q.width / 2]) {
          const [x, z] = q.at((q.length * k) / n, v);
          seen.add(key(x, z));
        }
      for (const c of seen) this.cells.set(c, [...(this.cells.get(c) ?? []), i]);
    });
  }

  /** The height of the tread at (x, z), or NaN beside every staircase. */
  heightAt(x: number, z: number): number {
    let best = NaN;
    for (const i of this.cells.get(key(x, z)) ?? []) {
      const q = this.all[i]!;
      const { xz, cum } = q;
      for (let k = 1; k < cum.length; k++) {
        const [ax, az] = [xz[2 * k - 2]!, xz[2 * k - 1]!];
        const l = cum[k]! - cum[k - 1]!;
        if (l < 1e-6) continue;
        const [c, d] = [(xz[2 * k]! - ax) / l, (xz[2 * k + 1]! - az) / l];
        const t = (x - ax) * c + (z - az) * d;
        const v = -(x - ax) * d + (z - az) * c;
        if (t < -0.01 || t > l + 0.01 || Math.abs(v) > q.width / 2) continue;
        const y = q.tread(cum[k - 1]! + t);
        if (!(best >= y)) best = y;
      }
    }
    return best;
  }
}

const key = (x: number, z: number): number =>
  (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;
