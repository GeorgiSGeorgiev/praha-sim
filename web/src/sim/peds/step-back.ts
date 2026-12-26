// A person standing still in a vehicle's way steps back out of it, anywhere (user 2026-12-09: trams
// waited for minutes for people standing at a platform edge or a kerb beside the rails, and "trams have
// the advantage and people should move away"). On shared surfaces make-room.ts moves walkers to the
// edge; this covers everyone else (waiting at a kerb, at a stop, in a pose, walking a footway over the
// rails) who has been nudged by a vehicle (AgentPool.nudge, set by transit and traffic). The offset eases back once the
// vehicle has gone.
import { kindLook } from '../kinds';
import type { SimWorld } from '../world';
import type { Walkers } from './walkers';

/** A nudge this many ticks old or newer counts. */
const NUDGE_TICKS = 10;
/** Clearance kept from the vehicle's side (m). */
const CLEAR_M = 0.7;
/** Stepping speed (m/s) and the most a person steps back (m). */
const STEP_MPS = 1.4;
const MAX_ASIDE_M = 3;
/**
 * Who has stepped aside stays there until the vehicle is past, while their own place lies before it within this (m),
 * for at most so many ticks after it last asked. (They used to come back as soon as they were out of its way, and were
 * in it again: a car stood a minute before the people who waited for their green on a corner drawn into its lane.)
 */
const BEFORE_M = 7;
const STAY_TICKS = 200;

/**
 * Adds person i's step-back offset to its walkway point pt (x pt[0], z pt[2]), updating it: out of the
 * nudging vehicle's path while nudged (standing or walking: one crossing in front of a tram hurries
 * off its track), back to 0 otherwise. `outward` (±1, 0 none): the side of the walkway away from its
 * road, for sidewalks. `allowed` false: no new step (the offset only eases back).
 */
export function stepBack(
  w: SimWorld,
  P: Walkers,
  i: number,
  pt: Float64Array,
  outward = 0,
  allowed = true,
): void {
  const slot = P.slot[i]!;
  const nudge = w.agents.nudge[slot]!;
  const nudged = nudge > 0 && w.tick - nudge <= NUDGE_TICKS;
  // nobody in the way and no offset left: nothing to do (nearly everyone, nearly always)
  if (!nudged && P.asideX[i] === 0 && P.asideZ[i] === 0) return;
  let tx = 0;
  let tz = 0;
  const v = w.agents.nudgeBy[slot]!;
  if (allowed && v >= 0 && (nudged || (w.tick - nudge < STAY_TICKS && before(w, v, pt[0]!, pt[2]!)))) {
    const x = pt[0]! + P.asideX[i]!;
    const z = pt[2]! + P.asideZ[i]!;
    const pos = w.agents.pos;
    const h = pos[v * 4 + 3]!;
    const hx = Math.cos(h);
    const hz = Math.sin(h);
    // signed distance from the nudging vehicle's centre line (its right is +): step out sideways
    const across = (z - pos[v * 4 + 2]!) * hx - (x - pos[v * 4]!) * hz;
    let side = across >= 0 ? 1 : -1;
    // on a sidewalk, always towards the buildings (away from its road's middle, `outward` the sign of
    // the right normal of the walkway's heading pt[3]): stepping the other way put people in the next
    // lane, in front of the cars there
    if (outward !== 0) {
      const ox = -Math.sin(pt[3]!) * outward;
      const oz = Math.cos(pt[3]!) * outward;
      if (-hz * side * ox + hx * side * oz < 0) side = -side;
    }
    const need = kindLook(w.agents.kind[v]!).width / 2 + CLEAR_M - across * side;
    tx = P.asideX[i]!;
    tz = P.asideZ[i]!;
    if (need > 0) {
      tx += -hz * side * need;
      tz += hx * side * need;
    }
    const m = Math.sqrt(tx * tx + tz * tz);
    if (m > MAX_ASIDE_M) {
      tx *= MAX_ASIDE_M / m;
      tz *= MAX_ASIDE_M / m;
    }
  }
  const dx = tx - P.asideX[i]!;
  const dz = tz - P.asideZ[i]!;
  const d = Math.sqrt(dx * dx + dz * dz);
  const step = STEP_MPS * w.dt;
  if (d > step) {
    P.asideX[i] = P.asideX[i]! + (dx * step) / d;
    P.asideZ[i] = P.asideZ[i]! + (dz * step) / d;
  } else {
    P.asideX[i] = tx;
    P.asideZ[i] = tz;
  }
  pt[0] = pt[0]! + P.asideX[i]!;
  pt[2] = pt[2]! + P.asideZ[i]!;
}

/** (x, z) lies in the way of vehicle v, right before it or beside it. */
function before(w: SimWorld, v: number, x: number, z: number): boolean {
  const A = w.agents;
  if (!A.id[v]) return false;
  const { length, width } = kindLook(A.kind[v]!);
  const h = A.pos[v * 4 + 3]!;
  const dx = x - A.pos[v * 4]!;
  const dz = z - A.pos[v * 4 + 2]!;
  const along = dx * Math.cos(h) + dz * Math.sin(h);
  const across = dz * Math.cos(h) - dx * Math.sin(h);
  return Math.abs(across) < width / 2 + CLEAR_M && along > -length / 2 - 0.5 && along < length / 2 + BEFORE_M;
}
