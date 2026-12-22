// How far a transit vehicle can go this tick (user 2026-12-09: trams are heavy and need longer to
// stop than cars, so they must start braking earlier and never run into the car ahead). It looks
// along its own track (a tram turning at a junction used to look straight on past its curve and
// swing onto a car's nose) as far as it travels this tick plus its braking distance, and advances
// no further than lets it still stop short of what it found at its service braking.
import { MODE, type TransitData } from '../data/transit';
import type { SimWorld } from '../world';
import { ShapeCursor } from './timetable';

/** One cursor for the walk (a worker runs one tick at a time). */
const cursor = new ShapeCursor();
/** Scratch: the end of the piece a straight one may be joined with. */
const c = new Float64Array(5);

/**
 * Braking (m/s²; estimates for typical vehicles, not measured Prague data): service braking, and
 * emergency braking (a tram's magnetic track brakes; a bus limited by standing passengers).
 */
const BRAKE: Record<number, [service: number, emergency: number]> = {
  [MODE.tram]: [1.3, 2.7],
  [MODE.bus]: [1.5, 4],
  [MODE.trolleybus]: [1.5, 4],
};
const BRAKE_RAIL: [number, number] = [0.8, 1.2];

/** Length of one straight piece of the look along a curved track (m). */
const PIECE_M = 4;
/** On a straight track the pieces are joined up to this long (m): fewer looks at the same corridor. */
const JOIN_M = 16;
/** ... while the track's heading stays within this of the piece's start (rad: 8 cm across in 16 m). */
const STRAIGHT_RAD = 0.005;
/**
 * A section is drawn as the chord between its ends, so on a curve its middle bulges inside the track
 * by its sagitta, len²/(8R) = len² · dθ / (8 · PIECE_M) for a heading change dθ over a piece; the look
 * widens by that much (at most SWEEP_MAX_M) and cars just inside a tight curve are seen (user 2026-12-09).
 */
const SWEEP_MAX_M = 1.5;

export function brakingOf(mode: number): [number, number] {
  return BRAKE[mode] ?? BRAKE_RAIL;
}

/**
 * Nearest obstacle (w.obstacles.ahead's arguments) along `shape` from distance `from` over `look`
 * metres, checked as straight pieces of PIECE_M (joined where the track is straight) following it. Returns the distance along the
 * track to it (Infinity: none; w.obstacles.found is its slot). `a` and `b` are scratch (5 floats).
 */
export function pathAhead(
  w: SimWorld,
  d: TransitData,
  shape: number,
  from: number,
  look: number,
  halfWidth: number,
  sectionLen: number,
  filter: number,
  sameDir: number,
  skip0: number,
  skip1: number,
  skip2: number,
  lvl: number,
  a: Float64Array,
  b: Float64Array,
): number {
  cursor.at(d, shape, from, a);
  for (let x = 0, len: number; x < look; x += len) {
    len = Math.min(PIECE_M, look - x);
    cursor.at(d, shape, from + x + len, b);
    while (len < JOIN_M && x + len < look && Math.abs(b[3]! - a[3]!) < STRAIGHT_RAD) {
      const more = Math.min(PIECE_M, look - x - len);
      cursor.at(d, shape, from + x + len + more, c);
      if (Math.abs(c[3]! - a[3]!) >= STRAIGHT_RAD) break;
      len += more;
      for (let k = 0; k < 4; k++) b[k] = c[k]!;
    }
    const dx = b[0]! - a[0]!;
    const dz = b[2]! - a[2]!;
    const h = dx * dx + dz * dz > 1e-6 ? Math.atan2(dz, dx) : a[3]!;
    let dth = Math.abs(b[3]! - a[3]!) % (2 * Math.PI);
    if (dth > Math.PI) dth = 2 * Math.PI - dth;
    const sweep = Math.min(SWEEP_MAX_M, (sectionLen * sectionLen * dth) / (8 * PIECE_M));
    const g = w.obstacles.ahead(
      a[0]!,
      a[2]!,
      h,
      len,
      halfWidth + sweep,
      filter,
      sameDir,
      skip0,
      skip1,
      skip2,
      lvl,
    );
    if (g < Infinity) return x + g;
    for (let k = 0; k < 4; k++) a[k] = b[k]!;
  }
  return Infinity;
}

/** Distance along `shape` from `from` to where it comes within `r` m of (x, z), up to `look` m (Infinity: not). */
export function pathReaches(
  d: TransitData,
  shape: number,
  from: number,
  look: number,
  x: number,
  z: number,
  r: number,
  a: Float64Array,
): number {
  for (let s = 0; s <= look; s += 1.5) {
    cursor.at(d, shape, from + s, a);
    if ((a[0]! - x) ** 2 + (a[2]! - z) ** 2 < r * r) return s;
  }
  return Infinity;
}

/**
 * The farthest a vehicle may move in `dt` s with `room` metres to where it must stand, so that it can
 * still stop there braking at `brake` m/s² (the safe speed of Gipps' car-following model with a
 * standing leader).
 */
export function safeStep(room: number, dt: number, brake: number): number {
  if (room <= 0) return 0;
  const bdt = brake * dt;
  return Math.min(room, (-bdt + Math.sqrt(bdt * bdt + 2 * brake * room)) * dt);
}
