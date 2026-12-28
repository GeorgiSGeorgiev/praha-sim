// How a person is drawn walking. Their place on the way (index.ts) goes ahead of them, and they walk after it as
// a body does: forward, the way they face, gaining and losing speed and turning over a few steps. Before M8 the
// drawn place was pulled to that point and turned to wherever it had just moved, almost at once, so every small
// change beside the way (somebody to pass, a new walkway, a vehicle) was a twitch (user 2026-12-25: "they wiggle
// left and right"). What they walk round (avoid.ts) only changes the way they want to go.
import { ARCH } from './archetypes';
import type { Solids } from './solids';
import type { Walkers } from './walkers';

/** Half the room a person needs (m); with a dog or a pram beside or before them more. */
const BODY_M = 0.3;
const BODY_WIDE_M = 0.6;
export const bodyOf = (arch: number): number =>
  arch === ARCH.dog || arch === ARCH.pram ? BODY_WIDE_M : BODY_M;

/** The place on the way is this far ahead of them (m; and m per m/s): who walks faster looks further. */
const LEAD_M = 0.35;
const LEAD_S = 0.4;
export const leadOf = (v: number): number => LEAD_M + LEAD_S * v;
/** From this much further behind it waits for them, and all the more to this (m). */
const LATE_M = 0.5;
const LATE_MOST_M = 1.8;

/** How much of their pace the place on the way of person i goes on at (1 … 0: they are held up). */
export function carrot(P: Walkers, i: number): number {
  const late = P.lag[i]! - leadOf(P.v[i]! * P.pace[i]!);
  return late <= LATE_M ? 1 : late >= LATE_MOST_M ? 0 : (LATE_MOST_M - late) / (LATE_MOST_M - LATE_M);
}

/** Faster than their pace to catch up, at most. */
const HASTE = 1.4;
/** Gaining and losing speed (m/s²; who is quicker does both quicker). */
const SPEED_UP = 1.6;
const BRAKE = 2.6;
/** Turning (rad/s): walking, and nearly standing; and how soon a turn begins and ends (rad/s²). */
const TURN = 2.2;
const TURN_SLOW = 3.2;
const TURN_UP = 14;
/** Slower than this (m/s) counts as nearly standing. */
const SLOW_V = 0.5;
/** Standing people set off for a place this far away (m), and are there this near to it. */
const START_M = 0.35;
const EAGER_M = 0.12;
const THERE_M = 0.06;
/** The last bit to a place one stands at is a small step to it, whichever way one faces (m). */
const SHUFFLE_M = 0.35;
/** They look this far past their place on the way (m). */
const PAST_M = 0.5;
/** Beyond this (m) the drawn position snaps (a spawn, a jump), it does not walk there. */
const SNAP_M = 30;
/** Nobody goes round a thing for a place nearer than this (m) behind it. */
const DETOUR_M = 1.5;
/** For so long (s) after touching something people feel their way along it. */
const FEEL_S = 0.4;
/** ... and about its corners (rad/s). */
const TURN_ABOUT = 4;
/** Steps of a longer tick (s). */
const STEP_S = 0.2;
const STEPS = 6;

/** Held this long (s): somebody who has lost their way. */
const LOST_S = 1e6;
export const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
/** (Math.hypot is many times slower.) */
const len = (a: number, b: number): number => Math.sqrt(a * a + b * b);
const near0 = (v: number, most: number): number => (v > most ? most : v < -most ? -most : v);

/** Person i appears at pt (x, y, z, heading), walking already or standing. */
export function put(P: Walkers, i: number, pt: Float64Array, walks: boolean): void {
  P.dispX[i] = pt[0]!;
  P.dispZ[i] = pt[2]!;
  P.dispH[i] = pt[3]!;
  P.toX[i] = pt[0]!;
  P.toZ[i] = pt[2]!;
  P.wishH[i] = pt[3]!;
  P.placed[i] = 1;
  P.lag[i] = 0;
  P.turn[i] = 0;
  P.feelT[i] = 0;
  P.goes[i] = walks ? 1 : 0;
  P.spd[i] = walks ? P.v[i]! * P.pace[i]! : 0;
}

