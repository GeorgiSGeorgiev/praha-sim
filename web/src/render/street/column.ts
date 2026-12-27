// A column on its way through the streets (M9 parts 13 A and 14): rows of four, floats and animals between them,
// the marked ends. Where a row is follows from the time alone (core/street-events.ts), as in the simulation, which
// shuts and opens the streets with it.
import type * as THREE from 'three';
import {
  ABREAST,
  columnLength,
  COURSE_STEP_M,
  courseLength,
  FORM_S,
  MARCH_MPS,
  ROW_M,
  rowAt,
  rowsOf,
  type StreetEventDef,
} from '../../core/street-events';
import { clamp01, hash, shownAt } from '../fx/crowd-util';
import { dress, type Dress, type Item, items, RAISE } from './looks';
import { SEAT_M } from './parade-pieces';
import type { Raise, Stage } from './stage';
import { STRIDE } from '../agents/person-pose';

/** The last metres of the way, over which they dissolve. */
const OUT_M = 9;
const LANE_M = 0.85;

export class Column {
  private readonly who: Dress[] = [];
  private readonly items: Item[];
  /** Rows (and lanes) taken by an item. */
  private readonly taken: Uint8Array;
  private readonly rows: number;
  private readonly long: number;
  private readonly length: number;
  private readonly stop: number;
  private readonly x: Float32Array;
  private readonly z: Float32Array;
  private readonly y: Float32Array;
  private readonly half: Float32Array;
  private readonly P = { x: 0, z: 0, y: NaN, h: 0, half: 3 };

  constructor(private readonly d: StreetEventDef) {
    const walkers = d.walkers ?? 0;
    this.rows = rowsOf(walkers);
    this.long = columnLength(walkers);
    const n = d.course!.length / 4;
    this.length = courseLength(n);
    this.x = new Float32Array(this.length + 1);
    this.z = new Float32Array(this.length + 1);
    this.y = new Float32Array(this.length + 1);
    this.half = new Float32Array(this.length + 1);
    this.sample(d.course!, n);
    // (they stop before the fire)
    this.stop = this.length - (d.theme === 'witches' ? 4 : 0);
    for (let i = 0; i < walkers; i++) this.who.push(dress(d.theme, i));
    this.items = items(d.theme, this.rows);
    this.taken = new Uint8Array(walkers);
    for (const it of this.items)
      for (let r = it.row; r < it.row + it.rows; r++)
        for (let c = 0; c < ABREAST; c++) {
          const inner = c === 1 || c === 2;
          const mine =
            it.lane === null ||
            (it.lane === 0 && inner) ||
            (it.lane > 0 && c === 3) ||
            (it.lane < 0 && c === 0);
          if (mine && r * ABREAST + c < walkers && it.piece !== 'streamer') this.taken[r * ABREAST + c] = 1;
        }
  }

  /** The way as a point a metre: round the corners, not through them. */
  private sample(c: readonly (number | null)[], n: number): void {
    const v = (i: number, j: number): number => c[Math.min(Math.max(i, 0), n - 1) * 4 + j] ?? NaN;
    const spline = (k: number, f: number, j: number): number => {
      const [a, b, e, g] = [v(k - 1, j), v(k, j), v(k + 1, j), v(k + 2, j)];
      return b + 0.5 * f * (e - a + f * (2 * a - 5 * b + 4 * e - g + f * (3 * (b - e) + g - a)));
    };
    for (let i = 0; i < this.x.length; i++) {
      const u = Math.min(i / COURSE_STEP_M, n - 1);
      const k = Math.min(Math.floor(u), n - 2);
      const f = u - k;
      this.x[i] = spline(k, f, 0);
      this.z[i] = spline(k, f, 1);
      this.y[i] = v(k, 2) + (v(k + 1, 2) - v(k, 2)) * f;
      this.half[i] = v(k, 3) + (v(k + 1, 3) - v(k, 3)) * f;
    }
  }

  /** The way `s` metres on: where, which way, how wide (one object, filled anew each time). */
  private at(s: number): typeof this.P {
    const last = this.x.length - 1;
    const u = Math.min(Math.max(s, 0), last - 0.001);
    const k = Math.floor(u);
    const f = u - k;
    const P = this.P;
    P.x = this.x[k]! + (this.x[k + 1]! - this.x[k]!) * f;
    P.z = this.z[k]! + (this.z[k + 1]! - this.z[k]!) * f;
    const [a, b] = [Math.max(0, k - 1), Math.min(last, k + 2)];
    P.h = Math.atan2(this.z[b]! - this.z[a]!, this.x[b]! - this.x[a]!);
    P.y = this.y[k]!;
    P.half = this.half[k]!;
    return P;
  }

