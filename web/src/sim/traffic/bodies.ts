// The bodies near a jam, taken once when a way out of it is planned (jams.ts): moving and parked vehicles and
// trams, as rectangles in small arrays, so that hundreds of poses can be tried against them.
import { FLAG_LEAVING, FLAG_PARKED } from '../protocol';
import { isPedKind, KIND, KIND_LOOK } from '../kinds';
import { deeper } from '../obb';
import type { SimWorld } from '../world';

const MOST = 256;
export class Bodies {
  n = 0;
  readonly slot = new Int32Array(MOST);
  /** x, z, heading, half length, half width. */
  readonly b = new Float64Array(MOST * 5);
  readonly parked = new Uint8Array(MOST);
  /** 1: left out for now (the planner's own vehicle, those that will have gone). */
  readonly skip = new Uint8Array(MOST);

  /** Every vehicle body on level `lvl` within r metres of (x, z). */
  gather(w: SimWorld, x: number, z: number, r: number, lvl: number): void {
    const A = w.agents;
    this.n = 0;
    for (let s = 0; s < A.count && this.n < MOST; s++) {
      if (!A.id[s] || A.level[s] !== lvl || A.flags[s]! & FLAG_LEAVING) continue;
      const dx = A.pos[s * 4]! - x;
      const dz = A.pos[s * 4 + 2]! - z;
      if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
      const k = A.kind[s]!;
      if (isPedKind(k) || (k >= KIND.sigCarRed && k <= KIND.sigCarGreen)) continue;
      const look = KIND_LOOK[k];
      if (!look) continue;
      const o = this.n * 5;
      this.slot[this.n] = s;
      this.skip[this.n] = 0;
      this.parked[this.n] = A.flags[s]! & FLAG_PARKED ? 1 : 0;
      this.b[o] = A.pos[s * 4]!;
      this.b[o + 1] = A.pos[s * 4 + 2]!;
      this.b[o + 2] = A.pos[s * 4 + 3]!;
      this.b[o + 3] = look.length / 2;
      this.b[o + 4] = look.width / 2;
      this.n++;
    }
  }

  /** Leaves out (1) or counts again (0) the body of agent slot s and what it pulls. */
  leave(w: SimWorld, s: number, v: number): void {
    const t = w.agents.tow[s]!;
    for (let q = 0; q < this.n; q++)
      if (this.slot[q] === s || (t >= 0 && this.slot[q] === t)) this.skip[q] = v;
  }

  all(): void {
    this.skip.fill(0, 0, this.n);
  }

  /** The body a pose (x, z, h) comes into with margin m, coming from (px, pz, ph): its index, or -1. */
  clash(
    x: number,
    z: number,
    h: number,
    hl: number,
    hw: number,
    m: number,
    px: number,
    pz: number,
    ph: number,
  ): number {
    const b = this.b;
    const r = hl + hw + m;
    for (let q = 0; q < this.n; q++) {
      if (this.skip[q]) continue;
      const o = q * 5;
      const dx = b[o]! - x;
      const dz = b[o + 1]! - z;
      const R = r + b[o + 3]! + b[o + 4]!;
      if (dx * dx + dz * dz > R * R) continue;
      if (deeper(x, z, h, hl, hw, m, px, pz, ph, b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!, b[o + 4]!)) return q;
    }
    return -1;
  }
}
