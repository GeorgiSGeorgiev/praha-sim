// The people at one market: they stroll along the lanes, stop at a counter or for a talk, and go on; behind
// the counters and at the beer tables they stay. Each is wholly there or not: only for a moment, when somebody
// comes or goes, do they fade (user 2026-12-24: they stood still, and many were see-through for good).
// No three.js here: visitors.ts draws them, the tests watch them.
import type { Fair } from '../../core/fairs';
import { hash, shownAt } from '../fx/crowd-util';
import { CELL_M, places, WalkGrid, type Places } from './walk-grid';

/** Those who stroll, per stall of a full market, and for a fair with tables only or people only. */
const PER_STALL = 5;
const MOST = 620;
/** Seconds to fade in or out. */
const FADE_S = 0.8;
/** Two people keep this far apart (m); they look this far ahead. */
const APART_M = 0.6;
const LOOK_M = 1.7;
/** Those who come forward no more for this long (s) turn to another place. */
const STUCK_S = 2.5;
const SEAT_AT = 0.62;
/** Strolling between stalls: slower than in a street (m/s; estimate). */
const STROLL_MPS = [0.5, 0.95] as const;
/** Visitors where the list says nothing (estimate). */
const VISITORS = 0.3;

/** The number of person i of a fair (`seed`): their looks and their card go by it. */
export const folkId = (seed: number, i: number): number => seed * 4099 + i;

export const enum Doing {
  walk,
  stay,
  /** Behind a counter, at a table, in a crowd before a stage: never leaves. */
  post,
}

export class Folk {
  readonly n: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly h: Float32Array;
  /** 0–1: how far they have faded in. */
  readonly on: Float32Array;
  readonly doing: Uint8Array;
  /** Sits (2), cheers (7) or stands (1) when not walking. */
  readonly pose: Uint8Array;
  readonly lift: Float32Array;
  readonly v: Float32Array;
  /** How full it must be for this one to come (0–1). */
  readonly rank: Float32Array;
  /** Those behind the counters: from, to. */
  private readonly keepers: readonly [number, number];
  private readonly face: Float32Array;
  private readonly timer: Float32Array;
  private readonly at: Int32Array;
  private readonly from: Int32Array;
  private readonly tx: Float32Array;
  private readonly tz: Float32Array;
  private readonly stuck: Float32Array;
  private readonly wants: Uint8Array;
  private readonly grid: WalkGrid | null;
  private readonly net: Places | null;
  private readonly taken: Uint8Array;
  private readonly head: Int32Array;
  private readonly next: Int32Array;
  private readonly hx: number = 0;
  private rnd = 1;