/** Person i nobody sees goes straight after pt. */
export function chase(P: Walkers, i: number, pt: Float64Array, dt: number): void {
  const dx = pt[0]! - P.dispX[i]!;
  const dz = pt[2]! - P.dispZ[i]!;
  const d = Math.sqrt(dx * dx + dz * dz);
  const f = d > SNAP_M ? 1 : Math.min(1, ((P.v[i]! * 1.8 + 0.3) * dt) / Math.max(d, 1e-6));
  P.dispX[i] = P.dispX[i]! + dx * f;
  P.dispZ[i] = P.dispZ[i]! + dz * f;
  P.toX[i] = pt[0]!;
  P.toZ[i] = pt[2]!;
  P.lag[i] = 0;
  P.goes[i] = d > 0.005 ? 1 : 0;
  P.spd[i] = d > 0.005 ? P.v[i]! : 0;
  if (d > 0.05) P.dispH[i] = Math.atan2(dz, dx);
}

/**
 * Person i walks for dt seconds after their place on the way pt (x, y, z, heading). Walls, bridge parapets and
 * market stalls hold them off (`solids`; `y`: their height on a bridge, else NaN): they go round. `eager`: a
 * vehicle wants them to move, the smallest step counts. Returns whether they are on the move.
 */
export function walk(
  P: Walkers,
  i: number,
  pt: Float64Array,
  dt: number,
  solids: Solids | null = null,
  y = NaN,
  eager = false,
): boolean {
  if (!P.placed[i]) {
    put(P, i, pt, false);
    return false;
  }
  if (dt <= 0) return P.goes[i] === 1;
  const v = P.v[i]! * P.pace[i]!;
  // (does their place on the way go on, or do they walk up to it and stand?)
  const on = len(pt[0]! - P.toX[i]!, pt[2]! - P.toZ[i]!) > 0.2 * v * dt;
  P.toX[i] = pt[0]!;
  P.toZ[i] = pt[2]!;
  const n = dt > STEP_S ? Math.min(STEPS, Math.ceil(dt / STEP_S - 1e-6)) : 1;
  for (let k = 0; k < n; k++) stride(P, i, pt, v, dt / n, on, solids, y, eager);
  P.lag[i] = len(pt[0]! - P.dispX[i]!, pt[2]! - P.dispZ[i]!);
  return P.goes[i] === 1;
}

function stride(
  P: Walkers,
  i: number,
  pt: Float64Array,
  v: number,
  dt: number,
  on: boolean,
  solids: Solids | null,
  y: number,
  eager: boolean,
): void {
  const x = P.dispX[i]!;
  const z = P.dispZ[i]!;
  let dx = pt[0]! - x;
  let dz = pt[2]! - z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  if (dist > SNAP_M) {
    // (shut off from their way by a wall: they leave, fading, rather than jump back to it; placing.ts)
    P.heldT[i] = LOST_S;
    P.goes[i] = 0;
    return;
  }
  if (!P.goes[i]) {
    P.spd[i] = 0;
    P.turn[i] = 0;
    if (dist <= (eager ? EAGER_M : START_M)) return;
    P.goes[i] = 1;
  } else if (!on && dist < THERE_M) {
    P.goes[i] = 0;
    P.spd[i] = 0;
    return;
  }
  const shuffles = !on && dist < SHUFFLE_M;
  // the way they want to go: to a point a little past their place on the way, never back for it while it goes on
  const cp = Math.cos(pt[3]!);
  const sp = Math.sin(pt[3]!);
  let want = v * Math.min(HASTE, Math.sqrt(dist / leadOf(v)));
  if (on) {
    const along = dx * cp + dz * sp;
    const past = along < PAST_M && along > -SHUFFLE_M * 3 ? 2 * PAST_M - along : PAST_M;
    dx += cp * past;
    dz += sp * past;
    if (along < 0.3 && along > -SHUFFLE_M * 3) want = Math.min(want, v * 0.7);
  }
  P.wishH[i] = Math.atan2(dz, dx);
  const feels = P.feelT[i]! > 0;
  const to = shuffles ? P.wishH[i]! : P.wishH[i]! + P.dev[i]!;
  if (!shuffles) want *= P.slow[i]!;
  // (one turns first and walks then, and slows down for a sharp turn)
  let err = wrap(to - P.dispH[i]!);
  const off = Math.abs(err);
  if (!shuffles && !feels && off > 0.5) want *= Math.max(0, 1 - (off - 0.5) / 1.1);
  const quick = Math.max(1, v) * (eager ? 2 : 1);
  P.spd[i] = P.spd[i]! + Math.max(-BRAKE * quick * dt, Math.min(SPEED_UP * quick * dt, want - P.spd[i]!));
  const dir = shuffles ? to : feels ? feel(P, i, to, dt) : P.dispH[i]!;
  let step = P.spd[i]! * dt;
  if (feels) step = Math.max(step, 0.3 * v * dt);
  if (!on && step > dist) step = dist;
  let mx = Math.cos(dir) * step + P.sepX[i]! * dt;
  let mz = Math.sin(dir) * step + P.sepZ[i]! * dt;
  if (feels) P.feelT[i] = P.feelT[i]! - dt;
  if (solids) {
    if (solids.push(x, z, x + mx, z + mz, bodyOf(P.arch[i]!), y)) {
      const most = Math.max(step, 0.5 * v * dt);
      along(P, i, solids, pt[0]! - x, pt[2]! - z, dist, most, dt, y);
      mx = solids.x - x;
      mz = solids.z - z;
      // (a stall set up where they stand: out of it at a walk)
      const m = len(mx, mz);
      const cap = (v * 1.8 + 0.3) * dt;
      if (m > cap) {
        mx *= cap / m;
        mz *= cap / m;
      }
      P.dispX[i] = x + mx;
      P.dispZ[i] = z + mz;
      felt(P, i, mx, mz, dt);
      if (shuffles) return;
    } else if (P.heldT[i]! > 0) {
      P.heldT[i] = Math.max(0, P.heldT[i]! - 2 * dt);
      if (P.heldT[i] === 0) P.round[i] = 0;
    }
  }
  P.dispX[i] = x + mx;
  P.dispZ[i] = z + mz;
  if (shuffles) {
    P.turn[i] = 0;
    return;
  }
  if (P.feelT[i]! > 0) err = wrap(P.feelH[i]! - P.dispH[i]!);
  turnBy(P, i, err, P.spd[i]! < SLOW_V ? TURN_SLOW : TURN, dt);
}

