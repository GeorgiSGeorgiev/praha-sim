// What nobody walks through: walls, retaining walls, bridge parapets and the water's edge (solids.json,
// pack/solids.py), and
// the stalls, tables, trees and stages of the markets on the days they stand (fairs.json). Each is a line
// with a thickness; people are held off it, and slide along it round its end.
import { fairAt, type Fair, type FairState } from '../../core/fairs';

/** solids.json: per line [half thickness cm, 1 on the ground (2: the water's edge, land on the left), x, z, height (dm), then the steps to the next]. */
export interface SolidsFile {
  version: 1;
  lines: number[][];
}

const CELL_M = 10;
/** Room round a line within which a cell knows of it: the widest person and a step (m). */
const REACH_M = 1.2;
/** ... and this far out on the water (m): back to the land from there. */
const WATER_M = 3;
const WATER = 2;
/** A bridge walker meets only what stands within this of their height (m). */
const LEVEL_M = 2.5;
/** Rows of a solid: x0, z0, x1, z1, half thickness, height. */
const ROW = 6;

/** The lines (x0, z0, x1, z1, half thickness) that stand for the things of a fair. */
export function fairSolids(f: Fair): number[] {
  const out: number[] = [];
  /** A line across the way `a`, `ahead` metres before (x, z). */
  const bar = (x: number, z: number, a: number, ahead: number, half: number, r: number): void => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [mx, mz] = [x + c * ahead, z + s * ahead];
    out.push(mx + s * half, mz - c * half, mx - s * half, mz + c * half, r);
  };
  const S = f.stalls ?? [];
  for (let k = 0; k < S.length; k += 3) {
    bar(S[k]!, S[k + 1]!, S[k + 2]!, 0, 0.75, 1.1);
    // with the customers at the counter
    const [c, s] = [Math.cos(S[k + 2]!), Math.sin(S[k + 2]!)];
    out.push(S[k]! + 0.2 * c, S[k + 1]! + 0.2 * s, S[k]! + 0.9 * c, S[k + 1]! + 0.9 * s, 1.3);
  }
  const T = f.tables ?? [];
  for (let k = 0; k < T.length; k += 3) bar(T[k]!, T[k + 1]!, T[k + 2]! + Math.PI / 2, 0, 0.3, 0.85);
  if (f.tree) out.push(f.tree[0], f.tree[1], f.tree[0], f.tree[1], Math.max(0.24 * f.tree[2], 0.6));
  for (const [x, z] of f.stage ?? []) out.push(x, z, x, z, 4.4);
  for (const [x, z] of f.tops ?? []) out.push(x, z, x, z, 12.5);
  return out;
}

export class Solids {
  n: number;
  private v: Float32Array;
  /** 1: people on the ground meet it. */
  private ground: Uint8Array;
  /** 1 + the fair it belongs to; 0: always there. */
  private of: Uint16Array;
  /** Per fair (1 on): its things stand there now. */
  private readonly up: Uint8Array;
  private readonly st: FairState = { stands: false, open: false, since: 0, left: 0 };
  private x0 = Infinity;
  private z0 = Infinity;
  private nx = 0;
  private nz = 0;
  private start = new Uint32Array(1);
  private items = new Uint32Array(0);
  /** The place `push` worked out, and whether anything was in the way; the way out of the last one met. */
  x = 0;
  z = 0;
  hit = false;
  nX = 0;
  nZ = 0;

  constructor(
    file: SolidsFile | null,
    private readonly fairs: readonly Fair[] = [],
  ) {
    const rows: number[] = [];
    const own: number[] = [];
    const low: number[] = [];
    for (const L of file?.lines ?? []) {
      let [x, z, y] = [L[2]! / 10, L[3]! / 10, L[4]! / 10];
      for (let k = 5; k + 2 < L.length; k += 3) {
        const [a, b, c] = [x + L[k]! / 10, z + L[k + 1]! / 10, y + L[k + 2]! / 10];
        rows.push(x, z, a, b, L[0]! / 100, (y + c) / 2);
        own.push(0);
        low.push(L[1]!);
        [x, z, y] = [a, b, c];
      }
    }
    fairs.forEach((f, k) => {
      const F = fairSolids(f);
      for (let q = 0; q < F.length; q += 5) {
        rows.push(F[q]!, F[q + 1]!, F[q + 2]!, F[q + 3]!, F[q + 4]!, NaN);
        own.push(k + 1);
        low.push(1);
      }
    });
    this.n = own.length;
    this.v = Float32Array.from(rows);
    this.of = Uint16Array.from(own);
    this.ground = Uint8Array.from(low);
    this.up = new Uint8Array(fairs.length + 1).fill(0);
    this.up[0] = 1;
    this.index();
  }

