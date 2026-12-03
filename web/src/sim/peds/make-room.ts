// People on a surface they share with vehicles (living streets, pedestrian zones that delivery vans and
// taxis may enter) keep to its sides, and when a vehicle comes near they step to the edge and let it
// pass, in YIELD_P of the encounters (user 2026-12-03: "at the moment a car approaches, the pedestrians
// should make room for the car 80% of the time"). The rest stay where they are, and the vehicle waits
// behind them (traffic senses people ahead, sim/obstacles.ts).
import { WALK } from '../data/peds';
import type { SimWorld } from '../world';
import type { Walkers } from './walkers';

export const YIELD_P = 0.8;
/** A vehicle this close (m) to a person on a shared surface is an encounter. */
const NEAR_M = 14;
/** Shared surfaces: people walk at least this share of the half-width out from the middle (0–1). */
const SIDE_MIN = 0.5;
/** Clearance kept from the surface's edge when stepping aside (m). */
const EDGE_M = 0.4;
/** Look for vehicles every this many ticks per person. */
const CHECK_EVERY = 3;

const NONE = 0;
const STEP_ASIDE = 1;
const STAY = 2;

/** True for walkway types vehicles also drive on. */
export function shared(type: number): boolean {
  return type === WALK.living || type === WALK.pedestrian;
}

/**
 * Lateral position (m right of the edge's line) of person i on a shared surface `width` m wide,
 * from its own offset share `off` (−0.5…0.5): towards the sides, and at the edge while it makes room.
 */
export function makeRoom(w: SimWorld, P: Walkers, i: number, off: number, width: number): number {
  const side = off >= 0 ? 1 : -1;
  const half = width / 2;
  const lat = side * half * (SIDE_MIN + (1 - SIDE_MIN) * Math.min(1, Math.abs(off) * 2));
  if ((w.tick + i) % CHECK_EVERY === 0) {
    const near = w.obstacles.vehicleNear(P.dispX[i]!, P.dispZ[i]!, NEAR_M);
    if (!near) P.room[i] = NONE;
    else if (P.room[i] === NONE) P.room[i] = w.rng.next() < YIELD_P ? STEP_ASIDE : STAY;
  }
  if (P.room[i] !== STEP_ASIDE) return lat;
  return side * Math.max(Math.abs(lat), half - EDGE_M);
}
