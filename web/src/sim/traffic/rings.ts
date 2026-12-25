// Who waits for whom (user 2026-12-09, item 15: "sometimes the traffic gets into deadlocks"; bug 3, 2026-12-25).
// Every stopped vehicle knows what holds it (Vehicles.whySlot; AgentPool.waitFor for trams and buses). Followed
// from one to the next, a chain that ends at a light, a stop, a person or a car on the move is a queue: it waits
// its turn and nothing is done. A chain that comes back to its start is a jam: nobody in it can move unless one
// gives way. jams.ts finds the one that does and how; nothing is ever taken away for being stuck.
import type { SimWorld } from '../world';
import type { Vehicles } from './vehicles';

/** A vehicle stopped this long behind another may be part of a ring (s). */
export const RING_WAIT_S = 4;
/** Longest ring followed (vehicles, and each tram or bus in it). */
export const RING_MAX = 96;

export class Rings {
  /** Agent slot → vehicle index, a trailer's slot → its tractor's (-1 none), rebuilt by `index`. */
  bySlot = new Int32Array(0);
  /** The ring found last: agent slots, each waiting for the next and the last for the first. */
  readonly ring = new Int32Array(RING_MAX);
  n = 0;

  index(w: SimWorld, V: Vehicles): void {
    const cap = w.agents.capacity;
    if (this.bySlot.length < cap) this.bySlot = new Int32Array(cap);
    const by = this.bySlot;
    by.fill(-1);
    for (let i = 0; i < V.n; i++) {
      const s = V.slot[i]!;
      if (!V.alive[i] || s < 0) continue;
      by[s] = i;
      const t = w.agents.tow[s]!;
      if (t >= 0) by[t] = i;
    }
  }

  /** The ring vehicle i stands in, if there is one and i has the highest index in it (each ring once). */
  find(w: SimWorld, V: Vehicles, i: number): boolean {
    const by = this.bySlot;
    this.n = 0;
    let s = V.slot[i]!;
    const first = s;
    while (this.n < RING_MAX) {
      const k = by[s]!;
      if (k >= 0) {
        if (!V.alive[k] || k > i || V.man[k] || V.stopT[k]! < RING_WAIT_S) return false;
        s = V.slot[k]!; // (a trailer: its tractor)
      }
      this.ring[this.n++] = s;
      const on = k >= 0 ? V.whySlot[k]! : w.agents.waitFor[s]!;
      if (on < 0) return false;
      const j = by[on]!;
      s = j >= 0 ? V.slot[j]! : on;
      if (s === first) return true;
      // (round in a ring that i only leads into)
      if (this.n > 2 && j < 0 && this.ring.indexOf(s) >= 0 && this.ring.indexOf(s) < this.n) return false;
    }
    return false;
  }
}
