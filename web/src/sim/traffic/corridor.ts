// The emergency corridor (M6 part 3; Czech road rules §41(8), the "záchranářská ulička"; curated in
// emergency_rules.yaml). Each tick, for each vehicle on a call with blue lights (Vehicles.blue, a few
// at most), the vehicles ahead of it within CORRIDOR_M on its link and the next link it takes are told
// to make way (asideT, shift): on a road with two or more lanes its way, the leftmost lane moves left
// and the others right, opening a gap between lanes 0 and 1 that the blue vehicle drives along; on a
// one-lane road they pull right and stop, and it passes left of the lane centre (oncoming vehicles
// within ONCOMING_M pull right too). Vehicles making way crawl (stepper.ts); the blue vehicle's leader
// search skips them. One that has crossed its stop line clears the junction first
// (they crept through it, and the blue vehicle waited for the box). Once it is past, they are no longer marked and ease back into their lanes.
import type { NetworkData } from '../data/network';
import { KIND } from '../kinds';
import type { SimWorld } from '../world';
import { LANE_W, type Links } from './links';
import type { Routes } from './routes';
import type { Vehicles } from './vehicles';
import { Overtake } from './overtake';
import { carLane0 } from './window';

/** Vehicles this far ahead (m) make way. */
const CORRIDOR_M = 150;
/** Oncoming vehicles this far ahead (m) pull right on a one-lane road. */
const ONCOMING_M = 60;
/** Sideways moves (m): lanes of a multi-lane road, and a one-lane road (estimates). */
const MULTI_SHIFT_M = 1;
const SINGLE_SHIFT_M = 1.5;
/** Speed (m/s) of vehicles making way: a crawl on a multi-lane road, almost stopped on a one-lane one. */
export const ASIDE_MULTI_V = 2.5;
export const ASIDE_SINGLE_V = 0.5;

/** Whether vehicle i is making way this tick. */
export function aside(V: Vehicles, i: number, tick: number): boolean {
  const t = V.asideT[i]!;
  return t !== 0 && tick - t <= 1;
}

export class Corridor {
  /** Vehicles made to move aside this tick (stats), blue vehicles seen. */
  marked = 0;
  blues = 0;
  /** Vehicles that began to make way, since the start (a count the tests can sample sparsely). */
  began = 0;

  /** Units going round a tram, a bus or a standing unit (overtake.ts). */
  readonly over: Overtake;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    capacity: number,
  ) {
    this.over = new Overtake(net, L, capacity);
  }

  tick(w: SimWorld, V: Vehicles, routes: Routes | null, patient: Uint8Array | null = null): void {
    this.marked = 0;
    this.blues = 0;
    const calls = w.calls;
    calls.blueN = 0;
    for (let b = 0; b < V.n; b++) {
      if (!V.alive[b] || !V.blue[b]) {
        // a car held up behind a standing unit goes round it like a unit does (patient.ts), and so does a tow truck
        if (V.alive[b] && (V.over[b] || patient?.[b] || V.kind[b] === KIND.tow))
          V.shift[b] = this.over.tick(w, V, b);
        else this.over.forget(V, b);
        continue;
      }
      this.blues++;
      if (3 * calls.blueN < calls.blue.length) {
        const p = V.slot[b]! * 4;
        calls.blue.set([w.agents.pos[p]!, w.agents.pos[p + 2]!, w.agents.pos[p + 3]!], 3 * calls.blueN++);
      }
      const L = this.L;
      const l = V.link[b]!;
      const sb = V.s[b]!;
      const lane0 = carLane0(this.net, L, l);
      const multi = L.lanes[l]! - lane0 >= 2;
      // it drives between lanes 0 and 1, or left of the single lane's centre
      if (multi && V.lane[b]! !== lane0) V.lane[b] = lane0;
      V.shift[b] = multi ? LANE_W / 2 : -SINGLE_SHIFT_M;
      const round = this.over.tick(w, V, b);
      if (round !== 0) V.shift[b] = round;
      this.ahead(w, V, l, sb - 1, sb + CORRIDOR_M);
      const rest = CORRIDOR_M - (L.length[l]! - sb);
      if (rest > 0) {
        const n = V.next[b]! >= 0 ? V.next[b]! : routes ? routes.after(V.slot[b]!, l) : -1;
        if (n >= 0) this.ahead(w, V, n, -Infinity, rest);
      }
      // oncoming on a one-lane road: those still short of it within ONCOMING_M pull right
      const r = l ^ 1;
      if (!multi && r < L.n && L.valid[r] && L.lanes[r]! - carLane0(this.net, L, r) === 1) {
        const at = L.length[r]! - sb;
        this.mark(w, V, r, carLane0(this.net, L, r), at - ONCOMING_M, at + V.len[b]!, SINGLE_SHIFT_M);
      }
    }
  }

  /** Vehicles on link l with their front in (s0, s1] make way. */
  private ahead(w: SimWorld, V: Vehicles, l: number, s0: number, s1: number): void {
    const L = this.L;
    const lane0 = carLane0(this.net, L, l);
    const multi = L.lanes[l]! - lane0 >= 2;
    for (let k = lane0; k < L.lanes[l]!; k++) {
      const d = multi ? (k === lane0 ? -MULTI_SHIFT_M : MULTI_SHIFT_M) : SINGLE_SHIFT_M;
      this.mark(w, V, l, k, s0, s1, d);
    }
  }

  private mark(w: SimWorld, V: Vehicles, l: number, lane: number, s0: number, s1: number, d: number): void {
    const key = this.L.laneBase[l]! + lane;
    const o = V.order;
    for (let q = V.laneStart[key]!; q < V.laneStart[key + 1]!; q++) {
      const j = o[q]!;
      if (!V.alive[j] || V.blue[j] || V.link[j] !== l || V.lane[j] !== lane) continue;
      if (V.s[j]! <= s0 || V.s[j]! - V.len[j]! > s1) continue;
      if (w.tick - V.asideT[j]! > 1) this.began++;
      V.asideT[j] = w.tick;
      V.shift[j] = d;
      this.marked++;
    }
  }
}
