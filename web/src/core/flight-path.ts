// The way of a flyover (M9 part 9), without three.js: a smooth closed curve through the points of the route, and a height
// along it that is over everything below by construction. For each step of the way the least height is taken from
// the roofs around it; that profile gets slopes a slow flight can take, and is averaged only after each value has been
// raised to the highest near it, so no average is ever lower than what stands there.
import { glide, type RoofAt } from './chase';
import type { Scene, WayPoint } from './flight-route';

/** Steps along the way (m). */
export const STEP = 4;
/** Air over the highest thing within SIDE_M of the way (m). */
export const AIR = 14;
const SIDE_M = 10;
/** The steepest climb (m a metre), and how far ahead a tower is seen coming (steps). */
const SLOPE = 0.24;
const FAR = 110;
/** Half the length of the average (steps); it is taken twice. */
const SOFT = 12;
const RING: readonly (readonly [number, number])[] = [
  [0, 0],
  ...[0.5, 1].flatMap((r) =>
    Array.from({ length: 8 }, (_, k) => {
      const a = ((k + r) * Math.PI) / 4;
      return [SIDE_M * r * Math.cos(a), SIDE_M * r * Math.sin(a)] as const;
    }),
  ),
];
/** Turning of the gaze: to the side and up or down (rad/s, rad/s²). */
export const GAZE = { v: 0.2, a: 0.09, up: 0.07 } as const;
/** A sight is looked at from this far to this near (m), and this far off the way ahead (rad). */
const SEEN = [820, 110] as const;
const ASIDE = 1.15;

const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** The highest thing near (x, z), with air over it. */
export function leastHeight(roof: RoofAt, x: number, z: number): number {
  let y = -Infinity;
  for (const [dx, dz] of RING) y = Math.max(y, roof(x + dx, z + dz));
  return y + AIR;
}

/** A closed curve through the points (centripetal Catmull-Rom), in steps of equal length: x, z, wished height. */
export function sample(points: readonly WayPoint[]): Float64Array {
  const n = points.length;
  const fine: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p = [points[(i + n - 1) % n]!, points[i]!, points[(i + 1) % n]!, points[(i + 2) % n]!];
    const t = [0, 0, 0, 0];
    for (let k = 1; k < 4; k++)
      t[k] = t[k - 1]! + Math.sqrt(Math.hypot(p[k]![0] - p[k - 1]![0], p[k]![1] - p[k - 1]![1]));
    for (let j = 0; j < 160; j++) {
      const u = t[1]! + ((t[2]! - t[1]!) * j) / 160;
      const at = (d: number): number => {
        const m = (a: number, b: number, i0: number, i1: number): number =>
          (a * (t[i1]! - u) + b * (u - t[i0]!)) / (t[i1]! - t[i0]!);
        const [a1, a2, a3] = [0, 1, 2].map((k) => m(p[k]![d]!, p[k + 1]![d]!, k, k + 1)) as [number, number, number]; // prettier-ignore
        return m(m(a1, a2, 0, 2), m(a2, a3, 1, 3), 1, 2);
      };
      fine.push([at(0), at(1), at(2)]);
    }
  }
  fine.push(fine[0]!);
  let len = 0;
  for (let i = 1; i < fine.length; i++) len += Math.hypot(fine[i]![0] - fine[i - 1]![0], fine[i]![1] - fine[i - 1]![1]); // prettier-ignore
  const count = Math.round(len / STEP);
  const out = new Float64Array(3 * count);
  let [i, gone] = [1, 0];
  for (let k = 0; k < count; k++) {
    const s = (k * len) / count;
    for (;;) {
      const l = Math.hypot(fine[i]![0] - fine[i - 1]![0], fine[i]![1] - fine[i - 1]![1]);
      if (gone + l >= s || i + 1 >= fine.length) {
        const u = clamp((s - gone) / (l || 1), 0, 1);
        for (let d = 0; d < 3; d++) out[3 * k + d] = fine[i - 1]![d]! + (fine[i]![d]! - fine[i - 1]![d]!) * u;
        break;
      }
      gone += l;
      i++;
    }
  }
  return out;
}