  /** Whether it can be seen from `eye`. */
  near(eye: THREE.Vector3, t: number, far: number): boolean {
    for (let s = rowAt(t, this.rows - 1, this.long); s <= rowAt(t, 0, this.long) + 20; s += 20) {
      const p = this.at(s);
      if (Math.hypot(p.x - eye.x, p.z - eye.z) < far) return true;
    }
    for (const s of [0, this.length]) {
      const p = this.at(s);
      if (Math.hypot(p.x - eye.x, p.z - eye.z) < far) return true;
    }
    return false;
  }

  private shown(s: number, i: number, t: number, over: number, reduced = false): number {
    if (s >= this.stop) return 0;
    const comes = clamp01((t - (reduced ? 0 : hash(i, 13) * (FORM_S - 8))) / 3);
    return comes * clamp01((this.stop - s) / OUT_M) * clamp01(1 - (over - hash(i, 12) * 6) / 3);
  }

  draw(S: Stage, t: number, over: number, halt: boolean): void {
    const { kit, eye } = S;
    const d0 = this.d;
    const goes = (r: number): boolean => !halt && t > FORM_S + r * 0.35;
    for (let i = 0; i < this.who.length; i++) {
      if (this.taken[i]) continue;
      const r = Math.floor(i / ABREAST);
      const c = i % ABREAST;
      // a little out of line, as people walk
      const s = rowAt(t, r, this.long) + (hash(i, 21) - 0.5) * 0.7;
      const some = this.shown(s, i, t, over);
      if (some <= 0) continue;
      const p = this.at(s);
      const lane = Math.min(LANE_M, Math.max(0.5, (p.half - 0.4) / 1.5));
      const side = (c - 1.5) * lane + (hash(i, 22) - 0.5) * 0.24;
      const x = p.x - Math.sin(p.h) * side;
      const z = p.z + Math.cos(p.h) * side;
      const hi = some * shownAt(Math.hypot(x - eye.x, z - eye.z, eye.y - S.at.y), hash(i, 18));
      if (hi <= 0) continue;
      const y = S.ground(x, z, p.y);
      if (Number.isNaN(y)) continue;
      const d = this.who[i]!;
      const step = goes(r) ? (t * MARCH_MPS * STRIDE + i * 1.7) % (Math.PI * 2) : null;
      kit.person(d, x, y, z, p.h, i, hi, d.pose, step);
      if (d.raise !== RAISE.none) S.raise(d.raise as Raise, x, y, z, p.h, i, hi);
    }
    for (const it of this.items) this.item(S, it, t, over, goes(it.row));
    // the marked beginning and end
    const up = clamp01(t / 4) * clamp01(1 - over / 4);
    for (const [s, color] of [
      [1, 6],
      [this.length - 1, 4],
    ] as const) {
      const p = this.at(s);
      const y = S.ground(p.x, p.z, p.y);
      if (Number.isNaN(y)) continue;
      // (the witches walk to their fire)
      if (d0.theme === 'witches' && s > 1) kit.put('bonfire', p.x, y, p.z, p.h, 0, up);
      else kit.put('gateway', p.x, y, p.z, p.h, color, up, 0, 1, Math.min(p.half + 0.3, 5));
    }
  }

  private item(S: Stage, it: Item, t: number, over: number, walks: boolean): void {
    const mid = it.row + (it.rows - 1) / 2;
    const s = rowAt(t, it.row, this.long) - (mid - it.row) * ROW_M + (it.piece === 'streamer' ? 0.4 : 0);
    const some = this.shown(s, it.row, t, over, true);
    if (some <= 0) return;
    const p = this.at(s);
    const side = (it.lane ?? 0) * 1.35;
    const x = p.x - Math.sin(p.h) * side;
    const z = p.z + Math.cos(p.h) * side;
    const y = S.ground(x, z, p.y);
    if (Number.isNaN(y)) return;
    const hi = some * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z), 0);
    ride(S, it, x, y, z, p.h, hi, walks);
  }
}

/** An item, with its rider when it has one. */
export function ride(
  S: Stage,
  it: Item,
  x: number,
  y: number,
  z: number,
  h: number,
  hi: number,
  walks: boolean,
): void {
  const seat = SEAT_M[it.piece];
  if (seat === undefined) {
    S.kit.put(it.piece, x, y, z, h, it.color, hi);
    return;
  }
  S.kit.beast(it.piece, x, y, z, h, hi, walks ? 5 : 0);
  if (it.rider) S.kit.person(it.rider, x, y + seat - 0.8, z, h, it.row + 5, hi, 1, null);
}
