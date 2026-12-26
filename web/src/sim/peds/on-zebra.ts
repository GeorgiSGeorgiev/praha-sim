// Who walks on which zebra, and how fast (M9 round 1, traffic step 6): the drivers look at the people on a zebra
// before they reach it (traffic/zebra-people.ts), not only at what stands right before their bonnet.
import type { PedData } from '../data/peds';
import { WALK } from '../data/peds';
import type { Walkers } from './walkers';

/** Somebody about to step onto a zebra counts from this far before it (m). */
const SOON_M = 1;

export class OnZebra {
  /** Per walkway: the first entry (-1 none); per entry: the next one, the agent, metres along the walkway, and m/s along it. */
  readonly head: Int32Array;
  readonly next: Int32Array;
  readonly slot: Int32Array;
  readonly u: Float32Array;
  readonly v: Float32Array;
  private n = 0;
  private readonly edge: Int32Array;

  constructor(
    private readonly d: PedData,
    cap: number,
  ) {
    this.head = new Int32Array(d.net.edgeCls.length).fill(-1);
    this.next = new Int32Array(2 * cap);
    this.slot = new Int32Array(2 * cap);
    this.edge = new Int32Array(2 * cap);
    this.u = new Float32Array(2 * cap);
    this.v = new Float32Array(2 * cap);
  }

  /** Once a tick, when everybody is placed. */
  fill(P: Walkers, length: Float32Array): void {
    for (let k = 0; k < this.n; k++) this.head[this.edge[k]!] = -1;
    this.n = 0;
    const cls = this.d.net.edgeCls;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i] || P.far[i]) continue;
      const l = P.link[i]!;
      const on = cls[l >> 1] === WALK.crossing;
      if (on) this.add(P, i, l >> 1);
      // (the other half of it, or a step before the kerb and going)
      const m = P.next[i]!;
      if (m < 0 || cls[m >> 1] !== WALK.crossing) continue;
      if (on || (!P.still[i] && length[l]! - P.s[i]! < SOON_M)) this.add(P, i, m >> 1);
    }
  }

  private add(P: Walkers, i: number, e: number): void {
    const net = this.d.net;
    const a = net.vertStart[e]!;
    const b = net.vertStart[e + 1]! - 1;
    const dx = net.vx[b]! - net.vx[a]!;
    const dz = net.vz[b]! - net.vz[a]!;
    const len = Math.hypot(dx, dz) || 1;
    const k = this.n++;
    this.edge[k] = e;
    this.slot[k] = P.slot[i]!;
    this.u[k] = ((P.dispX[i]! - net.vx[a]!) * dx + (P.dispZ[i]! - net.vz[a]!) * dz) / len;
    this.v[k] = (P.velX[i]! * dx + P.velZ[i]! * dz) / len;
    this.next[k] = this.head[e]!;
    this.head[e] = k;
  }
}
