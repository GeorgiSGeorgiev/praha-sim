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
import { KIND, laneLength } from '../kinds';
import { LANE_W, type Links } from './links';
import type { Site, Unit } from './scene-types';
import type { Vehicles } from './vehicles';

/** Stands of engines, ladders and ambulances by order of arrival (m from the scene's point, + is on). */
export const STANDS_M = [14, 2, -10, -22, -34, -46];
/** Clear road between two units standing in the street (m): room for the crew and their gear. */
export const STAND_GAP_M = 3;
/** The first unit goes on at most this much further so that those behind it have room on a short street (m). */
const MAKE_ROOM_M = 25;
/** The police stand this far on beyond the scene (m). */
const POLICE_M = 38;
/** A unit takes its stand once it is this close to it on the scene's link (m). */
export const STAND_NEAR_M = 30;

/**
 * The s on link `l` where unit u's front stops at site sc (the scene, or a side of it), or NaN when l is
 * neither the scene's link nor its reverse. `mates` are the scene's units: the stand keeps STAND_GAP_M
 * from the body of every one that stands, or is about to stand, in this street, whichever way it came
 * (user 2026-12-22: "when the police arrived, it crashed into the fire engine"). It is asked for again
 * until the unit stands: one ahead may have stopped short of its own stand.
 */
export function standOn(
  L: Links,
  V: Vehicles,
  sc: Site,
  mates: readonly Unit[],
  u: Unit,
  l: number,
  len: number,
): number {
  const side = l === sc.l ? 0 : l === (sc.l ^ 1) ? 1 : -1;
  if (side < 0) return NaN;
  const ll = L.length[l]!;
  const at = side === 0 ? sc.s : ll - sc.s;
  if (u.stand === undefined) {
    // the first to come goes furthest on; the police pass on beyond the scene while nobody stands there
    let first = true;
    let behind = len;
    for (const m of mates) {
      if (m === u || (m.site ?? sc) !== (u.site ?? sc)) continue;
      if (m.vi >= 0 && V.alive[m.vi] && V.hold[m.vi] !== Infinity) first = false;
      else if (Number.isNaN(m.arrived)) behind += laneLength(m.kind) + STAND_GAP_M;
    }
    const want = at + STANDS_M[0]!;
    u.stand =
      first && u.kind === KIND.police ? POLICE_M : Math.min(Math.max(want, behind), want + MAKE_ROOM_M) - at;
  }
  let s = Math.min(at + u.stand, ll - 2);
  // back until its body is clear of the others' (each pass clears at least one of them)
  for (let k = 0; k <= mates.length; k++) {
    let moved = false;
    for (const m of mates) {
      const j = m.vi;
      if (m === u || j < 0 || !V.alive[j] || V.link[j]! >> 1 !== l >> 1 || V.hold[j] === Infinity) continue;
      const front = V.v[j]! < 0.3 && !Number.isNaN(m.arrived) ? V.s[j]! : Math.max(V.hold[j]!, V.s[j]!);
      // its body along l
      const a = V.link[j] === l ? front - V.len[j]! : ll - front;
      if (s > a - STAND_GAP_M && s - len < a + V.len[j]! + STAND_GAP_M) {
        s = a - STAND_GAP_M - 0.01;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return Math.max(s, 1);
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
