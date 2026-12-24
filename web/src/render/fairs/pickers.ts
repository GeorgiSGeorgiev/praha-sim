// Grape pickers at work in the rows of a vineyard (user 2026-12-24: a harvest festival with people harvesting).
// Along the rows nearest the festival they stand on both sides of the vines, pick a plant clean and go on to the
// next, to and fro; others carry the grapes down the free rows in a hod to the tubs at their ends. The numbers
// and paces are estimates. No three.js here: harvest.ts draws them.
import { hash } from '../fx/crowd-util';

/** Vineyards this near the festival (m), and rows of at least this length. */
const REACH_M = 420;
const LONG_M = 9;
/** Rows worked and rows carried along. */
const PICKED = 26;
const CARRIED = 9;
const PER_ROW = 3;
/** A picker stands this far from the vines; from plant to plant. */
const BESIDE_M = 0.62;
const PLANT_M = 1.15;
/** A carrier walks midway between two rows (pipeline content/greens.py ROW_M / 2). */
const LANE_M = 0.95;
const V_PICK = 0.6;
const V_CARRY = 1.05;
const FADE_S = 1.2;
const END_M = 0.7;

export class Pickers {
  readonly n: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly h: Float32Array;
  readonly on: Float32Array;
  /** 1 while walking, 0 at work. */
  readonly walks: Uint8Array;
  readonly carries: Uint8Array;
  /** Crates and tubs of grapes: x, z, bearing, 0 crate or 1 tub. */
  readonly things: number[] = [];
  /** Per person: the row's start and direction, its length; where they are along it, and where they go. */
  private readonly rows: Float32Array;
  private readonly s: Float32Array;
  private readonly to: Float32Array;
  private readonly timer: Float32Array;
  private readonly way: Int8Array;
  private readonly side: Float32Array;

  constructor(vines: readonly (readonly number[])[], x: number, z: number) {
    const near = vines
      .map((r) => ({
        r,
        d: Math.hypot((r[0]! + r[2]!) / 2 - x, (r[1]! + r[3]!) / 2 - z),
        l: Math.hypot(r[2]! - r[0]!, r[3]! - r[1]!),
      })) // prettier-ignore
      .filter((q) => q.d < REACH_M && q.l >= LONG_M)
      .sort((a, b) => a.d - b.d);
    // every third row is left free for the carriers
    const picked = near.filter((_, k) => k % 3 !== 2).slice(0, PICKED);
    const carried = near.filter((_, k) => k % 3 === 2).slice(0, CARRIED);
    this.n = picked.length * PER_ROW + carried.length;
    const F = (): Float32Array => new Float32Array(this.n);
    [this.x, this.z, this.h, this.on, this.s, this.to, this.timer, this.side] = [F(), F(), F(), F(), F(), F(), F(), F()]; // prettier-ignore
    this.walks = new Uint8Array(this.n);
    this.carries = new Uint8Array(this.n);
    this.way = new Int8Array(this.n);
    this.rows = new Float32Array(this.n * 5);
    let i = 0;
    const put = (r: readonly number[], l: number, at: number, side: number): void => {
      this.rows.set([r[0]!, r[1]!, (r[2]! - r[0]!) / l, (r[3]! - r[1]!) / l, l], i * 5);
      this.s[i] = this.to[i] = Math.min(l - END_M, Math.max(END_M, at));
      this.side[i] = side;
      this.way[i] = hash(i, 71) < 0.5 ? 1 : -1;
      this.timer[i] = 9 * hash(i, 72);
      this.place(i);
      i++;
    };
    picked.forEach(({ r, l }, k) => {
      for (let q = 0; q < PER_ROW; q++)
        put(r, l, (l * (q + 0.3 + 0.5 * hash(k * 7 + q, 73))) / PER_ROW, q % 2 ? -BESIDE_M : BESIDE_M);
      const a = Math.atan2(r[3]! - r[1]!, r[2]! - r[0]!);
      for (let q = 0; q < 2; q++) {
        const t = (0.2 + 0.6 * hash(k * 7 + q, 74)) * l;
        const [ux, uz] = [(r[2]! - r[0]!) / l, (r[3]! - r[1]!) / l];
        const v = q ? 0.68 : -0.68;
        this.things.push(r[0]! + ux * t - uz * v, r[1]! + uz * t + ux * v, a + 0.3 * (hash(k, 75) - 0.5), 0);
      }
    });
    carried.forEach(({ r, l }, k) => {
      this.carries[i] = 1;
      put(r, l, l * hash(k, 76), LANE_M);
      this.timer[i - 1] = 0;
      // the tub stands at the end of the row, in line with it: off the path that runs by
      const [ux, uz] = [(r[2]! - r[0]!) / l, (r[3]! - r[1]!) / l];
      this.things.push(r[2]! + ux * 0.1, r[3]! + uz * 0.1, Math.atan2(uz, ux), 1);
    });
  }

