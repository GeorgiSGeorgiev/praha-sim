// People step aside for each other: who walks looks a few steps ahead, and when somebody is in the way they
// drift past them, to their right when they meet head-on. Only people in view, each looked at every other tick.
import type { Walkers } from './walkers';

const CELL_M = 2;
const TABLE = 4096;
/** Side to side this far apart (m) two people pass without touching; those who walk together are closer. */
const APART_M = 0.62;
const TOGETHER_M = 0.45;
/** Somebody this far ahead (m) counts, per m/s of closing in; and who is level with them. */
const AHEAD_S = 1.6;
const BESIDE_M = 0.35;
/** Sideways speed (m/s), and how fast one drifts back when the way is free. */
const DRIFT_MPS = 0.6;
const BACK_MPS = 0.15;
/** The most one leaves one's own line (m). */
export const MOST_M = 0.95;

const slotOf = (cx: number, cz: number): number =>
  ((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0) & (TABLE - 1);

export class Passing {
  private readonly head = new Int32Array(TABLE);
  private readonly next: Int32Array;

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

  /** Person i, walking the way `h`, drifts aside for whoever is in the way: P.dodge (m to their right). */
  drift(P: Walkers, i: number, h: number, dt: number): void {
    const x = P.dispX[i]!;
    const z = P.dispZ[i]!;
    const c = Math.cos(h);
    const s = Math.sin(h);
    const v = P.v[i]!;
    const cx = Math.floor((x + c * 1.4) / CELL_M);
    const cz = Math.floor((z + s * 1.4) / CELL_M);
    let best = Infinity;
    let way = 0;
    for (let b = cz - 1; b <= cz + 1; b++)
      for (let a = cx - 1; a <= cx + 1; a++)
        for (let j = this.head[slotOf(a, b)]!; j >= 0; j = this.next[j]!) {
          if (j === i) continue;
          const dx = P.dispX[j]! - x;
          const dz = P.dispZ[j]! - z;
          const on = dx * c + dz * s;
          if (on < -BESIDE_M || on > 4 || on >= best) continue;
          const side = dz * c - dx * s;
          const wide = side < 0 ? -side : side;
          if (wide >= APART_M) continue;
          const goes = P.pose[j] === 0 && !P.still[j] ? P.v[j]! : 0;
          const same = goes * Math.cos(P.dispH[j]! - h);
          if (same > 0.3 && wide >= TOGETHER_M) continue;
          if (on > BESIDE_M && on > (v - same) * AHEAD_S + BESIDE_M) continue;
          best = on;
          // nearly in line: to the right (two who go the same way level with each other: one each way)
          const line = wide < 0.12;
          way = line ? (same > 0.3 && on < BESIDE_M && i > j ? -1 : 1) : side > 0 ? -1 : 1;
        }
    const at = P.dodge[i]!;
    if (way) {
      const to = at + way * DRIFT_MPS * dt;
      P.dodge[i] = to > MOST_M ? MOST_M : to < -MOST_M ? -MOST_M : to;
    } else if (at !== 0) {
      const back = BACK_MPS * dt;
      P.dodge[i] = at > back ? at - back : at < -back ? at + back : 0;
    }
  }
}
