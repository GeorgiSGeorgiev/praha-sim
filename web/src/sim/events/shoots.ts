// Film shoots that begin by themselves (docs/film-shoots.md 3): now and then one of those whose weather, season and time
// of day are there, never two at a time. It never changes the weather or the clock; what needs fog or snow at night is
// a rare find already, and is often passed over on top. How often is a guess of the game.
import type { Rng } from '../../core/rng';
import type { StreetEventDef } from '../../core/street-events';

/** Hours of the clock from one to the next, on average and at least; after a try without one that fits. */
const MEAN_H = 11;
const LEAST_H = 5;
const RETRY_H = 1.5;
/** A skip of the clock counts at most this much (h). */
const MAX_STEP_H = 0.25;
/** The films that are an easter egg, and how often one of them is taken when it could be. */
const RARE = /mission-impossible|bourne/;
const RARE_SHARE = 0.35;

export class AutoShoots {
  on = false;
  private wait = NaN;

  /** After `ms` of the clock: the one to begin now, or null. */
  next(
    ms: number,
    defs: readonly StreetEventDef[],
    rng: Rng,
    may: (d: StreetEventDef) => boolean,
  ): StreetEventDef | null {
    if (!this.on) return null;
    if (Number.isNaN(this.wait)) this.wait = LEAST_H + rng.next() * MEAN_H;
    this.wait -= Math.min(MAX_STEP_H, Math.max(0, ms / 3_600_000));
    if (this.wait > 0) return null;
    this.wait = RETRY_H;
    const can = defs.filter((d) => (d.pool === 'film' || d.pool === 'chase') && may(d));
    const rare = can.filter((d) => RARE.test(d.id));
    const rest = can.filter((d) => !RARE.test(d.id));
    const from = rare.length && rng.next() < RARE_SHARE ? rare : rest;
    if (!from.length) return null;
    this.wait = LEAST_H - Math.log(1 - rng.next()) * (MEAN_H - LEAST_H);
    return rng.pick(from);
  }
}
