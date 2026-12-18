// A tram breaks down (M6 Part 6; emergency_rules.yaml rule-tram-breakdown-dpp): it stops where it is
// and every tram behind it on that track holds (hold.ts: nothing drives through a tram). After
// DIVERT_S the dispatchers divert the lines: the track is closed at the tram (a tram closure), so the
// trams behind hold at their last stop and, after transit/closed.ts DIVERT_S, end there with a
// replacement bus asked for. After the clearing time the tram is towed off (it fades out) and the
// track opens. Game time throughout (trams run on the timetable's clock); all times are estimates.
import { CLOSE_TRAM, REASON } from '../closures';
import { EVENT, STAGE, type SimEvent } from '../protocol';
import type { SimWorld } from '../world';

/** The lines are diverted this long after the breakdown (game s): divert_after_min 15, an estimate. */
export const DIVERT_S = 15 * 60;
/** Cleared (towed off) this long after it (game s): typical_clear_time_min 20–60, an estimate. */
export const CLEAR_S = 40 * 60;
/** The closure round the broken tram: half-width (m). */
const CLOSE_HW_M = 8;

export class TramBreakdown {
  /** The broken trip's key (-1: none), where it stands (m along its shape) and drawn (x, z). */
  key = -1;
  s = 0;
  x = 0;
  z = 0;
  private divertAt = 0;
  private clearAt = 0;
  private closure = -1;
  private row: SimEvent | null = null;
  started = 0;
  cleared = 0;

  get active(): boolean {
    return this.key >= 0;
  }

  start(
    w: SimWorld,
    key: number,
    s: number,
    x: number,
    z: number,
    clearS = CLEAR_S,
    divertS = DIVERT_S,
  ): void {
    this.key = key;
    this.s = s;
    this.x = x;
    this.z = z;
    this.divertAt = w.time + divertS * 1000;
    this.clearAt = w.time + clearS * 1000;
    this.closure = -1;
    this.started++;
    const id = w.events.newId();
    this.row = {
      id,
      kind: EVENT.tramBreakdown,
      x,
      z,
      stage: STAGE.reported,
      level: 0.3,
      units: 0,
      onSite: 0,
      age: 0,
      items: [],
    };
    this.board(w);
  }

  /** How far trip `key` may go: the broken tram stays where it stopped. */
  limit(key: number, lim: number): number {
    return key === this.key ? Math.min(lim, this.s) : lim;
  }

  /** Steps the breakdown; returns the key to tow off (fade out) once cleared, else -1. */
  tick(w: SimWorld): number {
    if (this.key < 0) return -1;
    if (this.closure < 0 && w.time >= this.divertAt) {
      this.closure = w.closures.add(REASON.breakdown, CLOSE_TRAM, [this.x, this.z], CLOSE_HW_M, w.calls.now);
      if (this.row) this.row.stage = STAGE.onSite;
    }
    if (w.time >= this.clearAt) return this.end(w);
    if (w.tick % 10 === 0) this.board(w);
    return -1;
  }

  /** Ends it (cleared, or the trip left the timetable); returns the key to tow off. */
  end(w: SimWorld): number {
    const key = this.key;
    if (key < 0) return -1;
    if (this.closure >= 0) w.closures.remove(this.closure);
    if (this.row) w.events.remove(this.row.id);
    this.closure = -1;
    this.row = null;
    this.key = -1;
    this.cleared++;
    return key;
  }

  private board(w: SimWorld): void {
    const r = this.row;
    if (!r) return;
    r.age = Math.round((this.clearAt - w.time) / 1000);
    r.items.length = 0;
    r.items.push(Math.max(0, Math.round((this.divertAt - w.time) / 1000)), r.age);
    w.events.set(r);
  }
}
