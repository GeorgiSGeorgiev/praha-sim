// Transit system: every PID vehicle of the area, positioned from the timetable at the game clock
// (docs/m4-plan.md "Two clocks"). Every running trip is tracked (cheap: one timetable lookup), but
// only trips near the camera get agents: they appear when they enter the LOD buffer out of view (or at
// their first stop, dissolving in) and are dropped once they are outside the buffer. Trips leave at
// their last stop with a dissolve. Long vehicles are drawn as sections, each its own agent, hung
// between two points on the track (its front and rear end), so the sections stay coupled through
// curves like the bodies of a real tram or train: each one follows the one ahead on the same rails.
import { pragueParts } from '../../core/clock';
import { fetchBinary } from '../../data/decode';
import { FLAG_DRAPE, FLAG_JUMP, FLAG_LEAVING, FLAG_SOURCE, FLAG_UNDERGROUND } from '../protocol';
import { kindLook, METRO_LINE_COLORS } from '../kinds';
import { isTransit } from '../obstacles';
import { LEVEL_GROUND, LEVEL_UNDER } from '../agents';
import { decodeTransit, MODE, type TransitData } from '../data/transit';
import { ZONE_OUTSIDE } from '../lod-window';
import type { SimSystem, SimWorld } from '../world';
import { distAt, LINGER_S, PRESHOW_S, ShapeCursor, shapePoint, spreadEqualTimes } from './timetable';
import { consistOf, MAX_SECTIONS } from './consists';
import { smoothRailShapes } from './smooth';
import { TrackClaims } from './claims';
import { brakingOf, pathAhead, safeStep } from './ahead';
import { INC_COLLISION } from '../incidents';
import type { Signals } from '../traffic/signals';
import { RailSignals } from './rail-signals';

const DAY_S = 86400;
/** Clear distance a transit vehicle keeps to whatever is ahead on its track or lane (m). */
/** Two trams cross each other's path (and may resolve a mutual wait) above this heading difference. */
const CROSS_MIN_RAD = 0.6;
const MIN_GAP_M = 3;
/** Bodies this near (m) touch: a vehicle that could not stop stands this far from what it hit. */
const CONTACT_M = 0.2;
/** A trip is given vehicles only with this much clear track (m) before and behind each section. */
const SPAWN_CLEAR_M = 3;
/** Track space claimed ahead (claims.ts): at least, at most (m), and seconds of travel at the tram's pace. */
const CLAIM_MIN_M = 6;
const CLAIM_MAX_M = 160;
const CLAIM_S = 3;
/** A vehicle stops this far short of track space another has claimed (m). */
const CLAIM_CLEAR_M = 2;
/** Sections given vehicles in one tick that a new trip's are checked against (occupied()). */
const FRESH_MAX = 512;
/** Tram stop lines laid per tick (samples along the shapes, ≈0.4 µs each: ≈4 ms; all in ≈2 s). */
const RAIL_SAMPLES_PER_TICK = 10000;
/** A ring of held vehicles is broken after this many ticks (a few seconds) and is at most this long. */
const RING_TICKS = 30;
const RING_MAX = 6;
/** Catch-up speed above the timetable once the way is clear (m per game second). */
const CATCH_UP_MPS = 3;
/** A vehicle due in view enters from out of view up to this far back on its route (m, entry()) … */
const ENTRY_BACK_M = 400;
const ENTRY_STEP_M = 8;
/** … with this much of its length behind its front out of view too (m: a coupled T3 pair). */
const ENTRY_LEN_M = 30;
/** Speed of a held-up vehicle finishing its run after its timetable ended (m per game second). */
const FINISH_MPS = 8;

/** Metro line 0 A, 1 B, 2 C: the line colour nearest the route's GTFS colour. */
export function metroLine(rgb: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < METRO_LINE_COLORS.length; i++) {
    const c = METRO_LINE_COLORS[i]!;
    const dr = ((c >> 16) & 255) - ((rgb >> 16) & 255);
    const dg = ((c >> 8) & 255) - ((rgb >> 8) & 255);
    const db = (c & 255) - (rgb & 255);
    const dd = dr * dr + dg * dg + db * db;
    if (dd < bestD) {
      bestD = dd;
      best = i;
    }
  }
  return best;
}