  constructor(
    readonly f: Fair,
    readonly seed: number,
  ) {
    this.grid = f.walk ? new WalkGrid(f.walk) : null;
    this.net = this.grid ? places(f, this.grid, seed) : null;
    const S = f.stalls ?? [];
    const T = f.tables ?? [];
    const P = f.stand ?? [];
    const stalls = S.length / 3;
    const sits = Math.min(6 * (T.length / 3), 260);
    const stands = P.length / 2;
    const strolls = this.net?.n
      ? Math.min(
          MOST,
          Math.round(stalls * PER_STALL + (T.length / 3) * 0.7 + stands * 0.12),
          this.net.n * 0.7,
        ) | 0
      : 0;
    this.n = strolls + stalls + sits + stands;
    this.keepers = [strolls, strolls + stalls];
    const F = (): Float32Array => new Float32Array(this.n);
    [this.x, this.z, this.h, this.on, this.lift, this.v] = [F(), F(), F(), F(), F(), F()];
    [this.rank, this.face, this.timer, this.tx, this.tz, this.stuck] = [F(), F(), F(), F(), F(), F()];
    this.doing = new Uint8Array(this.n);
    this.pose = new Uint8Array(this.n).fill(1);
    this.wants = new Uint8Array(this.n);
    this.at = new Int32Array(this.n).fill(-1);
    this.from = new Int32Array(this.n).fill(-1);
    this.next = new Int32Array(this.n);
    this.taken = new Uint8Array(this.net?.n ?? 0);
    this.hx = this.grid ? Math.ceil((this.grid.nx * CELL_M) / 2) + 1 : 0;
    this.head = new Int32Array(this.grid ? this.hx * (Math.ceil((this.grid.nz * CELL_M) / 2) + 1) : 0);
    this.rnd = seed * 7919 + 13;
    let i = 0;
    for (; i < strolls; i++) {
      this.v[i] = STROLL_MPS[0] + (STROLL_MPS[1] - STROLL_MPS[0]) * hash(seed * 1000 + i, 3);
      this.rank[i] = (i + 0.5) / strolls;
      this.at[i] = -1;
    }
    const post = (x: number, z: number, h: number, pose: number, rank: number, lift = 0): void => {
      this.x[i] = x;
      this.z[i] = z;
      this.h[i] = this.face[i] = h;
      this.pose[i] = pose;
      this.rank[i] = rank;
      this.lift[i] = lift;
      this.doing[i++] = Doing.post;
    };
    for (let k = 0; k < stalls; k++) {
      const a = S[k * 3 + 2]!;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const carp = f.kind === 'carp';
      const ahead = carp ? 0.2 : 0.3;
      const side = carp ? 2.3 : (hash(seed * 1000 + k, 1) - 0.5) * 0.9;
      post(S[k * 3]! + c * ahead - s * side, S[k * 3 + 1]! + s * ahead + c * side, a, 1, 0, carp ? 0 : 0.1);
    }
    for (let q = 0; q < sits; q++) {
      const k = Math.floor(q / 6);
      const a = T[k * 3 + 2]!;
      const u = ((q % 3) - 1) * 0.62;
      const v = q % 6 < 3 ? -SEAT_AT : SEAT_AT;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const face = a + (q % 6 < 3 ? 1 : -1) * (Math.PI / 2);
      post(
        T[k * 3]! + c * u - s * v,
        T[k * 3 + 1]! + s * u + c * v,
        face,
        2,
        hash(seed * 1000 + 700 + q, 60),
      );
    }
    for (let k = 0; k < stands; k++) {
      const id = seed * 1000 + 5000 + k;
      const x = P[k * 2]! + (hash(id, 1) - 0.5) * 0.6;
      const z = P[k * 2 + 1]! + (hash(id, 2) - 0.5) * 0.6;
      const st = f.stage?.[0];
      const h = st ? Math.atan2(st[1] - z, st[0] - x) : Math.atan2(f.z - z, f.x - x);
      post(x, z, h + (hash(id, 3) - 0.5) * 1.2, hash(id, 4) < 0.06 ? 7 : 1, hash(id, 5) * 0.9);
    }
  }

  private random(): number {
    this.rnd = (Math.imul(this.rnd, 1664525) + 1013904223) | 0;
    return (this.rnd >>> 0) / 4294967296;
  }

  /**
   * `dt`: real seconds (fades); `pace`: seconds people live (0 while paused); `full` 0–1: how busy it is;
   * the eye at (ex, ez), `up` metres over the street.
   */
  step(dt: number, pace: number, full: number, ex: number, ez: number, up: number): void {
    const fade = dt / FADE_S;
    // a small neighbourhood market has fewer before each stall than the Old Town
    const dens = full * Math.min(1, 0.35 + this.f.crowd / (Math.max((this.f.stalls?.length ?? 0) / 9, 6) * 110)); // prettier-ignore
    if (pace > 0) this.sort();
    for (let i = 0; i < this.n; i++) {
      const roams = this.doing[i] !== Doing.post;
      if (roams && this.on[i] === 0 && !this.wants[i]) {
        if (this.rank[i]! >= dens) continue;
        this.appear(i);
      }
      const d = Math.hypot(this.x[i]! - ex, this.z[i]! - ez, up);
      const near = shownAt(d, hash(this.seed * 1000 + i, 91));
      // whoever is there stays a little past the border, so nobody flickers on it
      const was = this.wants[i] === 1;
      const here = dens > 0 && this.rank[i]! < dens + (was ? 0.02 : 0) && near > (was ? 0.3 : 0.7);
      this.wants[i] = here ? 1 : 0;
      const o = this.on[i]!;
      this.on[i] = here ? Math.min(1, o + fade) : Math.max(0, o - fade);
      if (!here && this.on[i] === 0 && roams) this.leave(i);
      if (pace > 0 && this.on[i]! > 0) {
        if (roams) this.go(i, Math.min(pace, 0.25));
        else this.turn(i, pace);
      }
    }
  }

