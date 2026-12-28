// The closed ground of a film shoot (docs/film-shoots.md 6): a ring round the set and what its camera sees of the street,
// for the whole shoot. Only cast, crew and their things are inside. Shared by the simulation, the drawing and the tests.
import { insideRing } from '../edits/houses';
import type { StreetEventDef } from './street-events';

/** A chase shuts its streets this far beside its own half width (m): their pavements too. */
export const CHASE_SIDE_M = 3;
/** Points of `track` per place: x, z, half width. */
const TRACK = 3;

/** Higher or lower than this against the ground of the set (m) is a bridge over it, or a way under it. */
const LEVEL_M = 3;

/** Whether (x, z) is inside the cordon of a film; `y`: at that height (left out: on the ground). */
export function inCordon(d: StreetEventDef, x: number, z: number, y?: number): boolean {
  const base = d.y ?? d.floor;
  if (base === undefined ? false : y === undefined ? d.y !== undefined : Math.abs(y - base) > LEVEL_M)
    return false;
  if (d.cordon) return insideRing(d.cordon, x, z);
  const t = d.track;
  if (t)
    for (let k = 0; k < t.length; k += TRACK)
      if (Math.hypot(t[k]! - x, t[k + 1]! - z) < t[k + 2]! + CHASE_SIDE_M) return true;
  return !t && !!d.ground && insideRing(d.ground, x, z);
}
