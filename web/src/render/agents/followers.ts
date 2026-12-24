// How a dog and a pram move with the person they belong to (user 2026-12-24: they turned with their owner as
// one stiff piece). A dog walks by itself: it trots to where it would like to be, now ahead, now behind on the
// lead, and turns its own body. A pram is steered: person and pram come round together, slowly, and never
// spin while they stand. No three.js here, so the tests can watch it.

/** A dog's top speed (m/s) and how fast it turns (rad/s). */
const DOG_V = 3;
const DOG_TURN = 4.5;
/** It stays where it is while its place is no further off than this (m). */
const EASY_M = 0.28;
/** The lead (m); a dog left behind further than this was not seen for a while: it starts anew. */
export const LEAD_M = 1.9;
const LOST_M = 4;
/** A pram comes round this fast (rad/s) while it rolls, and only from this speed (m/s). */
const PRAM_TURN = 1.5;
const ROLLS = 0.25;

export function turn(a: number, to: number, most: number): number {
  const d = to - a - 2 * Math.PI * Math.round((to - a) / (2 * Math.PI));
  return a + Math.max(-most, Math.min(most, d));
}

export class Followers {
  private readonly id: Uint32Array;
  /** Where the owner was last (for how fast they go). */
  private readonly ox: Float32Array;
  private readonly oz: Float32Array;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly h: Float32Array;
  /** 0 standing … 1 walking, eased. */
  readonly gait: Float32Array;
  private t = 0;

  constructor(capacity: number) {
    this.id = new Uint32Array(capacity);
    const F = (): Float32Array => new Float32Array(capacity);
    [this.ox, this.oz, this.x, this.z, this.h, this.gait] = [F(), F(), F(), F(), F(), F()];
  }

  begin(dt: number): void {
    this.t = (this.t + dt) % 100000;
  }

  /** The dog of the person in slot s, who stands at (x, z) facing h. */
  dog(s: number, id: number, x: number, z: number, h: number, dt: number): void {
    const c = Math.cos(h);
    const n = Math.sin(h);
    // now ahead, now back, nearer and further to the side: each in its own time
    const p = (id % 251) * 0.7;
    const ahead = 0.45 + 0.6 * Math.sin(this.t * 0.31 + p) + 0.25 * Math.sin(this.t * 0.83 + 2 * p);
    const side = 0.62 + 0.16 * Math.sin(this.t * 0.47 + 3 * p);
    const tx = x + c * ahead - n * side;
    const tz = z + n * ahead + c * side;
    const far = Math.hypot(this.x[s]! - x, this.z[s]! - z);
    if (this.id[s] !== id || far > LOST_M) {
      this.id[s] = id;
      this.x[s] = tx;
      this.z[s] = tz;
      this.h[s] = h + 0.6 * Math.sin(p);
      this.gait[s] = 0;
      return;
    }
    if (dt <= 0) return;
    const dx = tx - this.x[s]!;
    const dz = tz - this.z[s]!;
    const d = Math.hypot(dx, dz);
    let v = 0;
    if (d > EASY_M || (this.gait[s]! > 0.4 && d > 0.1)) {
      const to = Math.atan2(dz, dx);
      this.h[s] = turn(this.h[s]!, to, DOG_TURN * dt);
      v = Math.min(DOG_V, 2.4 * d) * Math.max(0, Math.cos(to - this.h[s]!));
      this.x[s]! += Math.cos(this.h[s]!) * v * dt;
      this.z[s]! += Math.sin(this.h[s]!) * v * dt;
    }
    this.gait[s]! += (Math.min(1, v / 0.7) - this.gait[s]!) * Math.min(1, dt * 6);
    // the lead holds it
    const ex = this.x[s]! - x;
    const ez = this.z[s]! - z;
    const e = Math.hypot(ex, ez);
    if (e > LEAD_M) {
      this.x[s] = x + (ex / e) * LEAD_M;
      this.z[s] = z + (ez / e) * LEAD_M;
    }
  }

  /** The way a person with a pram in slot s faces, and the pram with them. */
  pram(s: number, id: number, x: number, z: number, h: number, dt: number): number {
    if (this.id[s] !== id || Math.hypot(this.ox[s]! - x, this.oz[s]! - z) > LOST_M) {
      this.id[s] = id;
      this.h[s] = h;
    } else if (dt > 0) {
      const v = Math.hypot(x - this.ox[s]!, z - this.oz[s]!) / dt;
      if (v > ROLLS) this.h[s] = turn(this.h[s]!, h, PRAM_TURN * dt * Math.min(1, v));
    }
    this.ox[s] = x;
    this.oz[s] = z;
    return this.h[s]!;
  }
}