  /** Those who stay look about them. */
  private turn(i: number, pace: number): void {
    this.timer[i]! -= pace;
    if (this.timer[i]! <= 0) {
      this.timer[i] = 3 + 9 * this.random();
      this.tx[i] = this.face[i]! + (this.random() - 0.5) * (this.pose[i] === 2 ? 0.3 : 1);
    }
    this.h[i]! += (this.tx[i]! - this.h[i]!) * Math.min(1, pace * 1.5);
  }

  private leave(i: number): void {
    const a = this.at[i]!;
    if (a >= 0) this.taken[a] = 0;
    this.at[i] = -1;
  }

  /** Somebody comes: at a place nobody has. */
  private appear(i: number): void {
    const N = this.net!;
    let k = 0;
    for (let t = 0; t < 12; t++) {
      k = Math.min(N.n - 1, Math.floor(this.random() * N.n));
      if (!this.taken[k]) break;
    }
    this.leave(i);
    this.at[i] = k;
    this.from[i] = k;
    this.taken[k] = 1;
    this.x[i] = this.tx[i] = N.x[k]!;
    this.z[i] = this.tz[i] = N.z[k]!;
    this.stay(i);
    this.timer[i]! *= this.random();
    this.h[i] = this.face[i]!;
  }

  private stay(i: number): void {
    const face = this.net!.face[this.at[i]!]!;
    this.doing[i] = Doing.stay;
    this.stuck[i] = 0;
    // at a counter for a while; in the lane some stop to talk or to look, most walk on
    const counter = face === face;
    this.face[i] = counter ? face : this.h[i]! + (this.random() - 0.5) * 2.4;
    this.timer[i] = counter ? 10 + 30 * this.random() : this.random() < 0.22 ? 5 + 16 * this.random() : 0;
  }

  /** The next place: on along the lane rather than back, a free counter now and then. */
  private choose(i: number): void {
    const N = this.net!;
    const a = this.at[i]!;
    let best = -1;
    let most = -Infinity;
    const [c, s] = [Math.cos(this.h[i]!), Math.sin(this.h[i]!)];
    for (let k = N.start[a]!; k < N.start[a + 1]!; k++) {
      const j = N.to[k]!;
      if (this.taken[j] || j === this.from[i]) continue;
      const dx = N.x[j]! - this.x[i]!;
      const dz = N.z[j]! - this.z[i]!;
      const d = Math.hypot(dx, dz);
      if (d < 0.8) continue;
      const counter = N.face[j] === N.face[j];
      const w = 0.9 * ((dx * c + dz * s) / d) + 0.05 * d + (counter ? 0.35 : 0) + 1.6 * this.random();
      if (w > most && this.grid!.clear(this.x[i]!, this.z[i]!, N.x[j]!, N.z[j]!)) [best, most] = [j, w];
    }
    if (best < 0) {
      this.from[i] = -1;
      this.timer[i] = 1 + 2 * this.random();
      return;
    }
    this.taken[a] = 0;
    this.taken[best] = 1;
    this.from[i] = a;
    this.at[i] = best;
    this.tx[i] = N.x[best]!;
    this.tz[i] = N.z[best]!;
    this.stuck[i] = 0;
    this.doing[i] = Doing.walk;
  }

  private cellOf(x: number, z: number): number {
    const g = this.grid!;
    return Math.floor((z - g.z0) / 2) * this.hx + Math.floor((x - g.x0) / 2);
  }

  private sort(): void {
    if (!this.grid) return;
    this.head.fill(-1);
    for (let i = 0; i < this.n; i++) {
      if (this.on[i] === 0) continue;
      const c = this.cellOf(this.x[i]!, this.z[i]!);
      if (c < 0 || c >= this.head.length) continue;
      this.next[i] = this.head[c]!;
      this.head[c] = i;
    }
  }

