// Articulated lorries: the trailer is an agent of its own (KIND.trailer) pulled by the tractor's
// agent (AgentPool.tow). Its kingpin rides on the tractor's fifth wheel and its axle group follows
// the tractrix: each placement the axle point moves straight towards the kingpin, keeping its
// distance, so the trailer cuts a turn's inside the way a real semi-trailer does. The vehicle in the
// lane is the tractor with the whole combination's length (kinds.ts laneLength), so cars behind keep
// their gap to the trailer's back.
import { FLAG_DRAPE, FLAG_LEAVING, FLAG_SOURCE, FLAG_UNDERGROUND } from '../protocol';
import { FIFTH_WHEEL_M, KIND, KIND_LOOK, TRAILER_AXLE_M, TRAILER_KINGPIN_M } from '../kinds';
import type { SimWorld } from '../world';

const TRAILER_HALF = KIND_LOOK[KIND.trailer]!.length / 2;
/** Kingpin to the axle group (m). */
const PIN_AXLE = 2 * TRAILER_HALF - TRAILER_KINGPIN_M - TRAILER_AXLE_M;
/** Kingpin to the trailer's middle (m). */
const PIN_MID = TRAILER_HALF - TRAILER_KINGPIN_M;
/** The axle point is re-laid straight behind when it is this far off (a placement jump, m). */
const RELAY_M = PIN_AXLE + 6;

export class Hitches {
  /** Per tractor slot: the trailer's axle point (NaN until placed). */
  private readonly ax: Float32Array;
  private readonly az: Float32Array;
  attached = 0;

  constructor(capacity: number) {
    this.ax = new Float32Array(capacity).fill(Number.NaN);
    this.az = new Float32Array(capacity).fill(Number.NaN);
  }

  /** A trailer for the tractor in `slot` (same spawn flags); false if the pool is full. */
  attach(w: SimWorld, owner: number, slot: number): boolean {
    const t = w.agents.spawn(owner, KIND.trailer, w.agents.flags[slot]! & FLAG_SOURCE);
    if (t < 0) return false;
    w.agents.tow[slot] = t;
    this.ax[slot] = Number.NaN;
    this.attached++;
    this.follow(w, slot);
    w.obstacles.update(t);
    return true;
  }

  /** The trailer was put where it is (backing up, acts.ts): its axles are there. */
  put(w: SimWorld, slot: number): void {
    const o = w.agents.tow[slot]! * 4;
    const h = w.agents.pos[o + 3]!;
    this.ax[slot] = w.agents.pos[o]! - Math.cos(h) * (PIN_AXLE - PIN_MID);
    this.az[slot] = w.agents.pos[o + 2]! - Math.sin(h) * (PIN_AXLE - PIN_MID);
  }

  /** Place the trailer behind the tractor in `slot` (after the tractor's agent is set). */
  follow(w: SimWorld, slot: number): void {
    const A = w.agents;
    const t = A.tow[slot]!;
    if (t < 0) return;
    const o = slot * 4;
    const h = A.pos[o + 3]!;
    const ch = Math.cos(h);
    const sh = Math.sin(h);
    const kx = A.pos[o]! - ch * FIFTH_WHEEL_M;
    const kz = A.pos[o + 2]! - sh * FIFTH_WHEEL_M;
    let ax = this.ax[slot]!;
    let az = this.az[slot]!;
    if (!(Math.abs(kx - ax) + Math.abs(kz - az) < RELAY_M)) {
      ax = kx - ch * PIN_AXLE;
      az = kz - sh * PIN_AXLE;
    }
    let dx = kx - ax;
    let dz = kz - az;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    this.ax[slot] = kx - dx * PIN_AXLE;
    this.az[slot] = kz - dz * PIN_AXLE;
    A.set(t, kx - dx * PIN_MID, A.pos[o + 1]!, kz - dz * PIN_MID, Math.atan2(dz, dx));
    A.level[t] = A.level[slot]!;
    A.high[t] = A.high[slot]!;
    const own = A.flags[t]! & (FLAG_SOURCE | FLAG_LEAVING);
    A.flags[t] = own | (A.flags[slot]! & (FLAG_DRAPE | FLAG_UNDERGROUND));
  }
}