/** Person i comes round by `err` at up to `most` rad/s, the turn beginning and ending softly. */
export function turnBy(P: Walkers, i: number, err: number, most: number, dt: number): void {
  const w = near0(err * 5, most);
  let t = P.turn[i]!;
  t += near0(w - t, TURN_UP * dt);
  if (t * err > 0 && Math.abs(t * dt) > Math.abs(err)) t = err / dt;
  P.turn[i] = t;
  P.dispH[i] = wrap(P.dispH[i]! + t * dt);
}

/** Person i has touched something and moved by (mx, mz) in dt: that is how it goes on for a moment. */
export function felt(P: Walkers, i: number, mx: number, mz: number, dt: number): void {
  const m = len(mx, mz);
  P.feelT[i] = FEEL_S;
  if (m > 0.15 * P.v[i]! * dt) P.feelH[i] = Math.atan2(mz, mx);
  else P.feelH[i] = P.dispH[i]!;
  if (dt > 0) P.spd[i] = Math.min(P.spd[i]!, m / dt);
}

/**
 * Which way somebody who feels their way along a thing goes on: as it went last, coming round to the way they
 * want (`to`), and about its corner when they are going round it (straight for it they would walk into it again).
 */
function feel(P: Walkers, i: number, to: number, dt: number): number {
  const at = P.feelH[i]!;
  const car = P.car[i]!;
  const about = P.round[i] || (car === 1 || car === -1 ? car : 0);
  let off = wrap(to - at);
  if (about && off * about < -0.5) off += 2 * Math.PI * about;
  return (P.feelH[i] = wrap(at + near0(off, TURN_ABOUT * dt)));
}

/** Held off by a solid: along it, the way that leads round it. The place come to is left in solids.x, z. */
function along(
  P: Walkers,
  i: number,
  S: Solids,
  dx: number,
  dz: number,
  dist: number,
  most: number,
  dt: number,
  y: number,
): void {
  const x = P.dispX[i]!;
  const z = P.dispZ[i]!;
  const got = len(S.x - x, S.z - z);
  const want = most < dist ? most : dist;
  if (dist < DETOUR_M) {
    // (their place is right behind it: they stay on this side, abreast of it)
    P.round[i] = 0;
    if (got < 0.5 * want) P.heldT[i] = P.heldT[i]! + dt;
    return;
  }
  if (!P.round[i] && got >= 0.5 * want) return;
  // straight against it: along it, the way that leads there, and the same way until nothing stands before them
  // any more (else they slide back into the corner); in a corner between two of them along the second one
  for (let k = 0; k < 3; k++) {
    const tx = -S.nZ;
    const tz = S.nX;
    if (!P.round[i]) P.round[i] = tx * dx + tz * dz >= 0 ? 1 : -1;
    const g = P.round[i]! * most;
    S.push(x, z, x + tx * g, z + tz * g, bodyOf(P.arch[i]!), y);
    if (!S.hit || len(S.x - x, S.z - z) > 0.3 * most) break;
  }
  P.heldT[i] = P.heldT[i]! + dt;
}