  /** How many there are without the posts. */
  private walls = -1;
  /** Posts set up while the city runs (the traffic lights, sim/lights.ts): x, z and height (NaN: on the ground) of each. */
  setPosts(x: ArrayLike<number>, z: ArrayLike<number>, y: ArrayLike<number>, r: number): void {
    if (this.walls < 0) this.walls = this.n;
    const n0 = this.walls;
    this.n = n0 + x.length;
    const v = new Float32Array(this.n * ROW);
    v.set(this.v.subarray(0, n0 * ROW));
    const of = new Uint16Array(this.n);
    of.set(this.of.subarray(0, n0));
    const ground = new Uint8Array(this.n);
    ground.set(this.ground.subarray(0, n0));
    for (let k = 0; k < x.length; k++) {
      v.set([x[k]!, z[k]!, x[k]!, z[k]!, r, y[k]!], (n0 + k) * ROW);
      ground[n0 + k] = Number.isNaN(y[k]!) ? 1 : 0;
    }
    [this.v, this.of, this.ground] = [v, of, ground];
    this.index();
  }

  private index(): void {
    const { v, n } = this;
    this.x0 = this.z0 = Infinity;
    let [x1, z1] = [-Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      const o = i * ROW;
      const r = v[o + 4]! + (this.ground[i] === WATER ? WATER_M : REACH_M);
      this.x0 = Math.min(this.x0, v[o]! - r, v[o + 2]! - r);
      this.z0 = Math.min(this.z0, v[o + 1]! - r, v[o + 3]! - r);
      x1 = Math.max(x1, v[o]! + r, v[o + 2]! + r);
      z1 = Math.max(z1, v[o + 1]! + r, v[o + 3]! + r);
    }
    if (!n) return;
    this.nx = Math.floor((x1 - this.x0) / CELL_M) + 1;
    this.nz = Math.floor((z1 - this.z0) / CELL_M) + 1;
    const at: number[] = [];
    const who: number[] = [];
    for (let i = 0; i < n; i++) {
      const o = i * ROW;
      const r = v[o + 4]! + (this.ground[i] === WATER ? WATER_M : REACH_M);
      const cx = (x: number): number => Math.floor((x - this.x0) / CELL_M);
      const cz = (z: number): number => Math.floor((z - this.z0) / CELL_M);
      for (let b = cz(Math.min(v[o + 1]!, v[o + 3]!) - r); b <= cz(Math.max(v[o + 1]!, v[o + 3]!) + r); b++)
        for (let a = cx(Math.min(v[o]!, v[o + 2]!) - r); a <= cx(Math.max(v[o]!, v[o + 2]!) + r); a++) {
          // (a long slanting wall is not in every cell of its box)
          const mx = this.x0 + (a + 0.5) * CELL_M;
          const mz = this.z0 + (b + 0.5) * CELL_M;
          if (this.nearest(i, mx, mz) > r + CELL_M * 0.71) continue;
          at.push(b * this.nx + a);
          who.push(i);
        }
    }
    this.start = new Uint32Array(this.nx * this.nz + 1);
    for (const c of at) this.start[c + 1]!++;
    for (let c = 0; c < this.nx * this.nz; c++) this.start[c + 1]! += this.start[c]!;
    const next = this.start.slice();
    this.items = new Uint32Array(at.length);
    at.forEach((c, k) => (this.items[next[c]!++] = who[k]!));
  }

  /** Which fairs stand now. */
  setTime(epochMs: number, fast = false): void {
    this.fairs.forEach((f, k) => (this.up[k + 1] = fairAt(f, epochMs, this.st, fast).stands ? 1 : 0));
  }

  private qx = 0;
  private qz = 0;
  /** Distance from (x, z) to the middle line of solid i; its nearest point is left in qx, qz. */
  private nearest(i: number, x: number, z: number): number {
    const v = this.v;
    const o = i * ROW;
    const ax = v[o]!;
    const az = v[o + 1]!;
    const dx = v[o + 2]! - ax;
    const dz = v[o + 3]! - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 1e-9 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    this.qx = ax + t * dx;
    this.qz = az + t * dz;
    const ex = x - this.qx;
    const ez = z - this.qz;
    return Math.sqrt(ex * ex + ez * ez);
  }

  private cell(x: number, z: number): number {
    const a = Math.floor((x - this.x0) / CELL_M);
    const b = Math.floor((z - this.z0) / CELL_M);
    return a < 0 || b < 0 || a >= this.nx || b >= this.nz ? -1 : b * this.nx + a;
  }

