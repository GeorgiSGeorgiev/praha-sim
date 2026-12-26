// The stuck watch (M9 round 1, traffic step 7): the backup behind the search for rings (rings.ts, jams.ts). Any vehicle
// that has not got on for a while must have a good reason: a light, a stop, a closed street or somebody at work ahead of
// it, or a queue whose front moves. Its chain of waits is followed to the end; one that comes back to itself, or ends at
// somebody who has stood just as long for no such reason, is not a good one, and its time counts. After three minutes of
// that a vehicle nobody sees is taken away, the very last resort: never a tram or bus, and it counts as a failure.
import type { SimWorld } from '../world';
import { RING_MAX } from './rings';
import { type Vehicles, WHY_CLOSED, WHY_HOLD, WHY_PARK, WHY_SIGNAL } from './vehicles';

const EVERY = 10;
/** Come this far (m) it has got on; standing longer than this (s) it needs a good reason. */
const ON_M = 2;
const LONG_S = 45;
/** So long without one (s), and out of sight, it is taken away. */
const LAST_S = 180;
/** ... and the next one not before (s). */
const AFTER_S = 30;

export class Stuck {
  /** Per vehicle: where it last got on, since when it stands, and seconds of that without a good reason. */
  private readonly x: Float32Array;
  private readonly z: Float32Array;
  private readonly since: Float64Array;
  readonly bad: Float32Array;
  private readonly id: Uint32Array;
  /** Chains followed this time: 0 not yet, 1 a good reason, 2 none. */
  private readonly told: Uint8Array;
  private readonly path = new Int32Array(RING_MAX);
  /** Stats: stuck now, the longest anybody was without a good reason (s), and those taken away. */
  readonly n = { now: 0, longest: 0, removed: 0 };

  constructor(cap: number) {
    this.x = new Float32Array(cap);
    this.z = new Float32Array(cap);
    this.since = new Float64Array(cap);
    this.bad = new Float32Array(cap);
    this.id = new Uint32Array(cap);
    this.told = new Uint8Array(cap);
  }

  tick(
    w: SimWorld,
    V: Vehicles,
    bySlot: Int32Array,
    patient: Uint8Array,
    t: number,
    remove: (w: SimWorld, i: number, fade: boolean) => void,
  ): void {
    if (w.tick % EVERY !== 0) return;
    const P = w.agents.pos;
    this.told.fill(0, 0, V.n);
    this.n.now = 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const s = V.slot[i]!;
      const id = w.agents.id[s]!;
      const [x, z] = [P[s * 4]!, P[s * 4 + 2]!];
      if (this.id[i] !== id || (x - this.x[i]!) ** 2 + (z - this.z[i]!) ** 2 > ON_M * ON_M) {
        this.id[i] = id;
        this.x[i] = x;
        this.z[i] = z;
        this.since[i] = t;
        this.bad[i] = 0;
      }
    }
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || t - this.since[i]! < LONG_S) continue;
      if (this.good(w, V, bySlot, patient, i, t)) {
        this.bad[i] = 0;
        continue;
      }
      this.n.now++;
      this.bad[i] = this.bad[i]! + EVERY * w.dt;
      this.n.longest = Math.max(this.n.longest, this.bad[i]!);
      const s = V.slot[i]!;
      if (this.bad[i]! < LAST_S || V.keep[i] || V.man[i] || !w.window.hidden(P[s * 4]!, P[s * 4 + 2]!))
        continue;
      this.n.removed++;
      remove(w, i, false);
      // (one at a time: the others may be free now)
      for (let j = 0; j < V.n; j++) this.bad[j] = Math.max(0, this.bad[j]! - AFTER_S);
      return;
    }
  }

  /** Vehicle i stands for a good reason, its own or that of the one at the front of its queue. */
  private good(w: SimWorld, V: Vehicles, by: Int32Array, patient: Uint8Array, i: number, t: number): boolean {
    const { path, told } = this;
    let n = 0;
    let s = V.slot[i]!;
    let end = 0;
    while (!end) {
      const k = by[s]!;
      let on: number;
      if (k >= 0 && V.alive[k]) {
        if (told[k]) end = told[k]!;
        else if (patient[k] || this.reason(V, k)) end = 1;
        // (it got on not long ago: the queue moves)
        else if (t - this.since[k]! < LONG_S) end = 1;
        on = V.whySlot[k]!;
        // (nobody holds it, and it stands: a rule nobody can explain)
        if (!end && on < 0) end = 2;
      } else {
        // a tram or bus at its stop or light; somebody on foot, who would have to have stood there all the time
        on = w.agents.waitFor[s]!;
        if (on < 0) end = 1;
      }
      if (end) break;
      if (n >= RING_MAX) end = 2;
      for (let q = 0; q < n && !end; q++) if (path[q] === s) end = 2;
      if (end) break;
      path[n++] = s;
      s = on;
    }
    for (let q = 0; q < n; q++) {
      const k = by[path[q]!]!;
      if (k >= 0) told[k] = end;
    }
    return end === 1;
  }

  private reason(V: Vehicles, k: number): boolean {
    const why = V.why[k]!;
    return (
      why === WHY_SIGNAL ||
      why === WHY_HOLD ||
      why === WHY_CLOSED ||
      why === WHY_PARK ||
      V.hold[k] !== Infinity ||
      V.crash[k]! > 0 ||
      V.park[k]! >= 0
    );
  }
}
