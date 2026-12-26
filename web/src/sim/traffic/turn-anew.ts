// A driver who has just begun a turn and cannot finish it takes another street of the same junction instead, if the
// car can be steered there from where it stands (M9 round 1: a taxi with a bus right behind it and a car across its
// turn at Na Příkopě stood there for good, with the street straight ahead of it empty). Before the junction it is
// other-way.ts that chooses anew.
import { isUnitKind } from '../kinds';
import { rollout } from './drive-plan';
import type { JamPlanner, Way } from './jam-plan';
import type { TurnPath } from './path';
import type { StepCtx } from './stepper';
import { turnsBack } from './turns';

/** Its middle is at most this far into the street it turned into (m). */
const BEGUN_M = 2.5;
/** It gets at least this far, and is looked at this far (m). */
const LEAST_M = 7;
const MOST_M = 16;

export class TurnAnew {
  constructor(
    private readonly c: StepCtx,
    private readonly path: TurnPath,
  ) {}

  /** Another street for vehicle i, for less than `out` costs: its plan goes there. */
  find(G: JamPlanner, i: number, slot: number, how: number, cost: number, out: Way): void {
    const { V, L, net, J, win } = this.c;
    const from = V.prev[i]!;
    const l = V.link[i]!;
    if (cost >= out.cost || from < 0 || V.s[i]! - V.len[i]! / 2 > BEGUN_M || L.to[from] !== L.from[l]) return;
    if (V.keep[i] || isUnitKind(V.kind[i]!) || V.park[i]! >= 0 || V.hold[i] !== Infinity) return;
    const w = G.world;
    const was = [l, V.next[i]!, V.next2[i]!, V.next3[i]!, V.lane[i]!, V.ent[i]!, V.lat[i]!];
    const node = L.from[l]!;
    let best = LEAST_M;
    G.B.all();
    G.B.leave(w, V.slot[i]!, 1);
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === l || m === (from ^ 1) || win.dead[m] || turnsBack(net, L, J, from, m, was[5]!)) continue;
      this.set(i, m, -1);
      this.set(i, m, win.nextOf(w, V, i, m, this.c.entry.hour));
      rollout(w, V, L, G.B, G.R, i, 0, 0, MOST_M, G.p);
      if (G.p.length > best) {
        best = G.p.length;
        out.cost = cost;
        out.how = how;
        out.y = i;
        out.slot = slot;
        out.off = 0;
        out.kerb = false;
        out.anew = m;
        out.next = V.next[i]!;
        out.plan.copy(G.p);
      }
    }
    V.link[i] = was[0]!;
    V.next[i] = was[1]!;
    V.next2[i] = was[2]!;
    V.next3[i] = was[3]!;
    V.lane[i] = was[4]!;
    V.ent[i] = was[5]!;
    V.lat[i] = was[6]!;
  }

  /** Vehicle i goes into link m now, and on into `next`. */
  set(i: number, m: number, next: number): void {
    const { V, L, M } = this.c;
    V.link[i] = m;
    V.lane[i] = Math.min(V.lane[i]!, L.lanes[m]! - 1);
    V.next[i] = next;
    V.next2[i] = V.next3[i] = -1;
    if (!M.passing[m]) V.ent[i] = -1;
    V.lat[i] = this.path.laneLat(m, V.lane[i]!, 0);
    V.latNext[i] = NaN;
    V.hint[i] = 0;
    V.asked[i] = 255;
  }

  /** ... for good. */
  take(i: number, m: number, next: number, t: number): void {
    this.set(i, m, next);
    this.c.row.entered(i, this.c.V.prev[i]!, m, t);
    this.c.win.loops.passed(this.c.V, i, this.c.V.prev[i]!, m);
  }
}
