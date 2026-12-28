// Cars held up by a closed street or by a unit standing in it (user 2026-12-22: "I saw the trapped car
// just disappear. I'm not sure this is the best way to handle the situation"). Where there was no room to
// turn round, such a car used to dissolve in front of the viewer after 45 s. Now, as in a real street:
// - where there is room past the standing units, the police wave the cars caught at its end through, and
//   they go round them one by one (escape.ts), as do those caught inside;
// - a car boxed in with no room to pass waits, engine off, until the units leave, and drives on;
// - only one nobody sees is taken away.
import { isUnitKind } from '../kinds';
import type { SimWorld } from '../world';
import { standsLong } from './merge';
import type { Vehicles } from './vehicles';
import { WHY_CLOSED } from './vehicles';

const EVERY = 5;
/** A waiting car out of view leaves after this long (s). */
const UNSEEN_LEAVE_S = 45;

export class Patient {
  /**
   * Per vehicle: it waits for a closure or a standing unit, itself or behind others that do; 2: right behind one that
   * stands held (a crashed car, a unit, one the police check, a bin lorry), so it may look for a way past (escape.ts).
   */
  readonly on: Uint8Array;
  /** Per vehicle: the police wave it through the closed stretch of this link (-1: none). */
  readonly thru: Int32Array;
  private bySlot = new Int32Array(0);
  /** Cars waiting now, waved through and gone unseen (stats). */
  waiting = 0;
  waved = 0;
  left = 0;

  constructor(capacity: number) {
    this.on = new Uint8Array(capacity);
    this.thru = new Int32Array(capacity).fill(-1);
  }

  /** Whether agent slot s is a vehicle held where it stands: a unit at a scene, a crashed car, one the police check, bins. */
  private unitStands(V: Vehicles, s: number): boolean {
    const j = this.bySlot[s]!;
    return j >= 0 && standsLong(V, j);
  }

  /** Marks the waiting cars; their fail-safe timers rest, and unseen ones go. */
  tick(w: SimWorld, V: Vehicles, remove: (i: number, fade: boolean) => void): void {
    if (w.tick % EVERY !== 0) return;
    if (this.bySlot.length < w.agents.capacity) this.bySlot = new Int32Array(w.agents.capacity);
    const by = this.bySlot.fill(-1);
    for (let i = 0; i < V.n; i++) if (V.alive[i] && V.slot[i]! >= 0) by[V.slot[i]!] = i;
    this.waiting = 0;
    for (let i = 0; i < V.n; i++) {
      const was = this.on[i]!;
      this.on[i] = 0;
      if (this.thru[i]! >= 0 && V.link[i] !== this.thru[i] && V.next[i] !== this.thru[i]) this.thru[i] = -1;
      if (!V.alive[i] || V.stopT[i]! < 2 || isUnitKind(V.kind[i]!) || V.hold[i] !== Infinity) continue;
      const s = V.whySlot[i]!;
      // (behind another waiting car: known from this pass or the last one)
      const j = s >= 0 ? by[s]! : -1;
      if (!(V.why[i] === WHY_CLOSED || (s >= 0 && (this.unitStands(V, s) || (j >= 0 && this.on[j])))))
        continue;
      this.on[i] = s >= 0 && this.unitStands(V, s) ? 2 : 1;
      this.waiting++;
      V.wait[i] = 0;
      if (!was || V.stopT[i]! < UNSEEN_LEAVE_S || V.keep[i]) continue;
      const o = V.slot[i]! * 4;
      if (w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!)) {
        this.left++;
        remove(i, false);
      }
    }
  }

  forget(i: number): void {
    this.on[i] = 0;
    this.thru[i] = -1;
  }
}
