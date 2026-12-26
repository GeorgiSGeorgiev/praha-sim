// A zebra blocked by a traffic jam (M9 round 1, traffic step 6). People with green stood at the kerb as long as any
// vehicle's body lay across the straight way over, one green after another. Now they look for a gap: between two
// cars that stand, or behind the last one, wide enough for somebody who turns sideways, and go over there. Not past a
// tram or bus, which may set off, and only while the vehicles beside the gap stand still. The drivers see them
// (traffic/sense.ts) and do not move off until they are clear.
import { isTransit } from '../obstacles';
import { WALK, type PedData } from '../data/peds';
import type { Links } from '../traffic/links';
import type { SimWorld } from '../world';

/** Half the room somebody needs who squeezes through (m), and how far to each side the bodies there have to stand. */
const HALF_M = 0.36;
const LOOK_M = 1.3;
/** So far beside the middle of the zebra (m), in these steps. */
const REACH_M = 6;
/** ... towards a junction at most this far. */
const INTO_M = 1.2;
const STEP_M = 0.4;
/** Slower than this it stands (m/s). */
const STANDS_V = 0.1;
/** A gap found (or none) holds this many ticks for all who ask. */
const HOLDS_TICKS = 5;
/** Parked cars are asked for every so many metres across. */
const PARKED_M = 1.4;
/** Shorter pieces of pavement (m) are no place to wait for the next zebra. */
const CORNER_LEAST_M = 3;

export class ZebraGaps {
  /** Per walkway: where the gap is (m to the right of its line, seen along the edge; NaN none), and when it was looked for. */
  private readonly at: Float32Array;
  private readonly when: Int32Array;

  /** Per directed link: where one waits at its end (corner); -2 not looked at. */
  private readonly corners: Int32Array;

  constructor(
    private readonly d: PedData,
    private readonly L: Links,
  ) {
    this.corners = new Int32Array(L.n).fill(-2);
    this.at = new Float32Array(d.net.edgeCls.length).fill(NaN);
    this.when = new Int32Array(d.net.edgeCls.length).fill(-HOLDS_TICKS);
  }

  /**
   * Somebody who has come over crossing link l and must wait for the next zebra does so on the pavement of the corner
   * between them: the link that leads back there from it (-1 none).
   */
  corner(l: number): number {
    const was = this.corners[l]!;
    if (was !== -2) return was;
    const { d, L } = this;
    let best = -1;
    if (d.net.edgeCls[l >> 1] === WALK.crossing) {
      const n = L.to[l]!;
      for (let k = L.outStart[n]!; k < L.outStart[n + 1]!; k++) {
        const m = L.outList[k]!;
        if (d.net.edgeCls[m >> 1] === WALK.crossing || L.length[m]! < CORNER_LEAST_M || !L.valid[m ^ 1])
          continue;
        if (best < 0 || L.length[m]! > L.length[best]!) best = m;
      }
    }
    return (this.corners[l] = best < 0 ? -1 : best ^ 1);
  }

  /** The gap over crossing edge e, or NaN. */
  over(w: SimWorld, e: number): number {
    if (w.tick - this.when[e]! < HOLDS_TICKS) return this.at[e]!;
    this.when[e] = w.tick;
    let best = NaN;
    // (away from the junction first, and only a step towards it)
    const away = (w.zebraSide?.[e] ?? 0) > 0 ? -1 : 1;
    const back = w.zebraSide?.[e] ? INTO_M : REACH_M;
    for (let k = 0; k <= REACH_M / STEP_M && Number.isNaN(best); k++)
      if (this.free(w, e, away * k * STEP_M)) best = away * k * STEP_M;
      else if (k && k * STEP_M <= back && this.free(w, e, -away * k * STEP_M)) best = -away * k * STEP_M;
    this.at[e] = best;
    return best;
  }

  /** For somebody who walks link l. */
  lat(w: SimWorld, l: number): number {
    const at = this.over(w, l >> 1);
    return l & 1 ? -at : at;
  }

  private free(w: SimWorld, e: number, off: number): boolean {
    const net = this.d.net;
    const v0 = net.vertStart[e]!;
    const v1 = net.vertStart[e + 1]! - 1;
    const dx = net.vx[v1]! - net.vx[v0]!;
    const dz = net.vz[v1]! - net.vz[v0]!;
    const len = Math.hypot(dx, dz) || 1;
    const x = net.vx[v0]! - (dz / len) * off;
    const z = net.vz[v0]! + (dx / len) * off;
    const h = Math.atan2(dz, dx);
    const O = w.obstacles;
    if (O.ahead(x, z, h, len, HALF_M, 3, -2, -1, -1, -1) < len) return false;
    for (let s = PARKED_M / 2; s < len; s += PARKED_M)
      if (O.parkedAt(x + (dx / len) * s, z + (dz / len) * s, HALF_M) >= 0) return false;
    // those beside it, from both kerbs
    return (
      this.stands(w, O.ahead(x, z, h, len, LOOK_M, 3, -2, -1, -1, -1), len) &&
      this.stands(w, O.ahead(x + dx, z + dz, h + Math.PI, len, LOOK_M, 3, -2, -1, -1, -1), len)
    );
  }

  private stands(w: SimWorld, gap: number, len: number): boolean {
    const s = w.obstacles.found;
    return gap >= len || (w.agents.vel[s]! < STANDS_V && !isTransit(w.agents.kind[s]!));
  }
}
