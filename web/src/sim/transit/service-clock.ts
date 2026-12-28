// The clock the transit timetable runs on (user 2026-12-22). Transit used to follow the game clock, which
// runs 60 times faster than cars, people and the traffic lights at 1x: a tram every four minutes became
// one every four seconds at junctions whose lights take 80 s a cycle. Trams piled up through every
// junction, stood on the crossings, and people and cars had no way round them. Now transit moves in
// agent seconds like everything else, and the timetable supplies how many vehicles are out at the game
// hour: when the service at the game time differs clearly from the one running, the clock moves there.
// In real time both clocks agree and every vehicle is exactly where the timetable has it.
import { REAL_TIME } from '../../core/clock';
import type { SimWorld } from '../world';

/** The service (vehicles out) may differ by this factor before the clock moves to the game time ... */
const LEVEL_RATIO = 1.35;
/** ... and by at least this many vehicles. */
const LEVEL_MIN = 8;
/** Ticks between looks at the service level, and the fewest between two moves. */
const CHECK_TICKS = 50;
const MOVE_TICKS = 300;
/** In real time the clocks agree to this (ms). */
const LOCK_MS = 500;

export class ServiceClock {
  /** Transit time (epoch ms), and how far it moved this tick (s). */
  t = NaN;
  step = 0;
  /** This tick the clock jumped with the game clock (a time slider: everything is placed anew). */
  jumped = false;
  /** This tick it moved to another service: by this many ms (0: it did not). */
  moved = 0;
  /** Moves so far (stats). */
  moves = 0;
  private last = NaN;
  private movedAt = -MOVE_TICKS;

  /** `level`: vehicles out at a time (epoch ms). */
  tick(w: SimWorld, level: (time: number) => number): void {
    const game = Math.abs(w.time - this.last) / 1000;
    this.last = w.time;
    this.moved = 0;
    // (a frame of half a second is half a minute of game time: every tram of the city was put down anew, and whoever
    // rode along stood in the street, 2026-12-28)
    this.jumped = Number.isNaN(game) || (!w.drifted && game > Math.max(30, 3 * 0.1 * 60 * w.speed));
    if (this.jumped) {
      this.t = w.time;
      this.step = game;
      return;
    }
    const real = w.speed > 0 && w.speed <= REAL_TIME;
    if (real && Math.abs(w.time - game * 1000 - this.t) <= LOCK_MS) {
      this.t = w.time;
      this.step = game;
      return;
    }
    this.step = w.speed > 0 ? w.dt : 0;
    this.t += this.step * 1000;
    if (real) return this.move(w);
    if (w.tick % CHECK_TICKS !== 0 || w.tick - this.movedAt < MOVE_TICKS) return;
    const now = level(this.t);
    const due = level(w.time);
    if (Math.abs(now - due) >= LEVEL_MIN && Math.max(now, due) > LEVEL_RATIO * Math.min(now, due))
      this.move(w);
  }

  private move(w: SimWorld): void {
    this.moved = w.time - this.t;
    this.t = w.time;
    this.movedAt = w.tick;
    this.moves++;
  }
}
