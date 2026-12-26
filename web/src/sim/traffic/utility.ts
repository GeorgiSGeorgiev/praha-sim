// Service vehicles at work (M5): garbage trucks stop along the kerb lane every GAP metres to empty
// bins (they hold their lane, as in Prague's narrow streets), machine sweepers crawl, gritters drive
// at a steady spreading speed. Which kinds drive when is the vehicle mix (mix.ts). Gaps, dwell times
// and speeds are estimates.
import { KIND } from '../kinds';
import type { SimWorld } from '../world';
import type { Links } from './links';
import type { Vehicles } from './vehicles';

/** A garbage truck stops every GAP_MIN_M plus up to GAP_SPAN_M, for DWELL_MIN_S plus up to DWELL_SPAN_S. */
const GAP_MIN_M = 35;
const GAP_SPAN_M = 50;
const DWELL_MIN_S = 25;
const DWELL_SPAN_S = 35;
/** Desired speed as a share of the street's: sweeping (about 10 km/h on a 30–50 km/h street), gritting. */
export const SWEEP_V0F = 0.3;
export const GRIT_V0F = 0.75;
export const WASH_V0F = 0.35;

export class Utility {
  /** Per agent slot: the hold point this module set (NaN none) and when the dwell there ends. */
  private readonly mine: Float32Array;
  private readonly until: Float32Array;
  /** Per agent slot: the link its next stop was planned on. */
  private readonly onLink: Int32Array;
  binStops = 0;

  constructor(capacity: number) {
    this.mine = new Float32Array(capacity).fill(NaN);
    this.until = new Float32Array(capacity).fill(NaN);
    this.onLink = new Int32Array(capacity).fill(-1);
  }

  tick(w: SimWorld, V: Vehicles, L: Links, t: number): void {
    let washers = 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const kind = V.kind[i]!;
      if (kind === KIND.sweeper) V.v0f[i] = SWEEP_V0F;
      else if (kind === KIND.gritter) V.v0f[i] = GRIT_V0F;
      // (washing where the flood left mud; on its way there it drives like the others)
      else if (kind === KIND.washer) {
        washers++;
        V.v0f[i] = w.flood.muddy(V.link[i]! >> 1, w.time) ? WASH_V0F : 1;
      } else if (kind === KIND.garbage) this.garbage(w, V, L, i, t);
    }
    w.flood.washers = washers;
  }

  /** The crew of the refuse lorry in this slot is emptying bins (its card). */
  emptying(slot: number): boolean {
    return !Number.isNaN(this.until[slot]!);
  }

  private garbage(w: SimWorld, V: Vehicles, L: Links, i: number, t: number): void {
    const slot = V.slot[i]!;
    const l = V.link[i]!;
    const held = V.hold[i]!;
    // a hold that is not ours (a scene) wins; ours is dropped with the link it was set on
    if (held !== Infinity && held !== this.mine[slot]) return;
    if (this.onLink[slot] !== l) {
      if (held === this.mine[slot]) V.hold[i] = Infinity;
      this.onLink[slot] = l;
      this.mine[slot] = NaN;
      this.until[slot] = NaN;
      // only on the kerb lane: the bins stand at the kerb
      if (V.lane[i] !== L.lanes[l]! - 1) return;
      const at = V.s[i]! + GAP_MIN_M + w.rng.next() * GAP_SPAN_M;
      if (at < L.length[l]! - 10) {
        V.hold[i] = at;
        this.mine[slot] = at;
      }
      return;
    }
    if (Number.isNaN(this.mine[slot]!)) return;
    if (Number.isNaN(this.until[slot]!)) {
      // standing at the stop: the crew empties the bins
      if (V.v[i]! < 0.3 && this.mine[slot]! - V.s[i]! < 4) {
        this.until[slot] = t + DWELL_MIN_S + w.rng.next() * DWELL_SPAN_S;
        this.binStops++;
      }
      return;
    }
    if (t < this.until[slot]!) return;
    // done: on to the next stop on this link, if there is room for one
    const at = V.s[i]! + GAP_MIN_M + w.rng.next() * GAP_SPAN_M;
    this.until[slot] = NaN;
    if (at < L.length[l]! - 10) {
      V.hold[i] = at;
      this.mine[slot] = at;
    } else {
      V.hold[i] = Infinity;
      this.mine[slot] = NaN;
    }
  }
}
