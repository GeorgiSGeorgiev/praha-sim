// How people pass each other. Everybody who walks thinks ahead: where will the others be in the next seconds, if
// they go on as they do? If that is too near, a small turn or a slower pace early on is enough. They compare a few
// ways to go on (a little to the right, more to the left, slower, ...) and take the one that costs least: a turn
// costs, slowing down costs, coming near somebody costs the more the sooner it is, and changing one's mind costs:
// a side once chosen is kept until the other is past. In a dense crowd nothing is free: they slow down and wait.
import type { Walkers } from './walkers';
import { wrap } from './walking';

const CELL_M = 4;
const TABLE = 2048;
/** Looked ahead (s), and the middle of the cells looked at (m ahead). */
const AHEAD_S = 3;
const AHEAD_M = 3;
/** Side to side this far apart (m) people pass; those who go the same way walk closer. */
const APART_M = 0.72;
const TOGETHER_M = 0.5;
/** Waiting for long (s) they squeeze by, this much closer (m). */
const PATIENCE_S = 2.5;
const SQUEEZE_M = 0.24;
/** Nearer than this (m) they move apart, at up to this (m/s). */
const TOUCH_M = 0.46;
const APART_MPS = 0.5;
/** Others weighed at most: the soonest met. */
const MOST = 8;
/** The ways to go on: turned by (rad, to the right) and at this share of their pace. */
const TURNED = [0, 0.1, -0.1, 0.22, -0.22, 0.38, -0.38, 0.62, -0.62, 0, 0.35, -0.35, 1, -1, 0];
const PACE = [1, 1, 1, 1, 1, 1, 1, 0.9, 0.9, 0.6, 0.5, 0.5, 0.45, 0.45, 0.12];
/** What a way costs: per rad turned, per share of the pace lost, per rad changed, for the other side, to the left. */
const C_TURN = 0.45;
const C_SLOW = 0.55;
const C_CHANGE = 0.3;
const C_SIDE = 0.5;
const C_LEFT = 0.04;
/** ... per metre beside the walkway, and for coming near somebody. */
const C_OFF = 1.2;
const C_NEAR = 1.7;
/** A side once chosen is kept this long after it was last needed (s). */
const KEEP_S = 1;
const BESIDE_M = 1.1;
/** Decided every this many ticks. */
export const DECIDE_TICKS = 3;

