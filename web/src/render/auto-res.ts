// The picture a little coarser while the frame rate is low (user 2026-12-30: slightly, hard to notice, with a switch).
// Only the number of pixels changes, never what is drawn or how detailed it is. Words of the page are not touched.

/** The steps: share of the full resolution, each way. */
export const RES_STEPS = [1, 0.9, 0.8] as const;
/** Slower than this (ms a picture, about 50 a second), a step down. */
export const SLOW_MS = 20;
/** Up again only if the next step would very likely stay faster than this. */
export const FAST_MS = 15;
/** Pictures looked at before a decision; the middle one counts, so one long picture says nothing. */
const SPAN = 60;
/** After a change: this long before the next (s), so that it cannot go to and fro. */
const REST_DOWN_S = 3;
const REST_UP_S = 20;

export class AutoRes {
  on = true;
  private step = 0;
  private readonly ms = new Float32Array(SPAN);
  private n = 0;
  private since = 0;

  /** Share of the full resolution now. */
  get share(): number {
    return RES_STEPS[this.on ? this.step : 0]!;
  }

  /** One more picture, `ms` after the one before it. True: `share` has changed. */
  frame(ms: number): boolean {
    if (!this.on) return false;
    this.since += ms / 1000;
    if (ms > 250) return false; // (the page slept, or something was loaded)
    this.ms[this.n++] = ms;
    if (this.n < SPAN) return false;
    this.n = 0;
    const mid = this.ms.sort()[SPAN >> 1]!;
    let to = this.step;
    if (mid > SLOW_MS && this.since > REST_DOWN_S) to = Math.min(RES_STEPS.length - 1, to + 1);
    else if (to > 0 && this.since > REST_UP_S && mid * (RES_STEPS[to - 1]! / RES_STEPS[to]!) ** 2 < FAST_MS)
      to--;
    if (to === this.step) return false;
    this.step = to;
    this.since = 0;
    return true;
  }

  /** Switched on or off by the user; it begins with the full picture. */
  set(on: boolean): void {
    this.on = on;
    this.step = this.n = this.since = 0;
  }
}
