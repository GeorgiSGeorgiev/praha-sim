// Where each unit stands at a call scene (M6b Part 2, user 2026-12-18: "the police can block the fire
// engine"; engines "must not block each other"). Every unit used to stop 12 m behind the scene's point,
// each one queued behind the one before: a police car that came first stood in the engines' way. Now
// each unit gets its own stand as it nears the scene, on whichever side it comes from (the scene's link
// or its reverse): the first to come takes the stand furthest on, so the later ones stop behind it and
// never behind a parked unit they must pass; the police stand beyond the scene, where they close the
// street's far side, so they are never between the engines and the fire.
import { KIND } from '../kinds';
import type { Links } from './links';
import type { Site, Unit } from './scene-types';

/** Stands of engines, ladders and ambulances by order of arrival (m from the scene's point, + is on). */
export const STANDS_M = [14, 2, -10, -22, -34, -46];
/** The police stand this far on beyond the scene (m). */
const POLICE_M = 38;
/** A unit takes its stand once it is this close to it on the scene's link (m). */
export const STAND_NEAR_M = 30;

/**
 * The s on link `l` where unit u's front stops at site sc (the scene, or a side of it), or NaN when l is neither the scene's
 * link nor its reverse. `len` is the unit's length.
 */
export function standOn(L: Links, sc: Site, u: Unit, l: number, len: number): number {
  const side = l === sc.l ? 0 : l === (sc.l ^ 1) ? 1 : -1;
  if (side < 0) return NaN;
  const ll = L.length[l]!;
  const at = side === 0 ? sc.s : ll - sc.s;
  if (u.stand === undefined) {
    const n = (sc.standN ??= [0, 0]);
    if (u.kind === KIND.police) u.stand = POLICE_M;
    else {
      u.stand = STANDS_M[Math.min(n[side]!, STANDS_M.length - 1)]!;
      n[side] = n[side]! + 1;
    }
  }
  return Math.min(Math.max(at + u.stand, len), ll - 2);
}
