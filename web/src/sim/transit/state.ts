// Per-trip state of the transit system (split out of transit/index.ts): what hold() (hold.ts), entry()
// and place() (placing.ts) and the system's tick (index.ts) share. The constants of all four live here.
import type { TransitData } from '../data/transit';
import type { SimWorld } from '../world';
import { ShapeCursor } from './timetable';
import { MAX_SECTIONS } from './consists';
import { TrackClaims } from './claims';
import { StreetTransit } from './street';
import { FLAG_UNDERGROUND } from '../protocol';
import { TrackRights } from './track-rights';
import { MODE } from '../data/transit';
import { LEVEL_GROUND, LEVEL_RAIL, LEVEL_UNDER } from '../agents';
import { ServiceClock } from './service-clock';
import type { Signals } from '../traffic/signals';
import type { RailSignals } from './rail-signals';

export const DAY_S = 86400;
/** Clear distance a transit vehicle keeps to whatever is ahead on its track or lane (m). */
/** Two trams cross each other's path (and may resolve a mutual wait) above this heading difference. */
export const CROSS_MIN_RAD = 0.6;
export const MIN_GAP_M = 3;
/** Bodies this near (m) touch: a vehicle that could not stop stands this far from what it hit. */
export const CONTACT_M = 0.2;
/** A trip is given vehicles only with this much clear track (m) before and behind each section. */
export const SPAWN_CLEAR_M = 3;
/** Track space claimed ahead (claims.ts): at least, at most (m), and seconds of travel at the tram's pace. */
export const CLAIM_MIN_M = 6;
export const CLAIM_MAX_M = 160;
export const CLAIM_S = 3;
/** A vehicle stops this far short of track space another has claimed (m). */
export const CLAIM_CLEAR_M = 2;
/** Sections given vehicles in one tick that a new trip's are checked against (occupied()). */
export const FRESH_MAX = 512;
/** Tram stop lines laid per tick (samples along the shapes, ≈0.4 µs each: ≈4 ms; all in ≈2 s). */
export const RAIL_SAMPLES_PER_TICK = 10000;
/**
 * A ring of held vehicles is broken after this many ticks (a few seconds) and is at most RING_MAX
 * long: at Malostranská eight trams in two queues held each other for minutes (user 2026-12-17).
 */
export const RING_TICKS = 30;
/** Held for no longer than this (ticks), a tram counts as about to go. */
const SOON_TICKS = 30;
/** A tram enters a signalled junction only with this much free track past its stop line plus its length (m; the box, an estimate). */
export const BOX_M = 18;
export const RING_MAX = 32;
/** Catch-up speed above the timetable once the way is clear (m per game second). */
export const CATCH_UP_MPS = 3;
/** A vehicle due in view enters from out of view up to this far back on its route (m, entry()) … */
export const ENTRY_BACK_M = 400;
export const ENTRY_STEP_M = 8;
/** … with this much of its length behind its front out of view too (m: a coupled T3 pair). */
export const ENTRY_LEN_M = 30;
/** Speed of a held-up vehicle finishing its run after its timetable ended (m per game second). */
export const FINISH_MPS = 8;

/** The level a vehicle of `mode` moves on. */
export function levelOf(mode: number, under: boolean): number {
  return mode === MODE.rail ? LEVEL_RAIL : under ? LEVEL_UNDER : LEVEL_GROUND;
}

/** A finished train stands at its last stop in view at most this long (s), then it leaves. */
export const STAND_ON_S = 900;

/** A vehicle is at a stop with its front this near to it (m). */
const AT_STOP_M = 3;