  private go(i: number, dt: number): void {
    if (this.doing[i] === Doing.stay) {
      this.timer[i]! -= dt;
      this.h[i]! += bend(this.face[i]! - this.h[i]!) * Math.min(1, dt * 4);
      if (this.timer[i]! <= 0) this.choose(i);
      return;
    }
    const x = this.x[i]!;
    const z = this.z[i]!;
    let dx = this.tx[i]! - x;
    let dz = this.tz[i]! - z;
    const d = Math.hypot(dx, dz);
    const step = this.v[i]! * dt;
    if (d <= Math.max(step, 0.12)) {
      this.stay(i);
      return;
    }
    dx /= d;
    dz /= d;
    // aside for those in the way: to the right when head-on, else away from them
    let ax = 0;
    let az = 0;
    let slow = 1;
    const g = this.grid!;
    const cx = Math.floor((x - g.x0) / 2);
    const cz = Math.floor((z - g.z0) / 2);
    for (let b = cz - 1; b <= cz + 1; b++)
      for (let a = cx - 1; a <= cx + 1; a++) {
        const c = b * this.hx + a;
        if (a < 0 || b < 0 || a >= this.hx || c >= this.head.length) continue;
        for (let j = this.head[c]!; j >= 0; j = this.next[j]!) {
          if (j === i) continue;
          const ex = this.x[j]! - x;
          const ez = this.z[j]! - z;
          const r = Math.hypot(ex, ez);
          if (r > LOOK_M || r < 1e-4) continue;
          const on = ex * dx + ez * dz;
          const side = ez * dx - ex * dz;
          if (r < APART_M) {
            // touching: straight away from them
            const f = ((APART_M - r) / APART_M) * 1.6;
            ax -= (ex / r) * f;
            az -= (ez / r) * f;
          }
          if (on <= 0 || Math.abs(side) > APART_M) continue;
          const w = (side > 0.12 ? -1 : 1) * (1 - r / LOOK_M) * 1.5;
          ax += -dz * w;
          az += dx * w;
          if (on < 0.9 && Math.abs(side) < 0.4) slow = Math.min(slow, on);
        }
      }
    let mx = dx * slow + ax;
    let mz = dz * slow + az;
    const m = Math.hypot(mx, mz);
    if (m > 1) {
      mx /= m;
      mz /= m;
    }
    let to = [x + mx * step, z + mz * step] as const;
    if (!g.free(to[0], to[1])) to = [x + dx * step * slow, z + dz * step * slow];
    if (!g.free(to[0], to[1])) to = [x, z];
    this.x[i] = to[0];
    this.z[i] = to[1];
    const got = Math.hypot(to[0] - x, to[1] - z);
    if (got > 0.25 * step)
      this.h[i]! += bend(Math.atan2(to[1] - z, to[0] - x) - this.h[i]!) * Math.min(1, dt * 7);
    if (d - Math.hypot(this.tx[i]! - to[0], this.tz[i]! - to[1]) < 0.3 * step) this.stuck[i]! += dt;
    if (this.stuck[i]! > STUCK_S) {
      // (from where they are: the places are joined in straight lines, a step aside may shut the next one off)
      const p = this.from[i]!;
      this.from[i] = -1;
      this.taken[this.at[i]!] = 0;
      if (p >= 0 && !this.taken[p]) this.at[i] = p;
      this.taken[this.at[i]!] = 1;
      this.tx[i] = this.net!.x[this.at[i]!]!;
      this.tz[i] = this.net!.z[this.at[i]!]!;
      this.stuck[i] = 0;
    }
  }

  serves(i: number): boolean {
    return i >= this.keepers[0] && i < this.keepers[1];
  }

  /** Does not live in the city. */
  guest(i: number): boolean {
    return !this.serves(i) && hash(folkId(this.seed, i), 77) < (this.f.visitors ?? VISITORS);
  }

  /** Stands at a counter. */
  buys(i: number): boolean {
    const a = this.at[i]!;
    return this.doing[i] === Doing.stay && a >= 0 && !Number.isNaN(this.net!.face[a]!);
  }

  /** Whether one can stand at (x, z) (checks). */
  free(x: number, z: number): boolean {
    return this.grid?.free(x, z) ?? false;
  }
}

/** An angle brought into −π … π. */
function bend(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}