/** The closed way with its heights, worked out as far ahead as needed. */
export class FlightPath {
  readonly n: number;
  private readonly p: Float64Array;
  /** The least height at each step, and the height flown (NaN: not known yet). */
  private readonly least: Float64Array;
  private readonly high: Float64Array;
  private readonly slope: Float64Array;

  constructor(
    points: readonly WayPoint[],
    private readonly roof: RoofAt,
    private readonly ground: RoofAt,
  ) {
    this.p = sample(points);
    this.n = this.p.length / 3;
    this.least = new Float64Array(this.n).fill(NaN);
    this.high = new Float64Array(this.n).fill(NaN);
    this.slope = new Float64Array(this.n).fill(NaN);
  }

  /** Its length (m). */
  get length(): number {
    return this.n * STEP;
  }

  /** Forgets the heights: the city around has changed or is drawn in more detail. */
  forget(): void {
    this.least.fill(NaN);
    this.slope.fill(NaN);
    this.high.fill(NaN);
  }

  private at(i: number): number {
    return ((i % this.n) + this.n) % this.n;
  }

  private leastAt(i: number): number {
    const k = this.at(i);
    if (Number.isNaN(this.least[k]!)) {
      const [x, z] = [this.p[3 * k]!, this.p[3 * k + 1]!];
      this.least[k] = Math.max(leastHeight(this.roof, x, z), this.ground(x, z) + this.p[3 * k + 2]!);
    }
    return this.least[k]!;
  }

  /** With slopes that can be flown, and the highest near it. */
  private slopeAt(i: number): number {
    const k = this.at(i);
    if (Number.isNaN(this.slope[k]!)) {
      let y = -Infinity;
      for (let d = -FAR; d <= FAR; d++) {
        const flat = Math.max(0, Math.abs(d) - 2 * SOFT) * STEP;
        y = Math.max(y, this.leastAt(i + d) - SLOPE * flat);
      }
      this.slope[k] = y;
    }
    return this.slope[k]!;
  }

  private highAt(i: number): number {
    const k = this.at(i);
    if (Number.isNaN(this.high[k]!)) {
      // (two averages of equal length make a triangle)
      let y = 0;
      let w = 0;
      for (let d = -2 * SOFT; d <= 2 * SOFT; d++) {
        const c = 2 * SOFT + 1 - Math.abs(d);
        y += c * this.slopeAt(i + d);
        w += c;
      }
      this.high[k] = y / w;
    }
    return this.high[k]!;
  }

  /** Where the way is s metres from its begin; smooth between the steps. */
  point(s: number, out: [number, number, number]): [number, number, number] {
    const u = s / STEP;
    const i = Math.floor(u);
    const f = u - i;
    const w = [(1 - f) ** 2 / 2, 0.5 + f * (1 - f), (f * f) / 2];
    out[0] = out[1] = out[2] = 0;
    for (let k = 0; k < 3; k++) {
      const j = this.at(i + k);
      out[0] += w[k]! * this.p[3 * j]!;
      out[1] += w[k]! * this.highAt(i + k);
      out[2] += w[k]! * this.p[3 * j + 1]!;
    }
    return out;
  }

  /** How far along the way the place nearest to (x, z) is (m). */
  nearest(x: number, z: number): number {
    let [best, at] = [Infinity, 0];
    for (let k = 0; k < this.n; k++) {
      const d = (this.p[3 * k]! - x) ** 2 + (this.p[3 * k + 1]! - z) ** 2;
      if (d < best) [best, at] = [d, k];
    }
    return at * STEP;
  }
}

/** The camera on its way: goes on evenly and turns slowly to the sights beside it. */
export class Flight {
  readonly pos: [number, number, number] = [0, 0, 0];
  yaw: number;
  pitch = -0.2;
  private vy = 0;
  private vp = 0;
  private sight = -1;
  private readonly q: [number, number, number] = [0, 0, 0];

  constructor(
    private readonly path: FlightPath,
    private readonly sights: readonly (readonly [number, number])[],
    private readonly roof: RoofAt,
    private readonly ground: RoofAt,
    public s: number,
    private readonly speed: number,
  ) {
    path.point(s, this.pos);
    this.yaw = this.tangent();
    this.pitch = this.wish()[1];
    this.yaw += clamp(wrap(this.wish()[0] - this.yaw), -0.6, 0.6);
  }