  /** `y`: the height of someone on a bridge, NaN on the ground. */
  private meets(i: number, y: number): boolean {
    if (!this.up[this.of[i]!]) return false;
    return y === y ? Math.abs(this.v[i * ROW + 5]! - y) < LEVEL_M : this.ground[i]! > 0;
  }

  /**
   * Someone `body` metres wide each way steps from (ox, oz) to (x, z): the place they come to is left in
   * this.x, this.z, on the side of every solid they came from.
   */
  push(ox: number, oz: number, x: number, z: number, body: number, y: number): boolean {
    this.x = x;
    this.z = z;
    this.hit = false;
    const c = this.cell(x, z);
    if (c < 0) return false;
    const from = this.start[c]!;
    const to = this.start[c + 1]!;
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      for (let k = from; k < to; k++) {
        const i = this.items[k]!;
        if (!this.meets(i, y)) continue;
        const R = this.v[i * ROW + 4]! + body;
        const d = this.nearest(i, this.x, this.z);
        if (this.ground[i] === WATER) {
          this.ashore(i, d, R);
          moved ||= this.wet;
          continue;
        }
        if (d >= R) continue;
        const { qx, qz } = this;
        let nx = this.x - qx;
        let nz = this.z - qz;
        // the side they came from
        const d0 = this.nearest(i, ox, oz);
        const mx = ox - this.qx;
        const mz = oz - this.qz;
        let l = d;
        if (d0 > 1e-3 && nx * mx + nz * mz <= 0) {
          nx = mx;
          nz = mz;
          l = d0;
        }
        if (l < 1e-3) {
          nx = 1;
          nz = 0;
          l = 1;
        }
        this.nX = nx / l;
        this.nZ = nz / l;
        this.x = qx + this.nX * R;
        this.z = qz + this.nZ * R;
        this.hit = moved = true;
      }
      if (!moved) break;
    }
    return this.hit;
  }

  private wet = false;
  /** The water's edge: land lies on the left of its line, and that is where people are put. */
  private ashore(i: number, d: number, R: number): void {
    this.wet = false;
    if (d >= WATER_M) return;
    const o = i * ROW;
    const dx = this.v[o + 2]! - this.v[o]!;
    const dz = this.v[o + 3]! - this.v[o + 1]!;
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) return;
    const [lx, lz] = [-dz / l, dx / l];
    const ex = this.x - this.qx;
    const ez = this.z - this.qz;
    const land = ex * lx + ez * lz;
    if (land >= 0 && d >= R) return;
    // round a corner of the bank: straight away from it; else square to the line
    const round = land > 0 && d > 1e-3;
    this.nX = round ? ex / d : lx;
    this.nZ = round ? ez / d : lz;
    // (beyond the end of the line another line is nearer)
    if (land < 0 && Math.abs(ex * dx + ez * dz) > 0.05 * l) return;
    this.x = this.qx + this.nX * (R + 1e-3);
    this.z = this.qz + this.nZ * (R + 1e-3);
    this.hit = this.wet = true;
  }

  /** The straight way between two near points crosses a solid's middle line, or ends inside one. */
  between(ax: number, az: number, bx: number, bz: number, y: number): boolean {
    const c = this.cell(bx, bz);
    if (c < 0) return false;
    for (let k = this.start[c]!; k < this.start[c + 1]!; k++) {
      const i = this.items[k]!;
      if (this.ground[i] === WATER || !this.meets(i, y)) continue;
      const o = i * ROW;
      if (this.nearest(i, bx, bz) < this.v[o + 4]!) return true;
      const [px, pz, qx, qz] = [this.v[o]!, this.v[o + 1]!, this.v[o + 2]!, this.v[o + 3]!];
      const s = (x: number, z: number): number => (qx - px) * (z - pz) - (qz - pz) * (x - px);
      const t = (x: number, z: number): number => (bx - ax) * (z - az) - (bz - az) * (x - ax);
      if (s(ax, az) * s(bx, bz) < 0 && t(px, pz) * t(qx, qz) < 0) return true;
    }
    return false;
  }

  /** How deep (m) a point stands inside the solids there (0: clear); for checks. */
  depth(x: number, z: number, y = NaN, permanent = false): number {
    const c = this.cell(x, z);
    let most = 0;
    if (c >= 0)
      for (let k = this.start[c]!; k < this.start[c + 1]!; k++) {
        const i = this.items[k]!;
        if (!this.meets(i, y) || (permanent && this.of[i])) continue;
        const d = this.nearest(i, x, z);
        most = Math.max(most, this.v[i * ROW + 4]! - d);
      }
    return most;
  }
}
