// The emergency corridor (M6 part 3; Czech road rules §41(8), the "záchranářská ulička"; curated in
// emergency_rules.yaml). Each tick, for each vehicle on a call with blue lights (Vehicles.blue, a few
// at most), the vehicles ahead of it within CORRIDOR_M on its link and the next link it takes are told
// to make way (asideT, shift): on a road with two or more lanes its way, the leftmost lane moves left
// and the others right, opening a gap between lanes 0 and 1; on a one-lane road they pull right and
// crawl, and so do oncoming vehicles within ONCOMING_M. The unit finds its own line past them (ways.ts);
// where there is none (one lane between parked cars, a queue on both sides) they drive on instead, at a
// red light too once the junction is free (flushT), until it can pass. One that has crossed its stop line clears the junction first
// (they crept through it, and the blue vehicle waited for the box). Once it is past, they are no longer marked and ease back into their lanes.
import type { NetworkData } from '../data/network';
import { KIND } from '../kinds';
import type { SimWorld } from '../world';
import { type Links } from './links';
import type { Routes } from './routes';
import { WHY_PERSON, type Vehicles } from './vehicles';
import type { ClosedLinks } from './closed';
import { Escape } from './escape';
import { Overtake } from './overtake';
import { parkedBeside } from './standing';
import { Ways } from './ways';
import { carLane0 } from './window';

/** Vehicles this far ahead (m) make way. */
const CORRIDOR_M = 150;
/** Oncoming vehicles this far ahead (m) pull right on a one-lane road. */
const ONCOMING_M = 60;
/** Sideways moves (m): lanes of a multi-lane road, and a one-lane road (estimates). */
const MULTI_SHIFT_M = 1;
const SINGLE_SHIFT_M = 1.5;
/** ... beside parked cars (m). */
const PARKED_SHIFT_M = 0.55;
/** Oncoming vehicles wait this far from a unit on their side (m), renewed while it is there (s). */
const HOLD_M = 50;
const HOLD_S = 1.5;
const HOLD_MIN_M = 12;
/** The cars the ones ahead wait for drive on too, this many one after another, asked every so many ticks. */
const CHAIN = 14;
const CHAIN_TICKS = 5;
/** Speed (m/s) of vehicles making way: a crawl on a multi-lane road, almost stopped on a one-lane one. */
export const ASIDE_MULTI_V = 2.5;
export const ASIDE_SINGLE_V = 0.5;

/** Whether vehicle i is making way this tick. */
export function aside(V: Vehicles, i: number, tick: number): boolean {
  const t = V.asideT[i]!;
  return t !== 0 && tick - t <= 1;
}

/** Whether vehicle i is told to drive on out of a unit's way this tick, whatever the light shows. */
export function flushed(V: Vehicles, i: number, tick: number): boolean {
  const t = V.flushT[i]!;
  return t !== 0 && tick - t <= CHAIN_TICKS;
}

export class Corridor {
  /** Vehicles made to move aside this tick (stats), blue vehicles seen. */
  marked = 0;
  blues = 0;
  /** Vehicles that began to make way, since the start (a count the tests can sample sparsely). */
  began = 0;