export class TransitSystem implements SimSystem {
  readonly name = 'transit';
  data: TransitData | null = null;
  private owner = 0;
  /** Per key (trip × 2 + day offset): agent slots of its sections (-1 = none). */
  private slots = new Int32Array(0);
  private seen = new Uint32Array(0);
  /** Per key: 1 while the trip is running (it is in `active`), with or without agents. */
  private running = new Uint8Array(0);
  /** Section points of the trip being placed: x, y, z, heading, underground × MAX_SECTIONS. */
  private readonly secPts = new Float64Array(MAX_SECTIONS * 5);
  private active = new Int32Array(0);
  private activeN = 0;
  private gen = 0;
  private midnight = NaN;
  private nextMidnight = NaN;
  private maskToday = 1;
  private maskYesterday = 1;
  private lastTime = NaN;
  private readonly pt = new Float64Array(5);
  /** Walks along one trip's shape (entry(), place()): the segment is kept between nearby points. */
  private readonly cur = new ShapeCursor();
  private readonly claims = new TrackClaims();
  private dropped = 0;
  /** Recent silent removals (left the buffer): [tick, x, z, camX, camZ] for tests and debugging. */
  private readonly drops: number[][] = [];
  /** Front distance along the shape per key (timetable), for queries. */
  private dist = new Float64Array(0);
  /** Per key: metres the vehicle is held behind its timetable position (queueing), ≥ 0. */
  private lag = new Float32Array(0);
  /** Per key: front distance along the shape drawn last tick (valid while hasDrawn). */
  private drawnS = new Float64Array(0);
  private hasDrawn = new Uint8Array(0);
  /** Per key: game seconds the vehicle has stood held up. */
  private heldS = new Float32Array(0);
  /** Per key: speed drawn last tick (m per game second), for its braking distance. */
  private vel = new Float32Array(0);
  /** Scratch points for pathAhead. */
  private readonly pa = new Float64Array(5);
  private readonly pb = new Float64Array(5);
  /** Collisions recorded (incidents.ts). */
  private collisions = 0;
  /** Ticks treated as a clock jump (no queueing). */
  private jumps = 0;
  /** Per trip key: ticks in a row it has stood held. */
  private heldT = new Int32Array(0);
  /** Per trip key: what held it last (agent slot; -2 a red light; -1 nothing), for the tools. */
  private heldBy = new Int32Array(0);
  /** Per agent slot: the trip key whose section it was given to (check slots[] before trusting it). */
  private keyOf = new Int32Array(0);
  private held = 0;
  private sToday = 0;
  private sections = 0;

  async init(w: SimWorld, owner: number): Promise<void> {
    this.owner = owner;
    if (!w.data.transit) return;
    try {
      this.setData(decodeTransit(await fetchBinary(w.data.transit)));
    } catch (err) {
      console.warn('transit data not loaded', err);
    }
  }

  setData(d: TransitData): void {
    spreadEqualTimes(d);
    smoothRailShapes(d);
    this.data = d;
    const keys = d.tripStart.length * 2;
    this.slots = new Int32Array(keys * MAX_SECTIONS).fill(-1);
    this.seen = new Uint32Array(keys);
    this.running = new Uint8Array(keys);
    this.active = new Int32Array(keys);
    this.dist = new Float64Array(keys);
    this.lag = new Float32Array(keys);
    this.drawnS = new Float64Array(keys);
    this.hasDrawn = new Uint8Array(keys);
    this.heldS = new Float32Array(keys);
    this.heldT = new Int32Array(keys);
    this.vel = new Float32Array(keys);
    this.heldBy = new Int32Array(keys).fill(-1);
    this.activeN = 0;
  }

  /** Service-day masks for the Prague date of `time` (weekday bit0, Saturday bit1, Sunday bit2). */
  private updateDay(time: number): void {
    if (time >= this.midnight && time < this.nextMidnight) return;
    const p = pragueParts(time);
    this.midnight = time - p.hours * 3_600_000;
    this.nextMidnight = this.midnight + DAY_S * 1000;
    const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
    const mask = (d: number) => (d === 0 ? 4 : d === 6 ? 2 : 1);
    this.maskToday = mask(dow);
    this.maskYesterday = mask((dow + 6) % 7);
  }

