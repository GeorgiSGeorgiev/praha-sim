// Where each unit stands at a call scene (M6b Part 2, user 2026-12-18: "the police can block the fire
// engine"; engines "must not block each other"). Every unit used to stop 12 m behind the scene's point,
// each one queued behind the one before: a police car that came first stood in the engines' way. Now
// each unit gets its own stand as it nears the scene, on whichever side it comes from (the scene's link
// or its reverse): the first to come takes the stand furthest on, so the later ones stop behind it and
// never behind a parked unit they must pass; the police stand beyond the scene, where they close the
// street's far side, so they are never between the engines and the fire. (On a short street the stands
// begin at its end: they were all cut to that one spot, and the units queued behind each other.) A unit
// stands at the kerb on the building's side of the street (user 2026-12-22: "the fire engine parks too
// far away"), the opposite one too: the street is closed.
import { KIND } from '../kinds';
import { LANE_W, type Links } from './links';
import type { Site, Unit } from './scene-types';

/** Stands of engines, ladders and ambulances by order of arrival (m from the scene's point, + is on). */
export const STANDS_M = [14, 2, -10, -22, -34, -46];
/** From one stand to the next (m): a truck and room for its crew. */
const STAND_STEP_M = 12;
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
    // behind the unit that came before it; the police pass on beyond the scene while nobody stands there
    const tail = (sc.tail ??= [Infinity, Infinity]);
    const first = tail[side] === Infinity;
    const want = at + (first && u.kind === KIND.police ? POLICE_M : STANDS_M[0]!);
    const s = Math.min(want, ll - 2, tail[side]! - STAND_STEP_M);
    tail[side] = s;
    u.stand = s - at;
  }
  return Math.min(Math.max(at + u.stand, len), ll - 2);
}

/** Where across link l a unit stands at site sc: the middle of the outermost lane on the building's side. */
export function standLat(L: Links, sc: Site, l: number): number {
  const right = L.offset0[l]! + (L.lanes[l]! - 1) * LANE_W;
  if (!sc.side) return right;
  if ((l === sc.l ? sc.side : -sc.side) > 0) return right;
  // to the left: the outermost lane of the way back, or the innermost of a one-way street
  const r = l ^ 1;
  return L.valid[r] ? -(L.offset0[r]! + (L.lanes[r]! - 1) * LANE_W) : L.offset0[l]!;
}