const slotOf = (cx: number, cz: number): number =>
  ((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0) & (TABLE - 1);

export class Avoid {
  private readonly head = new Int32Array(TABLE);
  private readonly next: Int32Array;
  /** The others: where from here, how they move, how near is too near, when they are met. */
  private readonly nx = new Float64Array(MOST);
  private readonly nz = new Float64Array(MOST);
  private readonly nvx = new Float64Array(MOST);
  private readonly nvz = new Float64Array(MOST);
  private readonly nr = new Float64Array(MOST);
  private readonly nt = new Float64Array(MOST);

  constructor(cap: number) {
    this.next = new Int32Array(cap);
  }

  /** Everybody in view into the grid. */
  sort(P: Walkers): void {
    this.head.fill(-1);
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i] || P.far[i] || !P.placed[i]) continue;
      const c = slotOf(Math.floor(P.dispX[i]! / CELL_M), Math.floor(P.dispZ[i]! / CELL_M));
      this.next[i] = this.head[c]!;
      this.head[c] = i;
    }
  }

  /**
   * Person i decides how to go on for the next `dt` seconds: P.dev (turned off the way they want to go) and P.slow
   * (share of their pace). `h`: the walkway's direction, `free`: metres to its right and left edge from where they
   * walk (freeR, freeL), `ends`: metres to where they will stand (Infinity: they go on).
   */
  decide(P: Walkers, i: number, h: number, freeR: number, freeL: number, ends: number, dt: number): void {
    const x = P.dispX[i]!;
    const z = P.dispZ[i]!;
    const v = Math.max(0.3, P.v[i]! * P.pace[i]!);
    const base = P.wishH[i]!;
    const bx = Math.cos(base);
    const bz = Math.sin(base);
    const T = Math.min(AHEAD_S, ends / v);
    const jam = Math.min(1, P.jamT[i]! / PATIENCE_S);
    const { nx, nz, nvx, nvz, nr, nt } = this;
    const side = P.side[i]!;
    let n = 0;
    let sx = 0;
    let sz = 0;
    const cx = Math.floor((x + bx * AHEAD_M) / CELL_M);
    const cz = Math.floor((z + bz * AHEAD_M) / CELL_M);
    for (let b = cz - 1; b <= cz + 1; b++)
      for (let a = cx - 1; a <= cx + 1; a++)
        for (let j = this.head[slotOf(a, b)]!; j >= 0; j = this.next[j]!) {
          if (j === i) continue;
          const dx = P.dispX[j]! - x;
          const dz = P.dispZ[j]! - z;
          const d2 = dx * dx + dz * dz;
          if (d2 > 64) continue;
          if (d2 < TOUCH_M * TOUCH_M) {
            const d = Math.sqrt(d2);
            const p = (1 - d / TOUCH_M) * 2;
            // (exactly on top of each other: the one to the right, the other to the left)
            sx -= d > 0.01 ? (dx / d) * p : i > j ? -bz : bz;
            sz -= d > 0.01 ? (dz / d) * p : i > j ? bx : -bx;
          }
          const on = dx * bx + dz * bz;
          // (still beside them, on the side they came from: they keep to theirs)
          if (side && on > -0.6 && on < 2.5) {
            const to = (dz * bx - dx * bz) * side;
            if (to < 0 && to > -BESIDE_M) P.sideT[i] = KEEP_S;
          }
          if (on < -0.3) continue;
          const ux = P.velX[j]!;
          const uz = P.velZ[j]!;
          const rx = bx * v - ux;
          const rz = bz * v - uz;
          const r2 = rx * rx + rz * rz;
          const meet = r2 > 0.02 ? (dx * rx + dz * rz) / r2 : 0;
          if (meet > T + 0.3 || (meet <= 0 && d2 > 1.2)) continue;
          const t = meet < 0 ? 0 : meet;
          const ex = dx - rx * t;
          const ez = dz - rz * t;
          if (ex * ex + ez * ez > 2.2) continue;
          const same = ux * bx + uz * bz > 0.3 && r2 < v * v;
          // (kept sorted: the soonest first)
          if (n === MOST && nt[MOST - 1]! <= t) continue;
          let k = n < MOST ? n++ : MOST - 1;
          while (k > 0 && nt[k - 1]! > t) {
            nx[k] = nx[k - 1]!;
            nz[k] = nz[k - 1]!;
            nvx[k] = nvx[k - 1]!;
            nvz[k] = nvz[k - 1]!;
            nr[k] = nr[k - 1]!;
            nt[k] = nt[k - 1]!;
            k--;
          }
          nx[k] = dx;
          nz[k] = dz;
          nvx[k] = ux;
          nvz[k] = uz;
          nr[k] = (same ? TOGETHER_M : APART_M) - SQUEEZE_M * jam;
          nt[k] = t;
        }
    const s = Math.sqrt(sx * sx + sz * sz);
    const f = s > 1 ? APART_MPS / s : APART_MPS;
    P.sepX[i] = sx * f;
    P.sepZ[i] = sz * f;
    let best = 0;
    if (n) {
      let least = Infinity;
      const dev = P.dev[i]!;
      const lean = wrap(base - h);
      for (let k = 0; k < TURNED.length; k++) {
        const a = TURNED[k]!;
        const m = PACE[k]!;
        let cost = C_TURN * Math.abs(a) + C_SLOW * (1 - m) + C_CHANGE * Math.abs(a - dev);
        if (a < 0) cost += C_LEFT;
        if (side && a * side < 0) cost += C_SIDE;
        const aside = Math.sin(lean + a) * v * m;
        const over = aside > 0 ? aside - Math.max(0, freeR) : -aside - Math.max(0, freeL);
        if (over > 0) cost += C_OFF * over;
        if (cost >= least) continue;
        const vx = Math.cos(base + a) * v * m;
        const vz = Math.sin(base + a) * v * m;
        for (let q = 0; q < n && cost < least; q++) {
          const rx = vx - nvx[q]!;
          const rz = vz - nvz[q]!;
          const r2 = rx * rx + rz * rz;
          let t = r2 > 1e-4 ? (nx[q]! * rx + nz[q]! * rz) / r2 : 0;
          if (t <= 0) continue; // (moving apart)
          if (t > T) t = T;
          const ex = nx[q]! - rx * t;
          const ez = nz[q]! - rz * t;
          const d = Math.sqrt(ex * ex + ez * ez);
          if (d < nr[q]!) cost += (C_NEAR * (1 - d / nr[q]!) + 0.1) / (t + 0.45);
        }
        if (cost < least) {
          least = cost;
          best = k;
        }
      }
    }
    const a = TURNED[best]!;
    P.dev[i] = a;
    P.slow[i] = PACE[best]!;
    if (a !== 0) {
      P.side[i] = a > 0 ? 1 : -1;
      P.sideT[i] = KEEP_S;
    } else if (P.sideT[i]! > 0) {
      P.sideT[i] = P.sideT[i]! - dt;
      if (P.sideT[i]! <= 0) P.side[i] = 0;
    }
    P.jamT[i] = PACE[best]! < 0.55 ? P.jamT[i]! + dt : Math.max(0, P.jamT[i]! - dt);
  }
}