  /** Tram stop lines at signalled junctions (rail-signals.ts), and the signals they were laid for. */
  rail: RailSignals | null = null;
  private railFor: Signals | null = null;
  private railNext: RailSignals | null = null;
  private redRuns = 0;
  /** Vehicles that entered from out of view behind their timetable point (entry()). */
  private entered = 0;
  /** How long laying the tram stop lines took (ms in all, over the ticks of one signals build). */
  private railMs = 0;

  tick(w: SimWorld): void {
    const d = this.data;
    if (!d) return;
    // tram stop lines: at the start laid a share each tick (no tram heeds a light, and no tram head
    // stands, for the first couple of seconds); laid again at once whenever the signals are rebuilt
    // (a road edit, itself a rebuild of the network: the heads are placed again in the same tick)
    if (w.signals !== this.railFor) {
      this.railFor = w.signals;
      this.railNext = w.signals ? new RailSignals(d, w.signals) : null;
      if (!this.railNext) this.rail = null;
      this.railMs = 0;
    }
    if (this.railNext) {
      const t0 = performance.now();
      if (this.railNext.build(this.rail ? Infinity : RAIL_SAMPLES_PER_TICK)) {
        this.rail = this.railNext;
        this.railNext = null;
      }
      this.railMs += performance.now() - t0;
    }
    this.updateDay(w.time);
    const sToday = (w.time - this.midnight) / 1000;
    this.sToday = sToday;
    // a clock jump (time slider, season) moves every vehicle discontinuously: no interpolation
    const step = Math.abs(w.time - this.lastTime) / 1000;
    const expected = 0.1 * 60 * w.speed;
    const jump = Number.isNaN(step) || step > Math.max(30, 3 * expected);
    this.lastTime = w.time;
    if (jump) this.jumps++;
    const gen = ++this.gen;
    const starts = d.tripStart;
    let sections = 0;
    this.held = 0;
    this.claims.swap();
    for (let o = 0; o < 2; o++) {
      const s = sToday + o * DAY_S;
      const mask = o ? this.maskYesterday : this.maskToday;
      // trips whose start lies in [s − maxDuration − linger, s + preshow]
      const from = s - d.maxDuration - LINGER_S;
      let lo = 0;
      let hi = starts.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid]! < from) lo = mid + 1;
        else hi = mid;
      }
      for (let t = lo; t < starts.length && starts[t]! <= s + PRESHOW_S; t++) {
        if (!(d.tripDays[t]! & mask)) continue;
        const dist = distAt(d, d.tripProfile[t]!, s - starts[t]!);
        if (Number.isNaN(dist)) continue;
        const key = t * 2 + o;
        this.seen[key] = gen;
        this.dist[key] = dist;
        if (!this.running[key]) {
          this.running[key] = 1;
          this.active[this.activeN++] = key;
        }
        if (jump) {
          this.lag[key] = 0;
          this.hasDrawn[key] = 0;
        }
        let at = jump ? dist : this.hold(w, key, dist, step);
        if (!jump && this.slots[key * MAX_SECTIONS]! < 0) at = this.entry(w, d, key, t, at);
        const placed = this.place(w, d, key, t, Math.max(at, 0), jump);
        sections += placed;
        this.drawnS[key] = at;
        this.hasDrawn[key] = placed > 0 ? 1 : 0;
      }
    }
    // trips no longer out leave at their last stop (or everywhere after a clock jump); one held up
    // behind its timetable first runs on to its last stop, so it does not vanish mid-street
    let n = 0;
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      if (this.seen[key] === gen) {
        this.active[n++] = key;
        continue;
      }
      if (!jump && this.hasDrawn[key] && this.lag[key]! > 0.5) {
        const at = this.hold(w, key, this.dist[key]!, step, FINISH_MPS);
        const placed = this.place(w, d, key, key >> 1, at, false);
        sections += placed;
        this.drawnS[key] = at;
        this.hasDrawn[key] = placed > 0 ? 1 : 0;
        if (placed) {
          this.active[n++] = key;
          continue;
        }
      }
      this.running[key] = 0;
      for (let k = 0; k < MAX_SECTIONS; k++) {
        const slot = this.slots[key * MAX_SECTIONS + k]!;
        if (slot >= 0) w.agents.despawn(slot, true);
        this.slots[key * MAX_SECTIONS + k] = -1;
      }
    }
    this.activeN = n;
    this.sections = sections;
  }

  /**
   * Queueing, before the vehicle moves: from the front it drew last tick it looks along its heading
   * as far as the timetable would take it this tick, plus the clear gap. It advances only into free
   * track (something in the way, a car heading the same way or a person, holds it: lag grows) and
   * never moves backwards; with the way clear it catches up with the timetable at CATCH_UP_MPS.
   * It never drives through anything, however late (user 2026-12-09: the fail-safes that let a tram
   * drive on after 2 min standing or 800 m behind are gone): a person in its way is asked to step
   * aside (AgentPool.nudge), a car standing on the track is cleared by traffic's stuck rules.
   * Returns the front distance to draw.
   */
  private hold(w: SimWorld, key: number, dist: number, gameStep: number, catchUp = CATCH_UP_MPS): number {
    const s0 = this.slots[key * MAX_SECTIONS]!;
    if (s0 < 0 || !this.hasDrawn[key] || w.agents.flags[s0]! & FLAG_UNDERGROUND) {
      this.lag[key] = 0;
      this.heldS[key] = 0;
      this.vel[key] = 0;
      return dist;
    }
    const last = this.drawnS[key]!;
    const lag = Math.max(0, this.lag[key]! - catchUp * gameStep);
    let s = dist - lag;
    const adv = s - last;
    // its path ahead for as far as it needs to stop (track space claims, claims.ts)
    const d0 = this.data!;
    const shape = d0.patShape[d0.profPattern[d0.tripProfile[key >> 1]!]!]!;
    const mode = d0.routeMode[d0.tripRoute[key >> 1]!]!;
    const [brake, emergency] = brakingOf(mode);
    const dt = Math.max(gameStep, 0.05);
    const v0 = this.vel[key]!;
    // the clocks agree (real time): transit and cars move in the same seconds, so braking is physical
    const phys = w.dt > 0 && gameStep <= 2 * w.dt + 1e-6;
    // as far as it moves this tick and then needs to stop (at 1× a tram moves up to ~60 m a tick in
    // timelapse; claiming 40 m let two trams both jump past a merge and land on each other)
    const look = Math.max(adv, 0) + (v0 * v0) / (2 * brake) + MIN_GAP_M + 2;
    const reach = Math.min(
      CLAIM_MAX_M,
      Math.max(look, CLAIM_MIN_M + (Math.max(adv, 0) / Math.max(gameStep, 0.05)) * CLAIM_S),
    );
    const claimGap = this.claims.claim(d0, shape, key, last, reach, w.tick);
    const claimBy = this.claims.found;
    if (adv > 0) {
      const pos = w.agents.pos;
      const h = pos[s0 * 4 + 3]!;
      const half = kindLook(w.agents.kind[s0]!).length * 0.5;
      const fx = pos[s0 * 4]! + Math.cos(h) * half;
      const fz = pos[s0 * 4 + 2]! + Math.sin(h) * half;
      // everything on the track except oncoming traffic (cos < -0.8): cars heading the same way and cars
      // crossing it stop the tram, which cannot steer round them
      const lvl = w.agents.level[s0]!;
      // a ring of vehicles each held by the next (noses into each other's sides at a junction, or
      // placed overlapping): after RING_TICKS the one with the lowest key goes, ignoring the others
      const ring = this.heldT[key]! >= RING_TICKS && this.ringLeader(key);
      // its own half width, and its longest section for the bulge on curves (pathAhead)
      const halfW = w.obstacles.halfW[s0]!;
      const secLen = 2 * w.obstacles.half[s0]!;
      // as far as it moves this tick and then needs to stop, along its own track
      const pa = this.pa;
      const pb = this.pb;
      let gap = pathAhead(
        w,
        d0,
        shape,
        last,
        look,
        halfW,
        secLen,
        ring ? 5 : 7,
        -0.8,
        s0,
        -1,
        -1,
        lvl,
        pa,
        pb,
      );
      let by = gap < Infinity ? w.obstacles.found : -1;
      // two trams each standing in the other's way (crossing paths at a junction, Národní divadlo,
      // user 2026-12-09): the one with the lower key goes first, the other keeps waiting for it
      for (let r = 0, s1 = -1; r < 2 && by >= 0 && isTransit(w.agents.kind[by]!); r++) {
        const k2 = this.sectionKey(by);
        if (k2 < 0 || k2 <= key || this.sectionKey(this.heldBy[k2]!) !== key) break;
        // only across each other's path: a tram standing ahead on the same track (a stop) is never
        // skipped (the next tram drove into one standing at Palackého náměstí, user 2026-12-09)
        let dh = Math.abs(w.agents.pos[by * 4 + 3]! - h) % (2 * Math.PI);
        if (dh > Math.PI) dh = 2 * Math.PI - dh;
        if (dh < CROSS_MIN_RAD || dh > Math.PI - CROSS_MIN_RAD) break;
        if (r === 0) s1 = by;
        gap = pathAhead(w, d0, shape, last, look, halfW, secLen, 7, -0.8, s0, s1, by, lvl, pa, pb);
        by = gap < Infinity ? w.obstacles.found : -1;
      }
      // whoever stands in its way is told so: a person steps aside, a car stops giving way to the
      // tram and clears the track (each waiting for the other was a deadlock)
      if (by >= 0 && !isTransit(w.agents.kind[by]!)) {
        w.agents.nudge[by] = w.tick;
        w.agents.nudgeBy[by] = s0;
      }
      // a person within a few metres ahead is nudged early, before the tram has to stop
      if (w.obstacles.ahead(fx, fz, h, 25, 1.6, 4, -2, s0, -1, -1, lvl) < 25) {
        w.agents.nudge[w.obstacles.found] = w.tick;
        w.agents.nudgeBy[w.obstacles.found] = s0;
      }
      // a red light at a signalled junction ahead: wait at its stop line (trams; trains and the
      // metro run on their own signals, which the timetable already keeps)
      // A light turning red too near to stop for even braking hard is driven through, as on amber
      let body = by >= 0;
      if (this.rail && mode === MODE.tram) {
        const red = this.rail.redAhead(shape, last, look) + MIN_GAP_M;
        if (red < gap && !(phys && (v0 * v0) / (2 * emergency) > red - MIN_GAP_M)) {
          body = false;
          gap = red;
          by = -2;
        }
      }
      // another vehicle has the track space ahead (a merge or a crossing): wait short of it
      // ... and it never moves past the track it claimed
      if (!ring && Math.min(claimGap, reach) + MIN_GAP_M - CLAIM_CLEAR_M < gap) {
        gap = Math.min(claimGap, reach) + MIN_GAP_M - CLAIM_CLEAR_M;
        by = claimBy >= 0 ? this.slots[claimBy * MAX_SECTIONS]! : -1;
        body = false;
      }
      const room = Math.max(0, gap - MIN_GAP_M);
      // no farther than lets it still stop short at its service braking: it slows down early
      let step = safeStep(room, dt, brake);
      // ... but it cannot shed speed faster than its emergency braking: something that came into its
      // way too close slows it only that fast, and if it reaches it, that is a collision (an incident;
      // the bodies touch but never overlap)
      if (phys && body) {
        const vMin = Math.max(0, v0 - emergency * dt);
        const minTravel = (v0 + vMin) * 0.5 * dt;
        if (step < minTravel) {
          step = Math.min(minTravel, Math.max(0, gap - CONTACT_M));
          if (
            minTravel >= gap - CONTACT_M &&
            w.incidents.record(w.agents, w.tick, w.time, INC_COLLISION, s0, by, fx, fz)
          )
            this.collisions++;
        }
      }
      if (adv > step) {
        s = last + step;
        this.held++;
        this.heldS[key] = room < 0.05 ? this.heldS[key]! + gameStep : 0;
        this.heldT[key] = room < 0.05 ? this.heldT[key]! + 1 : 0;
        this.waitAll(w, key, room < 0.05 && by >= 0 ? by : -1);
        this.heldBy[key] = by;
      } else {
        this.heldS[key] = 0;
        this.heldT[key] = 0;
        this.waitAll(w, key, -1);
        this.heldBy[key] = -1;
      }
    }
    if (s < last) s = last; // never backwards
    // diagnostics: a tram front passing a stop line that shows red (stats.redRuns)
    if (this.rail && s > last && this.rail.redAhead(shape, last, s - last) < s - last - 0.5) this.redRuns++;
    this.vel[key] = (s - last) / dt;
    this.lag[key] = dist - s;
    return s;
  }

  /** The trip key a transit agent slot is a section of, or -1. */
  private sectionKey(slot: number): number {
    if (slot < 0 || slot >= this.keyOf.length) return -1;
    const k = this.keyOf[slot]!;
    if (k < 0) return -1;
    for (let j = 0; j < MAX_SECTIONS; j++) if (this.slots[k * MAX_SECTIONS + j] === slot) return k;
    return -1;
  }

  /**
   * Where a trip whose vehicle is not out yet gets it: its timetable point when that is out of view
   * (or underground); otherwise the nearest point behind it on its route, up to ENTRY_BACK_M, where
   * the whole vehicle is out of view, running late by the difference (hold() then catches up). A bus
   * or tram dissolving in mid-street in view (a trip starting, or one that waited unseen for room)
   * was one "popping out of nowhere" (user 2026-12-10). With no such point (a wide view), or the
   * route starting in view (a terminus), it dissolves in where it is.
   */
  private entry(w: SimWorld, d: TransitData, key: number, trip: number, dist: number): number {
    const shape = d.patShape[d.profPattern[d.tripProfile[trip]!]!]!;
    const pt = this.pt;
    for (let back = 0; back <= ENTRY_BACK_M; back += ENTRY_STEP_M) {
      const s = dist - back;
      if (s < 0) break;
      this.cur.at(d, shape, s, pt);
      if (pt[4]) return back === 0 ? dist : s; // underground: unseen
      if (w.window.zone(pt[0]!, pt[2]!) === ZONE_OUTSIDE) return dist; // past the buffer: as before
      if (!w.window.hidden(pt[0]!, pt[2]!)) continue;
      this.cur.at(d, shape, Math.max(0, s - ENTRY_LEN_M), pt);
      if (!pt[4] && w.window.zone(pt[0]!, pt[2]!) !== ZONE_OUTSIDE && !w.window.hidden(pt[0]!, pt[2]!))
        continue;
      this.lag[key] = back;
      if (back > 0) this.entered++;
      return s;
    }
    return dist;
  }

  private place(w: SimWorld, d: TransitData, key: number, trip: number, dist: number, jump: boolean): number {
    const route = d.tripRoute[trip]!;
    const mode = d.routeMode[route]!;
    const cons = consistOf(mode, trip, mode === MODE.metro ? metroLine(d.routeColor[route]!) : 0);
    const kinds = cons.kinds;
    const n = kinds.length;
    const base = key * MAX_SECTIONS;
    const shape = d.patShape[d.profPattern[d.tripProfile[trip]!]!]!;
    const sp = this.secPts;
    const pt = this.pt;
    // the whole consist far outside the buffer (most trips of the area, most ticks): every section lies
    // within its length of the front point, so one point decides (three shapePoints per section did)
    let reach = 0;
    for (let k = 0; k < n; k++) reach += kindLook(kinds[k]!).length + cons.gap;
    this.cur.at(d, shape, dist, pt);
    let outside = 0;
    let far = 0;
    if (w.window.allFarFrom(pt[0]!, pt[2]!, reach)) {
      outside = far = n;
      sp[0] = pt[0]!;
      sp[2] = pt[2]!;
    }
    // each section hangs between its front and rear end on the track (a chord of the curve), the
    // next one starting a coupler gap behind: coupled bodies, no section with its own heading
    let s = dist;
    for (let k = 0; k < n && outside < n; k++) {
      const len = kindLook(kinds[k]!).length;
      this.cur.at(d, shape, s, pt);
      const fx = pt[0]!;
      const fz = pt[2]!;
      this.cur.at(d, shape, s - len, pt);
      const rx = pt[0]!;
      const rz = pt[2]!;
      this.cur.at(d, shape, s - len / 2, pt); // height and underground flag at the middle
      const o = k * 5;
      const x = (fx + rx) / 2;
      const z = (fz + rz) / 2;
      sp[o] = x;
      sp[o + 1] = pt[1]!;
      sp[o + 2] = z;
      sp[o + 3] = fx === rx && fz === rz ? pt[3]! : Math.atan2(fz - rz, fx - rx);
      sp[o + 4] = pt[4]!;
      s -= len + cons.gap;
      if (w.window.zone(x, z) === ZONE_OUTSIDE) {
        outside++;
        if (w.window.farOutside(x, z)) far++;
      }
    }
    // no agents while outside the buffer; agents that have them keep them until well outside
    const has = this.slots[base]! >= 0;
    if (has ? far === n : outside === n) {
      // outside the buffer: no agents (the trip is still tracked)
      if (this.slots[base]! >= 0) {
        if (this.drops.length >= 20) this.drops.shift();
        this.drops.push([
          w.tick,
          Math.round(sp[0]!),
          Math.round(sp[2]!),
          Math.round(w.window.camX),
          Math.round(w.window.camZ),
        ]);
        // fading, not silent: at clock speed a tram covers hundreds of metres between two slow
        // frames, so the last frame may still have shown it in view
        for (let k = 0; k < n; k++) {
          w.agents.despawn(this.slots[base + k]!, true);
          this.slots[base + k] = -1;
        }
      }
      this.lag[key] = 0;
      return 0;
    }
    if (this.slots[base]! < 0) {
      // not on top of another tram, bus or train: two trips with the same timetable (route variants)
      // were given vehicles in one place, each then standing in the other's way for good (Karlovo
      // náměstí, user 2026-12-09); the trip waits unseen until its place is free
      if (this.occupied(w, n, kinds)) return 0;
      // always dissolving in: transit runs at clock speed, so a vehicle entering the buffer out of
      // view can be on screen by the next (slow) frame
      const flags = FLAG_SOURCE;
      for (let k = 0; k < n; k++) {
        const slot = w.agents.spawn(this.owner, kinds[k]!, flags);
        if (slot < 0) {
          for (let j = 0; j < k; j++) w.agents.despawn(this.slots[base + j]!, false);
          for (let j = 0; j < k; j++) this.slots[base + j] = -1;
          this.dropped++;
          return 0;
        }
        this.slots[base + k] = slot;
        if (this.keyOf.length < w.agents.capacity) this.keyOf = new Int32Array(w.agents.capacity).fill(-1);
        this.keyOf[slot] = key;
      }
    }
    for (let k = 0; k < n; k++) {
      const slot = this.slots[base + k]!;
      const o = k * 5;
      const drape = Number.isNaN(sp[o + 1]!);
      w.agents.set(slot, sp[o]!, drape ? 0 : sp[o + 1]!, sp[o + 2]!, sp[o + 3]!);
      const keep = w.agents.flags[slot]! & (FLAG_SOURCE | FLAG_LEAVING);
      w.agents.level[slot] = sp[o + 4] ? LEVEL_UNDER : LEVEL_GROUND;
      w.agents.flags[slot] =
        keep | (sp[o + 4] ? FLAG_UNDERGROUND : 0) | (drape ? FLAG_DRAPE : 0) | (jump ? FLAG_JUMP : 0);
      w.obstacles.update(slot); // the trips after it this tick see it where it now is
    }
    return n;
  }

  /** Every section of trip `key` waits for slot `by` (−1 none): cars' deadlock rings follow it. */
  private waitAll(w: SimWorld, key: number, by: number): void {
    for (let k = 0; k < MAX_SECTIONS; k++) {
      const slot = this.slots[key * MAX_SECTIONS + k]!;
      if (slot >= 0) w.agents.waitFor[slot] = by;
    }
  }

  /** Trip `key` is the lowest key of a ring of trips each held by the next. */
  private ringLeader(key: number): boolean {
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

  /**
   * Another transit vehicle stands where the n sections in secPts would go: one already drawn (the
   * obstacle grid) or one given its vehicles earlier this tick (`fresh`, after a jump all trips are).
   */
  private occupied(w: SimWorld, n: number, kinds: ArrayLike<number>): boolean {
    const sp = this.secPts;
    if (w.tick !== this.freshTick) {
      this.freshTick = w.tick;
      this.freshN = 0;
    }
    let hit = false;
    for (let k = 0; k < n && !hit; k++) {
      const o = k * 5;
      const len = kindLook(kinds[k]!).length;
      const h = sp[o + 3]!;
      const x = sp[o]!;
      const z = sp[o + 2]!;
      const lvl = sp[o + 4] ? LEVEL_UNDER : LEVEL_GROUND;
      // with a margin at both ends: a car moving up behind or in front cannot stop in no distance
      const rx = x - Math.cos(h) * (len * 0.5 + SPAWN_CLEAR_M);
      const rz = z - Math.sin(h) * (len * 0.5 + SPAWN_CLEAR_M);
      const span = len + 2 * SPAWN_CLEAR_M;
      // cars too: a tram given its vehicles on top of a car standing on the track (user 2026-12-09)
      if (w.obstacles.ahead(rx, rz, h, span, 0.8, 3, -2, -1, -1, -1, lvl) < span) hit = true;
      for (let f = 0; f < this.freshN && !hit; f++) {
        const q = f * 3;
        if (Math.hypot(this.fresh[q]! - x, this.fresh[q + 1]! - z) < (len + this.fresh[q + 2]!) * 0.5)
          hit = true;
      }
    }
    if (hit) return true;
    for (let k = 0; k < n && this.freshN < FRESH_MAX; k++) {
      const q = this.freshN++ * 3;
      this.fresh[q] = sp[k * 5]!;
      this.fresh[q + 1] = sp[k * 5 + 2]!;
      this.fresh[q + 2] = kindLook(kinds[k]!).length;
    }
    return false;
  }

  private readonly fresh = new Float64Array(FRESH_MAX * 3);
  private freshN = 0;
  private freshTick = -1;

  /**
   * Running trips: [trip, day offset (0 today, 1 yesterday), timetable front distance m, x, z of that
   * point, lag m (how far the drawn vehicle is held behind it by traffic ahead)].
   */
  query(w: SimWorld): unknown {
    const d = this.data;
    if (!d) return null;
    const trips: number[][] = [];
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      const t = key >> 1;
      const shape = d.patShape[d.profPattern[d.tripProfile[t]!]!]!;
      shapePoint(d, shape, this.dist[key]!, this.pt);
      // [trip, half, dist, x, z, lag, head slot, seconds held, held by (slot; -2 red; -1), its kind and flags, other sections' slots…]
      trips.push([
        t,
        key & 1,
        this.dist[key]!,
        this.pt[0]!,
        this.pt[2]!,
        this.lag[key]!,
        this.slots[key * MAX_SECTIONS]!,
        this.heldS[key]!,
        this.heldBy[key]!,
        this.heldBy[key]! >= 0 ? w.agents.kind[this.heldBy[key]!]! : -1,
        this.heldBy[key]! >= 0 ? w.agents.flags[this.heldBy[key]!]! : -1,
        ...Array.from(this.slots.subarray(key * MAX_SECTIONS + 1, key * MAX_SECTIONS + MAX_SECTIONS)).filter(
          (v) => v >= 0,
        ),
      ]);
    }
    return {
      time: w.time,
      sToday: this.sToday,
      maskToday: this.maskToday,
      maskYesterday: this.maskYesterday,
      drops: this.drops,
      trips,
      // per trip: [ticks standing, ring leader (0/1), drawn front distance, speed]
      state: Array.from(this.active.subarray(0, this.activeN), (k) => [
        this.heldT[k]!,
        this.ringLeader(k) ? 1 : 0,
        this.drawnS[k]!,
        this.vel[k]!,
      ]),
      // drawn head section per trip: [head slot, x, z, heading]
      drawn: trips.map((r) => {
        const o = r[6]! * 4;
        return r[6]! >= 0
          ? [r[6]!, w.agents.pos[o]!, w.agents.pos[o + 2]!, w.agents.pos[o + 3]!]
          : [-1, 0, 0, 0];
      }),
    };
  }

  stats(): Record<string, number> {
    return {
      trips: this.activeN,
      sections: this.sections,
      dropped: this.dropped,
      held: this.held,
      collisions: this.collisions,
      railStops: this.rail ? this.rail.s.length : -1,
      redRuns: this.redRuns,
      entered: this.entered,
      railMs: this.railMs,
      jumps: this.jumps,
    };
  }
}