export abstract class TransitState {
  data: TransitData | null = null;
  protected owner = 0;
  /** Per key (trip × 2 + day offset): agent slots of its sections (-1 = none). */
  protected slots = new Int32Array(0);
  protected seen = new Uint32Array(0);
  /** Per key: 1 while the trip is running (it is in `active`), with or without agents. */
  protected running = new Uint8Array(0);
  /** Section points of the trip being placed: x, y, z, heading, underground × MAX_SECTIONS. */
  protected readonly secPts = new Float64Array(MAX_SECTIONS * 5);
  protected active = new Int32Array(0);
  protected activeN = 0;
  protected gen = 0;
  protected midnight = NaN;
  protected nextMidnight = NaN;
  protected maskToday = 1;
  protected maskYesterday = 1;
  /** The clock the timetable runs on (service-clock.ts). */
  protected readonly clock = new ServiceClock();
  /** Per key: when its trip started (epoch ms, transit clock), for one still on its run after the clock moved; else NaN. */
  protected startAt = new Float64Array(0);
  /** Per key: 1 while it waits out of sight to join after the clock moved. */
  protected mute = new Uint8Array(0);
  /** Per trip: the tick up to which it is far from anything seen or simulated, and not looked at (SLEEP_M). */
  protected asleep = new Int32Array(0);
  /** ... unless this tick everybody is. */
  protected awake = true;
  protected readonly lastCam = new Float64Array(3);
  protected readonly pt = new Float64Array(5);
  /** Walks along one trip's shape (entry(), place()): the segment is kept between nearby points. */
  protected readonly cur = new ShapeCursor();
  protected readonly claims = new TrackClaims();
  protected readonly street = new StreetTransit();
  /** Which tram may use which piece of track (track-rights.ts). */
  protected rights: TrackRights | null = null;
  /** Trains claim apart from the trams and buses on the streets over them. */
  protected readonly railClaims = new TrackClaims();
  /** Per key: seconds a train has stood on at its last stop past its time (index.ts standOn). */
  protected stoodOn = new Float32Array(0);
  protected dropped = 0;
  /** Recent silent removals (left the buffer): [tick, x, z, camX, camZ] for tests and debugging. */
  protected readonly drops: number[][] = [];
  /** Front distance along the shape per key (timetable), for queries. */
  protected dist = new Float64Array(0);
  /** Per key: metres the vehicle is held behind its timetable position (queueing), ≥ 0. */
  protected lag = new Float32Array(0);
  /** Per key: front distance along the shape drawn last tick (valid while hasDrawn). */
  protected drawnS = new Float64Array(0);
  protected hasDrawn = new Uint8Array(0);
  /** Per key: game seconds the vehicle has stood held up. */
  protected heldS = new Float32Array(0);
  /** Per key: speed drawn last tick (m per game second), for its braking distance. */
  protected vel = new Float32Array(0);
  /** Scratch points for pathAhead. */
  protected readonly pa = new Float64Array(5);
  protected readonly pb = new Float64Array(5);
  /** Collisions recorded (incidents.ts). */
  protected collisions = 0;
  /** Ticks treated as a clock jump (no queueing). */
  protected jumps = 0;
  /** Per trip key: ticks in a row it has stood held. */
  protected heldT = new Int32Array(0);
  /** Per key: the tick it last gave up waiting for a car that reaches into its way. */
  protected grazeT = new Int32Array(0);
  /** Per trip key: what held it last (agent slot; -2 a red light; -1 nothing), for the tools. */
  protected heldBy = new Int32Array(0);
  /** Why it was held last (tools): 0 free, 1 a body, 2 red, 3 a claim, 4 braking only, 5 no room past a junction. */
  protected holdWhy = new Uint8Array(0);
  /** Metres of timetable lost while held, by holdWhy (tools: stats lostBody, lostRed, lostClaim, lostBrake, lostBox, lostKeep). */
  readonly lost = new Float64Array(7);
  /** Ticks trams waited at a stop line for room beyond the junction (stats). */
  protected boxWaits = 0;
  /** Per agent slot: the trip key whose section it was given to (check slots[] before trusting it). */
  protected keyOf = new Int32Array(0);
  protected held = 0;
  protected sToday = 0;
  protected sections = 0;
  /** Tram stop lines at signalled junctions (rail-signals.ts), and the signals they were laid for. */
  rail: RailSignals | null = null;
  protected railFor: Signals | null = null;
  protected railNext: RailSignals | null = null;
  protected redRuns = 0;
  /** Vehicles that entered from out of view behind their timetable point (entry()). */
  protected entered = 0;
  /** How long laying the tram stop lines took (ms in all, over the ticks of one signals build). */
  protected railMs = 0;
  protected readonly fresh = new Float64Array(FRESH_MAX * 3);
  protected freshN = 0;
  protected freshTick = -1;

