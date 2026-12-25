// Vehicles are solid to people (user 2026-12-24: "they walk through vehicles"): nobody steps into the body of a
// car, bus or tram. They walk round one that stands, and are beside one that comes upon them.
import { isSlowKind } from '../kinds';
import { FLAG_PARKED } from '../protocol';
import type { SimWorld } from '../world';
import { felt } from './walking';
import type { Walkers } from './walkers';

/** From a vehicle's side to the middle of a person (m), and what counts as in it. */
const CLEAR_M = 0.32;
const TOUCH_M = 0.24;
const KEEP_M = 0.42;
/** So long (s) along bodies one way round, then the other. */
const OTHER_WAY_S = 14;
/** A vehicle slower than this stands (m/s): one walks round it. */
const STANDS_V = 0.3;
/** Out of the way of one that has come upon them (m/s). */
const JUMP_V = 3;

/**
 * Person i has just stepped from (x0, z0) to their drawn place, on the way to (tx, tz): out of any vehicle
 * there again, on the side they came from, and along it towards the nearer way round. True if one was there.
 */
export function keepOut(
  w: SimWorld,
  P: Walkers,
  i: number,
  x0: number,
  z0: number,
  tx: number,
  tz: number,
  dt: number,
): boolean {
  // (going round one already they keep along it: else a step off and a step back, over and over)
  const along = P.feelT[i]! > 0 && P.car[i] !== 0;
  if (!along) {
    P.car[i] = 0;
    P.carT[i] = 0;
  }
  const s = bodyAt(w, P, i, P.dispX[i]!, P.dispZ[i]!, along ? KEEP_M : TOUCH_M, -1);
  if (s < 0) return false;
  clearOf(w, P, i, s, x0, z0, tx, tz, dt);
  // (the next one in the row, or in the corner between two: round that one, the same way)
  const s2 = bodyAt(w, P, i, P.dispX[i]!, P.dispZ[i]!, TOUCH_M, s);
  if (s2 >= 0) clearOf(w, P, i, s2, x0, z0, tx, tz, dt);
  felt(P, i, P.dispX[i]! - x0, P.dispZ[i]! - z0, dt);
  if (!P.car[i]) P.car[i] = 2;
  return true;
}

/** The vehicle somebody at (x, z) touches, `r` metres wide each way (not `skip`), or -1. */
function bodyAt(w: SimWorld, P: Walkers, i: number, x: number, z: number, r: number, skip: number): number {
  const slot = P.slot[i]!;
  const lvl = w.agents.level[slot]!;
  const s = w.obstacles.hits(x, z, 0, r, r, 3, slot, skip, -1, lvl);
  if (s >= 0) return isSlowKind(w.agents.kind[s]!) ? -1 : s;
  return lvl === 0 ? w.obstacles.parkedAt(x, z, r, skip) : -1;
}

/** Person i, who came from (x0, z0), out of the body of vehicle s and on round it. */
function clearOf(
  w: SimWorld,
  P: Walkers,
  i: number,
  s: number,
  x0: number,
  z0: number,
  tx: number,
  tz: number,
  dt: number,
): void {
  const x = P.dispX[i]!;
  const z = P.dispZ[i]!;
  const O = w.obstacles;
  const pos = w.agents.pos;
  const cx = pos[s * 4]!;
  const cz = pos[s * 4 + 2]!;
  const c = Math.cos(pos[s * 4 + 3]!);
  const n = Math.sin(pos[s * 4 + 3]!);
  const HL = O.half[s]! + CLEAR_M;
  const HW = O.halfW[s]! + CLEAR_M;
  let a = (x - cx) * c + (z - cz) * n;
  let b = (z - cz) * c - (x - cx) * n;
  const a0 = (x0 - cx) * c + (z0 - cz) * n;
  const b0 = (z0 - cz) * c - (x0 - cx) * n;
  const ta = (tx - cx) * c + (tz - cz) * n;
  const tb = (tz - cz) * c - (tx - cx) * n;
  const goes = (w.agents.flags[s]! & FLAG_PARKED) !== FLAG_PARKED && w.agents.vel[s]! > STANDS_V;
  const out = Math.abs(b0) >= HW - 0.1 || Math.abs(a0) >= HL - 0.1;
  // the end or the side: where they came from; else the nearest (a moving one is left sideways)
  const atEnd = out ? Math.abs(a0) - HL > Math.abs(b0) - HW : !goes && HL - Math.abs(a) < HW - Math.abs(b);
  const step = (P.v[i]! * 0.8 + 0.1) * dt;
  if (atEnd) {
    a = (a0 < 0 ? -1 : 1) * HL;
    b = b0;
    if (!goes) b += way(P, i, round(b, tb, HW + 0.1), a0 < 0 ? -1 : 1, dt) * step;
  } else {
    b = (b0 < 0 ? -1 : 1) * HW;
    a = a0;
    // (their place is on this side: along with it; else to the end that is the shorter way)
    const over = tb * b0 < 0 || Math.abs(tb) < HW - 0.1;
    if (over ? !goes : true)
      a += over
        ? way(P, i, round(a, ta, HL + 0.1), b0 < 0 ? 1 : -1, dt) * step
        : Math.max(-step, Math.min(step, ta - a));
  }
  let mx = cx + a * c - b * n - x0;
  let mz = cz + a * n + b * c - z0;
  const m = Math.hypot(mx, mz);
  const most = (out ? P.v[i]! * 1.8 + 0.3 : JUMP_V) * dt;
  if (m > most) {
    mx *= most / m;
    mz *= most / m;
  }
  P.dispX[i] = x0 + mx;
  P.dispZ[i] = z0 + mz;
}

/** Which way (±1) round a body that reaches from -h to h, from `at` to `to`. */
const round = (at: number, to: number, h: number): number =>
  Math.abs(h - at) + Math.abs(h - to) <= Math.abs(h + at) + Math.abs(h + to) ? 1 : -1;

/**
 * The way (±1) person i goes along this side of a body: `near`, the shorter one, at first; then they keep going round
 * the same way, also when the next car stands close behind it (from one to the other and back, for ever, in a row
 * of parked cars). `turn`: which way that is seen from above. No way through for long: the other way round.
 */
function way(P: Walkers, i: number, near: number, turn: number, dt: number): number {
  if (P.car[i] === 0 || P.car[i] === 2) P.car[i] = near * turn;
  P.carT[i] = P.carT[i]! + dt;
  if (P.carT[i]! > OTHER_WAY_S) {
    P.carT[i] = 0;
    P.car[i] = -P.car[i]!;
  }
  return P.car[i]! * turn;
}
