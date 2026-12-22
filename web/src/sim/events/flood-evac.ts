// Who leaves home before a flood (M6b Part 5): the residents of every building standing where the water
// would reach at the forecast peak without the barriers (the city clears those streets whether or not
// the barriers go up), over the first day after the warning (census residents; the pace is an estimate).
// Those near the camera are seen leaving (peds/gather.ts); the card counts them all.
import { wseAt, NEVER_Q, type FloodData } from '../data/flood';
import type { SimWorld } from '../world';

/** The first leave this long after the warning, the last this long after it (h; estimate). */
const FIRST_H = 4;
const LAST_H = 30;
/** Water this deep at the building (m) empties it. */
const DEPTH_M = 0.1;

export class FloodEvac {
  /** Buildings to empty (indices into w.flood.homes). */
  private readonly zone: number[] = [];
  people = 0;
  out = 0;

  /** The zone for a flood peaking at `peak` m³/s. */
  plan(w: SimWorld, d: FloodData, peak: number): void {
    this.clear(w);
    const h = w.flood.homes;
    if (!h) return;
    const at = new Map<number, number>();
    for (let i = 0; i < d.index.length; i++)
      if (d.wetQ[i]! !== NEVER_Q && d.wetQ[i]! <= peak) at.set(d.index[i]!, i);
    for (let b = 0; b < h.x.length; b++) {
      if (!h.people[b]) continue;
      const ix = Math.floor((h.x[b]! - d.x0) / d.cell);
      const iz = Math.floor((h.z[b]! - d.z0) / d.cell);
      if (ix < 0 || ix >= d.nx || iz < 0) continue;
      const i = at.get(iz * d.nx + ix);
      if (i === undefined || wseAt(d, d.chain[i]!, peak) - d.ground[i]! < DEPTH_M) continue;
      this.zone.push(b);
      this.people += h.people[b]!;
    }
  }

  /** `hours` after the warning. */
  tick(w: SimWorld, hours: number): void {
    const f = Math.min(1, Math.max(0, (hours - FIRST_H) / (LAST_H - FIRST_H)));
    this.out = Math.round(this.people * f);
    w.flood.leaving = f > 0 && f < 1 ? this.zone : [];
  }

  clear(w: SimWorld): void {
    this.zone.length = 0;
    this.people = 0;
    this.out = 0;
    w.flood.leaving = [];
  }
}
