// Vehicles are solid to people (user 2026-12-24: "they walk through vehicles"): nobody steps into the body of a
// car, bus or tram. They walk round one that stands, and are beside one that comes upon them.
import { isSlowKind } from '../kinds';
import type { SimWorld } from '../world';
import type { Walkers } from './walkers';

/** From a vehicle's side to the middle of a person (m), and what counts as in it. */
const CLEAR_M = 0.32;
const TOUCH_M = 0.24;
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
  const slot = P.slot[i]!;
  const x = P.dispX[i]!;
  const z = P.dispZ[i]!;
  const O = w.obstacles;
  const lvl = w.agents.level[slot]!;
  let s = O.hits(x, z, 0, TOUCH_M, TOUCH_M, 3, slot, -1, -1, lvl);
  const parked = s < 0 && lvl === 0;
  if (parked) s = O.parkedAt(x, z, TOUCH_M);
  if (s < 0 || isSlowKind(w.agents.kind[s]!)) return false;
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
  const goes = !parked && w.agents.vel[s]! > STANDS_V;
  const out = Math.abs(b0) >= HW - 0.1 || Math.abs(a0) >= HL - 0.1;
  // the end or the side: where they came from; else the nearest (a moving one is left sideways)
  const atEnd = out ? Math.abs(b0) < HW - 0.1 : !goes && HL - Math.abs(a) < HW - Math.abs(b);
  const step = (P.v[i]! * 0.8 + 0.1) * dt;
  if (atEnd) {
    a = (a0 < 0 ? -1 : 1) * HL;
    b = b0;
    if (!goes) b += round(b, tb, HW + 0.1) * step;
  } else {
    b = (b0 < 0 ? -1 : 1) * HW;
    a = a0;
    // (their place is on this side: along with it; else to the end that is the shorter way)
    const over = tb * b0 < 0 || Math.abs(tb) < HW - 0.1;
    if (over ? !goes : true)
      a += over ? round(a, ta, HL + 0.1) * step : Math.max(-step, Math.min(step, ta - a));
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
  return true;
}

/** Which way (±1) round a body that reaches from -h to h, from `at` to `to`. */
const round = (at: number, to: number, h: number): number =>
  Math.abs(h - at) + Math.abs(h - to) <= Math.abs(h + at) + Math.abs(h + to) ? 1 : -1;