  /** Units going round a tram, a bus or a standing unit (overtake.ts). */
  readonly over: Overtake;
  /** The line each unit on a call takes through the street (ways.ts). */
  readonly ways: Ways;
  /** Cars that get out of a trap by themselves (escape.ts). */
  readonly escape: Escape;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    capacity: number,
    private readonly closed: ClosedLinks | null = null,
  ) {
    this.ways = new Ways(net, L, capacity);
    this.over = new Overtake(net, L, capacity);
    this.escape = new Escape(this.ways, capacity);
  }

  tick(w: SimWorld, V: Vehicles, routes: Routes | null, patient: Uint8Array | null = null, t = 0): void {
    this.marked = 0;
    this.blues = 0;
    const calls = w.calls;
    calls.blueN = 0;
    this.escape.begin(t);
    for (let b = 0; b < V.n; b++) {
      if (!V.alive[b] || !V.blue[b]) {
        if (V.alive[b] && (V.esc[b] || !V.over[b]) && this.escape.tick(w, V, b, patient?.[b] === 2)) continue;
        this.ways.forget(V, b);
        // a car held up behind a standing unit goes round it like a unit does (patient.ts), and so does a tow truck
        if (V.alive[b] && (V.over[b] || patient?.[b] || V.kind[b] === KIND.tow))
          V.shift[b] = this.over.tick(w, V, b);
        else this.over.forget(V, b);
        continue;
      }
      this.blues++;
      if (3 * calls.blueN < calls.blue.length) {
        const p = V.slot[b]! * 4;
        calls.blueId[calls.blueN] = w.agents.id[V.slot[b]!]!;
        calls.blue.set([w.agents.pos[p]!, w.agents.pos[p + 2]!, w.agents.pos[p + 3]!], 3 * calls.blueN++);
      }
      const L = this.L;
      const l = V.link[b]!;
      const sb = V.s[b]!;
      const lane0 = carLane0(this.net, L, l);
      if (L.lanes[l]! - lane0 >= 2 && V.lane[b]! !== lane0) V.lane[b] = lane0;
      this.ways.tick(w, V, b);
      // its stand is near: nobody further on needs to move
      const far = Math.min(CORRIDOR_M, V.hold[b]! - sb + 5);
      this.go = this.ways.shut[b] === 1;
      if (this.go && (w.tick + b) % CHAIN_TICKS === 0) this.chain(w, V, b);
      this.ahead(w, V, l, sb - 1, sb + far);
      const rest = far - (L.length[l]! - sb);
      if (rest > 0) {
        const n = V.next[b]! >= 0 ? V.next[b]! : routes ? routes.after(V.slot[b]!, l) : -1;
        if (n >= 0) this.ahead(w, V, n, -Infinity, rest);
      }
      // oncoming: those near pull right; while it is on their side (or could go nowhere else) those
      // further off wait beyond its reach, and the ones already beside it drive on past it
      const r = l ^ 1;
      if (r >= L.n || !L.valid[r]) continue;
      const at = L.length[r]! - sb;
      const rl = L.lanes[r]! - 1;
      this.mark(w, V, r, rl, at - ONCOMING_M, at + V.len[b]!, SINGLE_SHIFT_M);
      // (never just past a junction: they stood in its mouth, on the unit's way through)
      if ((this.ways.left[b] || this.go) && at - HOLD_M > HOLD_MIN_M)
        this.closed?.holdAt(r, at - HOLD_M, t + HOLD_S);
    }
    this.escape.done();
  }

  /** The cars ahead of the unit at hand must drive on: it cannot pass them. */
  private go = false;

  /** What stands before unit b, and what that waits for in turn, drives on (a jam reaches round corners). */
  private chain(w: SimWorld, V: Vehicles, b: number): void {
    let s = V.obsSlot[b]!;
    for (let k = 0; k < CHAIN && s >= 0; k++) {
      const j = this.ways.vehOf(V, s);
      if (j < 0 || V.blue[j]) return;
      V.flushT[j] = w.tick;
      // people let it through: it makes way for the unit
      if (V.why[j] === WHY_PERSON) {
        w.agents.press[s] = w.tick;
        w.agents.pressGen[s] = 1;
      }
      s = V.whySlot[j]!;
    }
  }

  /** Vehicles on link l with their front in (s0, s1] make way. */
  private ahead(w: SimWorld, V: Vehicles, l: number, s0: number, s1: number): void {
    const L = this.L;
    const lane0 = carLane0(this.net, L, l);
    const multi = L.lanes[l]! - lane0 >= 2;
    // one lane and none beside it: nobody can be passed there, all drive on
    const go = this.go || (!multi && lane0 === 0 && !L.valid[l ^ 1]);
    for (let k = lane0; k < L.lanes[l]!; k++) {
      const d = multi ? (k === lane0 ? -MULTI_SHIFT_M : MULTI_SHIFT_M) : SINGLE_SHIFT_M;
      this.mark(w, V, l, k, s0, s1, d, go);
    }
  }

  private mark(
    w: SimWorld,
    V: Vehicles,
    l: number,
    lane: number,
    s0: number,
    s1: number,
    d: number,
    go = false,
  ): void {
    const key = this.L.laneBase[l]! + lane;
    const o = V.order;
    for (let q = V.laneStart[key]!; q < V.laneEnd[key]!; q++) {
      const j = o[q]!;
      if (!V.alive[j] || V.blue[j] || V.link[j] !== l || V.lane[j] !== lane) continue;
      if (V.s[j]! <= s0 || V.s[j]! - V.len[j]! > s1) continue;
      if (w.tick - V.asideT[j]! > 1) this.began++;
      V.asideT[j] = w.tick;
      if (go) V.flushT[j] = w.tick;
      // no further right than the parked cars beside it let it
      const kerb = d > 0 && lane === this.L.lanes[l]! - 1;
      V.shift[j] =
        kerb && parkedBeside(this.ways.parking, l, V.s[j]! - V.len[j]!, V.s[j]! + 6)
          ? Math.min(d, PARKED_SHIFT_M)
          : d;
      this.marked++;
    }
  }
}
