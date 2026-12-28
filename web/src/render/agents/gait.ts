// How a person's legs go: as fast as they really walk, and coming to rest when they stop. They used to swing at
// one pace whatever the speed, and stopped in mid-step whenever somebody stood for a moment. No three.js here, so
// the tests can watch it.

import { STRIDE } from './person-pose';

/** The usual pace the step rate is given for (m/s). */
const USUAL_V = 1.3;
/** Steps at it (rad/s): exactly as many as the ground they cover, so no foot slides. */
export const WALK_RATE = USUAL_V * STRIDE;
/** Starting and stopping takes about this long (1/s). */
const EASE = 7;
/** Sitting down, or getting up, takes this long (s). */
const SIT_S = 0.9;
/** Further than this in one frame they were put somewhere else (m/s). */
const JUMP_V = 14;

export class Gait {
  private readonly id: Uint32Array;
  private readonly x: Float32Array;
  private readonly z: Float32Array;
  /** Where in a step (rad), how big the steps are (0 standing … 1), and the speed, eased (m/s). */
  readonly phase: Float32Array;
  readonly step: Float32Array;
  private readonly v: Float32Array;
  /** How far they sit (0 standing … 1), eased. */
  readonly sit: Float32Array;

  constructor(slots: number) {
    this.id = new Uint32Array(slots);
    this.x = new Float32Array(slots);
    this.z = new Float32Array(slots);
    this.phase = new Float32Array(slots);
    this.step = new Float32Array(slots);
    this.v = new Float32Array(slots);
    this.sit = new Float32Array(slots);
  }

  /** How far the person in slot s sits, `down` when they do: before `at` is told who it is. */
  sits(s: number, id: number, down: boolean, dt: number): number {
    const to = down ? 1 : 0;
    if (this.id[s] !== id) this.sit[s] = to;
    else {
      const by = dt / SIT_S;
      const d = to - this.sit[s]!;
      this.sit[s] = Math.abs(d) <= by ? to : this.sit[s]! + Math.sign(d) * by;
    }
    const u = this.sit[s]!;
    return u * u * (3 - 2 * u);
  }

  /** The person in slot s is drawn at (x, z) now; `rate`: steps at their usual pace (rad/s), `dt` since last (s). */
  at(
    s: number,
    id: number,
    x: number,
    z: number,
    walks: boolean,
    rate: number,
    usual: number,
    dt: number,
  ): void {
    if (this.id[s] !== id) {
      this.id[s] = id;
      this.phase[s] = (id % 97) * 0.37;
      this.step[s] = walks ? 1 : 0;
      this.v[s] = walks ? USUAL_V * usual : 0;
    } else if (dt > 0) {
      const v = Math.hypot(x - this.x[s]!, z - this.z[s]!) / dt;
      const k = Math.min(1, EASE * dt);
      if (v < JUMP_V) this.v[s] = this.v[s]! + (v - this.v[s]!) * k;
      // (small steps are quick for their speed)
      const pace = Math.min(1.4, Math.sqrt(this.v[s]! / (USUAL_V * usual)));
      // (as big as the ground they cover, so the foot that stands does not slide)
      const to = Math.min(1, this.v[s]! / (USUAL_V * usual) / Math.max(pace, 0.1));
      this.step[s] = this.step[s]! + ((to < 0.2 ? 0 : to) - this.step[s]!) * k;
      this.phase[s] = (this.phase[s]! + rate * pace * Math.min(dt, 0.25)) % (Math.PI * 2);
    }
    this.x[s] = x;
    this.z[s] = z;
  }
}
