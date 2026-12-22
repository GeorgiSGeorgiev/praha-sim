// A tram breaks down (M6 Part 6; emergency_rules.yaml rule-tram-breakdown-dpp): it stops where it is
// and every tram behind it on that track holds (hold.ts: nothing drives through a tram). After
// DIVERT_S the dispatchers divert the lines: the track is closed at the tram (a tram closure), so the
// trams behind hold at their last stop and, after transit/closed.ts DIVERT_S, end there with a
// replacement bus asked for. Then a recovery tram comes, couples up
// and pulls it away (recovery.ts); the track opens as they set off. Game time throughout (trams run on the timetable's clock); all times are estimates.
import { CLOSE_TRAM, REASON } from '../closures';
import { EVENT, STAGE, type SimEvent } from '../protocol';
import type { TransitData } from '../data/transit';
import type { SimWorld } from '../world';
import { Recovery, TOW } from './recovery';

/** The lines are diverted this long after the breakdown (game s): short, an estimate. */
export const DIVERT_S = 10 * 60;
/**
 * The recovery tram comes this long after it (game s): typical_clear_time_min 20–60, an estimate; at slow
 * clock speeds after SOON_S seconds of the trams' own time, so one need not wait (user 2026-12-22: "dealt
 * with fast").
 */
export const CLEAR_S = 20 * 60;
const SOON_S = 30;
/** The closure round the broken tram: half-width (m). */
const CLOSE_HW_M = 8;

export class TramBreakdown {
  /** The broken trip's key (-1: none), where it stands (m along its shape) and drawn (x, z). */
  key = -1;
  s = 0;
  x = 0;
  z = 0;
  readonly recovery = new Recovery();
  private ran = 0;
  private soon = SOON_S;
  private divertAt = 0;
  private clearAt = 0;
  private closure = -1;
  private row: SimEvent | null = null;
  started = 0;
  cleared = 0;
  /** Taken away by a recovery tram (the others faded out where they stood). */
  towed = 0;

  get active(): boolean {
    return this.key >= 0;
  }

  start(
    w: SimWorld,
    key: number,
    s: number,
    x: number,
    z: number,
    clearS?: number,
    divertS = DIVERT_S,
  ): void {
    this.key = key;
    this.s = s;
    this.x = x;
    this.z = z;
    this.divertAt = w.time + divertS * 1000;
    this.clearAt = w.time + (clearS ?? CLEAR_S) * 1000;
    this.ran = 0;
    this.soon = clearS === undefined ? SOON_S : Infinity;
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

  /** Steps the breakdown (`step`: s of the trams' time); returns the key to take off once cleared, else -1. */
  tick(w: SimWorld, owner: number, d: TransitData, step: number): number {
    if (this.key < 0) return -1;
    this.ran += step;
    const R = this.recovery;
    if (this.closure < 0 && w.time >= this.divertAt && R.phase !== TOW.pulling) {
      this.closure = w.closures.add(REASON.breakdown, CLOSE_TRAM, [this.x, this.z], CLOSE_HW_M, w.calls.now);
      if (this.row) this.row.stage = STAGE.onSite;
    }
    if (R.phase !== TOW.none) {
      const was = R.phase;
      this.s = R.tick(w, d, this.s, step);
      if (Number.isNaN(this.s)) return this.end(w);
      if (R.phase === TOW.pulling && was !== TOW.pulling) {
        // they are off: the track is free again behind them
        if (this.closure >= 0) w.closures.remove(this.closure);
        this.closure = -1;
        this.towed++;
      }
    } else if (w.time >= this.clearAt || this.ran >= this.soon) {
      const shape = d.patShape[d.profPattern[d.tripProfile[this.key >> 1]!]!]!;
      if (!R.start(w, owner, d, shape, this.s)) return this.end(w);
    }
    if (w.tick % 10 === 0) this.board(w);
    return -1;
  }

  /** Ends it (cleared, or the trip left the timetable); returns the key to tow off. */
  end(w: SimWorld): number {
    const key = this.key;
    if (key < 0) return -1;
    if (this.closure >= 0) w.closures.remove(this.closure);
    if (this.row) w.events.remove(this.row.id);
    this.recovery.end(w);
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
    r.items.push(
      Math.max(0, Math.round((this.divertAt - w.time) / 1000)),
      Math.max(0, r.age),
      this.recovery.phase,
    );
    w.events.set(r);
  }
}