  /** The trip key a transit agent slot is a section of, or -1. */
  protected sectionKey(slot: number): number {
    if (slot < 0 || slot >= this.keyOf.length) return -1;
    const k = this.keyOf[slot]!;
    if (k < 0) return -1;
    for (let j = 0; j < MAX_SECTIONS; j++) if (this.slots[k * MAX_SECTIONS + j] === slot) return k;
    return -1;
  }

  /** Notes the trams and buses on the streets for the traffic (street.ts). */
  protected onStreets(w: SimWorld, d: TransitData): void {
    const T = this.street;
    T.n = 0;
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      const s0 = this.slots[key * MAX_SECTIONS]!;
      const mode = d.routeMode[d.tripRoute[key >> 1]!]!;
      if (s0 < 0 || !this.hasDrawn[key] || mode === MODE.rail || mode === MODE.metro) continue;
      if (w.agents.flags[s0]! & FLAG_UNDERGROUND) continue;
      let len = -1;
      for (let k = 0; k < MAX_SECTIONS; k++) {
        const sl = this.slots[key * MAX_SECTIONS + k]!;
        if (sl >= 0) len += 2 * w.obstacles.half[sl]! + 1;
      }
      // (behind its timetable, and held neither by a red light nor for long: it sets off any moment)
      const goes = this.lag[key]! > 0.5 && this.heldBy[key] !== -2 && this.heldT[key]! < SOON_TICKS;
      const at = Math.abs(this.vel[key]!) < 0.3 ? this.standsAt(d, key) : -1;
      T.add(s0, len, goes, this.heldBy[key]!, at < 0 ? NaN : d.stopX[at]!, at < 0 ? 0 : d.stopZ[at]!);
    }
  }

  /** The stop at which trip `key` stands with its front, or -1. */
  private standsAt(d: TransitData, key: number): number {
    const pat = d.profPattern[d.tripProfile[key >> 1]!]!;
    const s = this.drawnS[key]!;
    for (let k = d.patStart[pat]!; k < d.patStart[pat + 1]!; k++)
      if (Math.abs(d.patDist[k]! - s) < AT_STOP_M) return d.patStop[k]!;
    return -1;
  }

  /** World.trackAhead. */
  protected readonly trackAhead = (slot: number, m: number, out: Float64Array): boolean => {
    const d = this.data;
    const key = this.sectionKey(slot);
    if (!d || key < 0 || !this.hasDrawn[key]) return false;
    const shape = d.patShape[d.profPattern[d.tripProfile[key >> 1]!]!]!;
    const at = this.drawnS[key]! + m;
    if (at > d.sd[d.shapeStart[shape + 1]! - 1]!) return false;
    this.cur.at(d, shape, at, out);
    return true;
  };

  /** Every section of trip `key` waits for slot `by` (−1 none): cars' deadlock rings follow it. */
  protected waitAll(w: SimWorld, key: number, by: number): void {
    for (let k = 0; k < MAX_SECTIONS; k++) {
      const slot = this.slots[key * MAX_SECTIONS + k]!;
      if (slot >= 0) w.agents.waitFor[slot] = by;
    }
  }

  /** Trip `key` is the lowest key of a ring of trips each held by the next. */
  protected ringLeader(key: number): boolean {
    let k = key;
    for (let n = 0; n < RING_MAX; n++) {
      const b = this.heldBy[k]!;
      if (b < 0) return false;
      const k2 = this.sectionKey(b);
      if (k2 < 0) return false;
      if (k2 === key) return true;
      if (k2 < key) return false;
      k = k2;
    }
    return false;
  }
}