  private tangent(): number {
    const q = this.path.point(this.s + 45, this.q);
    return Math.atan2(q[2] - this.pos[2], q[0] - this.pos[0]);
  }

  /** How it would look at sight k: how far away, how far off the way, its direction. */
  private to(k: number, t: number): [number, number, number] {
    const [dx, dz] = [this.sights[k]![0] - this.pos[0], this.sights[k]![1] - this.pos[2]];
    const a = Math.atan2(dz, dx);
    return [Math.hypot(dx, dz), Math.abs(wrap(a - t)), a];
  }

  /** The direction and pitch it would like. */
  private wish(): [number, number] {
    const t = this.tangent();
    const seen = (k: number): boolean => {
      const [d, off] = this.to(k, t);
      return d < SEEN[0] && d > SEEN[1] && off < ASIDE;
    };
    if (this.sight >= 0 && !seen(this.sight)) this.sight = -1;
    if (this.sight < 0) {
      let best = Infinity;
      for (let k = 0; k < this.sights.length; k++) {
        if (!seen(k)) continue;
        const [d, off] = this.to(k, t);
        // (the near ones, not too close already)
        const c = d + 500 * off + (d < 220 ? 400 : 0);
        if (c < best) [best, this.sight] = [c, k];
      }
    }
    const y = this.pos[1];
    if (this.sight < 0) {
      const g = this.ground(this.pos[0] + 300 * Math.cos(t), this.pos[2] + 300 * Math.sin(t));
      return [t, clamp(-Math.atan2(y - g, 420), -0.45, -0.12)];
    }
    const [sx, sz] = this.sights[this.sight]!;
    const [d, , a] = this.to(this.sight, t);
    const mid = (this.roof(sx, sz) + this.ground(sx, sz)) / 2;
    // (mostly at it, a little still along the way)
    return [t + 0.8 * wrap(a - t), clamp(-Math.atan2(y - mid, d), -0.45, -0.06)];
  }

  step(dt: number, share = 1): void {
    this.s += this.speed * share * dt;
    this.path.point(this.s, this.pos);
    const [yaw, pitch] = this.wish();
    this.vy = glide(this.vy, wrap(yaw - this.yaw), dt, GAZE.v, GAZE.a);
    this.yaw = wrap(this.yaw + this.vy * dt);
    this.vp = glide(this.vp, pitch - this.pitch, dt, GAZE.up, GAZE.a / 2);
    this.pitch += this.vp * dt;
  }

  get turning(): number {
    return this.vy;
  }
}

/** A quiet circle: where the camera is at share u of it, over everything along the whole circle. */
export class Circle {
  private readonly least: number;
  readonly pos: [number, number, number] = [0, 0, 0];
  /** What it looks at. */
  readonly at: [number, number, number];

  constructor(
    readonly scene: Scene,
    roof: RoofAt,
    private readonly ground: RoofAt,
  ) {
    let y = -Infinity;
    for (let k = 0; k <= 80; k++) {
      this.place(k / 80);
      y = Math.max(y, leastHeight(roof, this.pos[0], this.pos[2]));
    }
    this.least = y;
    const g = ground(scene.x, scene.z);
    this.at = [scene.x, g + 0.4 * Math.min(90, roof(scene.x, scene.z) - g), scene.z];
  }

  private place(u: number): void {
    const { x, z, r, a } = this.scene;
    const [d, t] = [r[0] + (r[1] - r[0]) * u, a[0] + (a[1] - a[0]) * u];
    this.pos[0] = x + d * Math.cos(t);
    this.pos[2] = z + d * Math.sin(t);
  }

  go(u: number): void {
    this.place(u);
    const { high, x, z } = this.scene;
    const g = this.ground(x, z);
    // (the wished height glides from one to the other, both over what stands there)
    const [y0, y1] = high.map((h) => Math.max(this.least, g + h)) as [number, number];
    this.pos[1] = y0 + (y1 - y0) * u;
  }
}
