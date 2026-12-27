// The soft top of the open two-seaters (M9 part 10): shut in the cold, in rain and at night in spring and autumn. It never
// changes from one picture to the next: it dissolves in or out in a few seconds, like everything that changes its look.
import type { KindLook } from '../../sim/kinds';
import { ModelBatch } from './batch';
import { softTopShape } from './car-bodies';

const MOVE_S = 4;

/** Would one drive with the roof open: warm, dry, no storm. */
export function roofOpen(month: number, hour: number, rain: number, temp: number): boolean {
  if (rain > 0.05 || month < 4 || month > 10) return false;
  return temp >= (hour > 8 && hour < 20 ? 14 : 19);
}

export class SoftTop {
  readonly batch = new ModelBatch(64, 'agents-d-soft-top', softTopShape());
  /** Set every frame by the app. */
  open = false;
  /** 1: shut. */
  shut = -1;

  begin(dt: number): void {
    this.batch.n = 0;
    const to = this.open ? 0 : 1;
    if (this.shut < 0) this.shut = to;
    const d = to - this.shut;
    this.shut += Math.sign(d) * Math.min(Math.abs(d), dt / MOVE_S);
  }

  put(
    look: KindLook,
    x: number,
    y: number,
    z: number,
    h: number,
    colors: Float32Array,
    k: number,
    f: number,
  ): void {
    const share = f * this.shut;
    if (share > 0.001) this.batch.push(look, x, y, z, h, colors, k, 0, share);
  }
}
