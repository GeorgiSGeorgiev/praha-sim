// Where the height a vehicle drives at does not meet the street as drawn (the end of a tunnel ramp, a graded
// street beside a bare terrain cell), it went up or down a step of a metre or two at a stroke (user
// 2026-12-22). A step steeper than any street is taken over the next metres instead: the vehicle keeps the
// height it had and comes back to the ground as it drives on.

/** Steeper than this no street is (rise per metre). */
const SLOPE_MAX = 0.3;
/** The difference is made up over the distance driven, and slowly while standing (m per m, m per s). */
const PER_M = 0.16;
const PER_S = 0.25;
/** A larger step is another place, not a step in the road (m). */
const STEP_MAX_M = 3.6;
/** Further than this in one frame it was put somewhere else (m). */
const MOVE_MAX_M = 12;

export class StepEase {
  private readonly id: Uint32Array;
  private readonly frame: Uint32Array;
  private readonly x: Float32Array;
  private readonly z: Float32Array;
  private readonly y: Float32Array;
  /** Drawn height less the height wanted. */
  private readonly off: Float32Array;
  private now = 1;

  constructor(cap: number) {
    this.id = new Uint32Array(cap);
    this.frame = new Uint32Array(cap);
    this.x = new Float32Array(cap);
    this.z = new Float32Array(cap);
    this.y = new Float32Array(cap);
    this.off = new Float32Array(cap);
  }

  next(): void {
    this.now = (this.now + 1) >>> 0;
  }

  /** The height to draw slot s at, which wants to be at y; `dt`: seconds since the last frame. */
  at(s: number, id: number, x: number, y: number, z: number, dt: number): number {
    let off = 0;
    if (this.id[s] === id && this.frame[s] === (this.now - 1) >>> 0) {
      const d = Math.hypot(x - this.x[s]!, z - this.z[s]!);
      const step = y - this.y[s]!;
      off = this.off[s]!;
      const most = SLOPE_MAX * d + 0.02;
      if (d > MOVE_MAX_M || Math.abs(step) > STEP_MAX_M) off = 0;
      else {
        if (step > most) off -= step - most;
        else if (step < -most) off -= step + most;
        const back = PER_M * d + PER_S * dt;
        off = off > 0 ? Math.max(0, off - back) : Math.min(0, off + back);
        if (Math.abs(off) > STEP_MAX_M) off = 0;
      }
    }
    this.id[s] = id;
    this.frame[s] = this.now;
    this.x[s] = x;
    this.z[s] = z;
    this.y[s] = y;
    this.off[s] = off;
    return y + off;
  }
}
