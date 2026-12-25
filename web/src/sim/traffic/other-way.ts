// A driver stuck before a junction takes another way (user 2026-12-23: vehicles faded out in view). A car
// in a ring of cars that wait for each other used to dissolve in front of the viewer. Real drivers give up on
// their turn and take the exit that is free: one of the ways out of a jam (jam-plan.ts).
import type { NetworkData } from '../data/network';
import { isUnitKind } from '../kinds';
import type { SimWorld } from '../world';
import type { Junctions } from './junctions';
import type { Links } from './links';
import { turnsBack } from './turns';
import type { Vehicles } from './vehicles';

/** The same car thinks again after this long at the earliest (agent s). */
const AGAIN_S = 12;
/** It has not left its lane yet: at least this far before its link's end (m). */
const BEFORE_M = -1;

export class OtherWay {
  private readonly at: Float32Array;
  private t = 0;
  /** Cars that took another way (stats). */
  taken = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    private readonly J: Junctions | null,
    private readonly dead: Uint8Array,
    capacity: number,
  ) {
    this.at = new Float32Array(capacity).fill(-Infinity);
  }

  begin(t: number): void {
    this.t = t;
  }

  /** Vehicle i takes another exit of the junction ahead if there is one; true if it does (`look`: if it could). */
  take(w: SimWorld, V: Vehicles, i: number, look = false): boolean {
    const l = V.link[i]!;
    const L = this.L;
    const next = V.next[i]!;
    if (next < 0 || V.keep[i] || isUnitKind(V.kind[i]!) || V.park[i]! >= 0 || V.hold[i] !== Infinity)
      return false;
    if (this.t - this.at[i]! < AGAIN_S || L.length[l]! - V.s[i]! < BEFORE_M || V.prev[i]! >= 0) return false;
    const node = L.to[l]!;
    let n = 0;
    let pick = -1;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1) || m === next || this.dead[m] || turnsBack(this.net, L, this.J, l, m, -1)) continue;
      if (look) return true;
      if (w.rng.next() * ++n < 1) pick = m;
    }
    if (pick < 0) return false;
    this.at[i] = this.t;
    V.next[i] = pick;
    V.next2[i] = V.next3[i] = -1;
    V.wait[i] = 0;
    this.taken++;
    return true;
  }

  forget(i: number): void {
    this.at[i] = -Infinity;
  }
}