  private place(i: number): void {
    const R = this.rows;
    const o = i * 5;
    const [ux, uz] = [R[o + 2]!, R[o + 3]!];
    const v = this.side[i]!;
    this.x[i] = R[o]! + ux * this.s[i]! - uz * v;
    this.z[i] = R[o + 1]! + uz * this.s[i]! + ux * v;
  }

  /** `dt`: real seconds; `pace`: seconds they live; `work`: the harvest is on. `see(i)`: near enough to draw. */
  step(dt: number, pace: number, work: boolean, see: (x: number, z: number, was: boolean) => boolean): void {
    for (let i = 0; i < this.n; i++) {
      const o = this.on[i]!;
      const here = work && see(this.x[i]!, this.z[i]!, o > 0);
      this.on[i] = here ? Math.min(1, o + dt / FADE_S) : Math.max(0, o - dt / FADE_S);
      if (pace > 0 && this.on[i]! > 0) this.go(i, Math.min(pace, 0.25));
    }
  }

  private go(i: number, dt: number): void {
    const R = this.rows;
    const o = i * 5;
    const along = Math.atan2(R[o + 3]!, R[o + 2]!);
    const l = R[o + 4]!;
    const carry = this.carries[i] === 1;
    const d = this.to[i]! - this.s[i]!;
    let face: number;
    if (Math.abs(d) > 0.02) {
      const step = Math.sign(d) * Math.min(Math.abs(d), (carry ? V_CARRY : V_PICK) * dt);
      this.s[i]! += step;
      this.walks[i] = 1;
      this.place(i);
      face = d > 0 ? along : along + Math.PI;
    } else {
      this.walks[i] = 0;
      // to the vines; a carrier to the tub at the end, or to the pickers of the next row
      face = carry && this.way[i]! > 0 ? along : along + (this.side[i]! > 0 ? -Math.PI / 2 : Math.PI / 2);
      this.timer[i]! -= dt;
      if (this.timer[i]! <= 0) this.next(i, l, carry);
    }
    const a = face - this.h[i]!;
    this.h[i]! += (a - 2 * Math.PI * Math.round(a / (2 * Math.PI))) * Math.min(1, dt * 4);
  }

  private next(i: number, l: number, carry: boolean): void {
    const u = hash(i * 13 + Math.floor(this.s[i]! * 10), 77);
    if (carry) {
      // full: to the end with the tub; empty: back up to somewhere along the row
      this.way[i] = this.way[i]! > 0 ? -1 : 1;
      this.to[i] = this.way[i]! > 0 ? l - 0.4 : END_M + u * (l * 0.7 - END_M);
      this.timer[i] = this.way[i]! > 0 ? 4 + 3 * u : 8 + 8 * u;
      return;
    }
    let to = this.s[i]! + this.way[i]! * PLANT_M;
    if (to > l - END_M || to < END_M) {
      this.way[i] = -this.way[i]! as 1 | -1;
      to = this.s[i]! + this.way[i]! * PLANT_M;
    }
    this.to[i] = Math.min(l - END_M, Math.max(END_M, to));
    this.timer[i] = 7 + 9 * u;
  }
}
