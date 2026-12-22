// Transit system: every PID vehicle of the area, positioned from the timetable at the game clock
// (docs/m4-plan.md "Two clocks"). Every running trip is tracked (cheap: one timetable lookup), but
// only trips near the camera get agents: they appear when they enter the LOD buffer out of view (or at
// their first stop, dissolving in) and are dropped once they are outside the buffer. Trips leave at
// their last stop with a dissolve. Long vehicles are drawn as sections, each its own agent, hung
// between two points on the track (its front and rear end), so the sections stay coupled through
// curves like the bodies of a real tram or train: each one follows the one ahead on the same rails.
import { pragueParts } from '../../core/clock';
import { fetchBinary } from '../../data/decode';
import { decodeTransit, type TransitData } from '../data/transit';
import type { SimSystem, SimWorld } from '../world';
import { MetroFlood } from './metro-flood';
import { distAt, LINGER_S, PRESHOW_S, shapePoint, spreadEqualTimes } from './timetable';
import { MAX_SECTIONS } from './consists';
import { smoothRailShapes } from './smooth';
import { shapeKinks, shapeNear } from './kinks';
import { RailSignals } from './rail-signals';
import { TransitPlace } from './placing';
import { DAY_S, RAIL_SAMPLES_PER_TICK, FINISH_MPS } from './state';
import { TransitClosed } from './closed';
import { TramBreakdown } from './breakdown';
import { MODE } from '../data/transit';
import { FLAG_DRAPE, FLAG_UNDERGROUND, type MainToSim } from '../protocol';

export class TransitSystem extends TransitPlace implements SimSystem {
  readonly name = 'transit';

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
    this.holdWhy = new Uint8Array(keys);
    this.activeN = 0;
    this.closed = new TransitClosed(d);
    this.metroFlood = new MetroFlood(d);
  }

  /** Trips at closures (closed.ts). */
  private closed: TransitClosed | null = null;
  private metroFlood: MetroFlood | null = null;
  /** A broken-down tram (breakdown.ts). */
  readonly breakdown = new TramBreakdown();

  /** M6: a tram breaks down, the drawn one nearest (x, z) within 500 m (times in game s for tests). */
  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'tramBreakdown' || !this.data || this.breakdown.active) return;
    const d = this.data;
    let best = -1;
    let bestD = 500 * 500;
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      const s0 = this.slots[key * MAX_SECTIONS]!;
      if (s0 < 0 || !this.hasDrawn[key] || w.agents.flags[s0]! & FLAG_UNDERGROUND) continue;
      if (d.routeMode[d.tripRoute[key >> 1]!] !== MODE.tram || this.closed?.ended[key]) continue;
      const dx = w.agents.pos[s0 * 4]! - cmd.x;
      const dz = w.agents.pos[s0 * 4 + 2]! - cmd.z;
      if (dx * dx + dz * dz < bestD) {
        bestD = dx * dx + dz * dz;
        best = key;
      }
    }
    if (best < 0) return;
    const s0 = this.slots[best * MAX_SECTIONS]!;
    this.breakdown.start(
      w,
      best,
      this.drawnS[best]!,
      w.agents.pos[s0 * 4]!,
      w.agents.pos[s0 * 4 + 2]!,
      cmd.clearS,
      cmd.divertS,
    );
  }

  /** The broken tram is towed off: it fades out where it stands until its trip leaves the timetable. */
  private tow(w: SimWorld, key: number): void {
    if (this.closed) this.closed.ended[key] = 1;
    for (let k = 0; k < MAX_SECTIONS; k++) {
      const slot = this.slots[key * MAX_SECTIONS + k]!;
      if (slot >= 0) w.agents.despawn(slot, true);
      this.slots[key * MAX_SECTIONS + k] = -1;
    }
    this.hasDrawn[key] = 0;
  }

  /**
   * Trip key ends at a closure: its vehicle fades out where it stands, and a replacement bus is asked
   * for between the stops on each side when it waited there (closed.ts stopA, stopB).
   */
  private endAtClosure(w: SimWorld, d: TransitData, key: number, asked: boolean): void {
    const C = this.closed!;
    C.ended[key] = 1;
    C.replaced++;
    if (asked && C.stopA >= 0 && C.stopB >= 0) {
      const a = d.patStop[C.stopA]!;
      const b = d.patStop[C.stopB]!;
      if (w.closures.askBus(d.stopX[a]!, d.stopZ[a]!, d.stopX[b]!, d.stopZ[b]!)) C.busesAsked++;
    }
    this.fadeOut(w, key);
  }

  /** The vehicle of trip `key` fades out where it is. */
  private fadeOut(w: SimWorld, key: number): void {
    for (let k = 0; k < MAX_SECTIONS; k++) {
      const slot = this.slots[key * MAX_SECTIONS + k]!;
      if (slot >= 0) w.agents.despawn(slot, true);
      this.slots[key * MAX_SECTIONS + k] = -1;
    }
    this.hasDrawn[key] = 0;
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
    const C = this.closed;
    C?.sync(w);
    const M = this.metroFlood;
    M?.sync(w.flood);
    const B = this.breakdown;
    // a broken tram whose trip left the timetable (a clock jump) ends its breakdown
    if (B.active && !this.running[B.key]) B.end(w);
    const towKey = B.tick(w);
    if (towKey >= 0) this.tow(w, towKey);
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
        const dist = distAt(d, d.tripProfile[t]!, s - starts[t]!, M?.skips(t));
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
        // the whole metro is closed: its trains leave (underground: a fade nobody sees)
        if (w.flood.metroOff && M?.isMetro(t)) {
          if (this.hasDrawn[key]) this.fadeOut(w, key);
          continue;
        }
        let lim = dist;
        if (C) {
          if (C.ended[key]) continue;
          const was = C.capped[key];
          lim = C.limit(key, t, dist, this.hasDrawn[key] ? this.drawnS[key]! : NaN, jump ? 0 : step);
          if (lim < 0) {
            this.endAtClosure(w, d, key, C.stopA >= 0);
            continue;
          }
          // the closure lifted: it catches up with its timetable from where it stands, no jump
          if (was && !C.capped[key] && this.hasDrawn[key])
            this.lag[key] = Math.max(0, dist - this.drawnS[key]!);
        }
        if (key === B.key) lim = B.limit(key, lim);
        let at = jump ? lim : this.hold(w, key, lim, step);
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
      if (C?.capped[key] && this.hasDrawn[key]) {
        // its trip is over while it waits at a closure: it ends there (limit() finds its stops)
        C.limit(key, key >> 1, this.dist[key]!, this.drawnS[key]!, 0);
        this.endAtClosure(w, d, key, C.stopA >= 0);
      } else if (!jump && key === B.key && this.hasDrawn[key]) {
        // a broken-down tram stays where it stopped past its trip's end, until it is towed off
        sections += this.place(w, d, key, key >> 1, B.s, false);
        this.active[n++] = key;
        continue;
      } else if (!jump && this.hasDrawn[key] && this.lag[key]! > 0.5) {
        const at = this.hold(w, key, B.limit(key, this.dist[key]!), step, FINISH_MPS);
        const placed = this.place(w, d, key, key >> 1, at, false);
        sections += placed;
        this.drawnS[key] = at;
        this.hasDrawn[key] = placed > 0 ? 1 : 0;
        if (placed) {
          this.active[n++] = key;
          continue;
        }
      } else if (!jump && this.hasDrawn[key]) {
        // past its last stop the shape runs on along the tracks (a terminus loop, the line back:
        // pack/sim_transit_shapes.py): it drives on there and leaves out of view (M5 part 1)
        const placed = this.runOut(w, d, key, step);
        if (placed) {
          sections += placed;
          this.active[n++] = key;
          continue;
        }
      }
      this.running[key] = 0;
      C?.forget(key);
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
   * Running trips: [trip, day offset (0 today, 1 yesterday), timetable front distance m, x, z of that
   * point, lag m (how far the drawn vehicle is held behind it by traffic ahead)].
   */
  /**
   * A trip past its last stop drives on along the rest of its shape at FINISH_MPS while its front can
   * be seen. Returns the sections placed; 0 once its front is hidden or at the shape's end (it then
   * leaves as before, dissolving only if some of it is still in view).
   */
  private runOut(w: SimWorld, d: TransitData, key: number, step: number): number {
    const shape = d.patShape[d.profPattern[d.tripProfile[key >> 1]!]!]!;
    const end = d.sd[d.shapeStart[shape + 1]! - 1]!;
    const from = this.drawnS[key]!;
    if (end - from < 1) return 0;
    this.cur.at(d, shape, from, this.pt);
    if (w.window.hidden(this.pt[0]!, this.pt[2]!) || w.window.farOutside(this.pt[0]!, this.pt[2]!)) return 0;
    const at = this.hold(w, key, Math.min(end, from + FINISH_MPS * step), step, FINISH_MPS);
    const placed = this.place(w, d, key, key >> 1, at, false);
    this.drawnS[key] = at;
    this.hasDrawn[key] = placed > 0 ? 1 : 0;
    if (placed) this.ranOut++;
    return placed;
  }

  /** Ticks a finished trip drove on past its last stop (runOut), for stats. */
  private ranOut = 0;

  /** Zig-zags in the shapes of one mode (tools: simQuery('kinks:<mode>')). */
  kinks(mode: number): unknown {
    return this.data ? shapeKinks(this.data, mode) : null;
  }

  /** Shape vertices near a point (tools: simQuery('shape-near:x,z,r')). */
  shapeNear(x: number, z: number, r: number, only = -1): unknown {
    return this.data ? shapeNear(this.data, x, z, r, only) : null;
  }

  /**
   * The transit section drawn as agent `id` (tools: simQuery('agent:<id>')): [slot, kind, flags, x, y,
   * z, trip, half, section, shape, dist of the trip's front, drawn front, lag], or the slot alone.
   */
  agentInfo(w: SimWorld, id: number): unknown {
    const d = this.data;
    let slot = -1;
    for (let i = 0; i < w.agents.capacity; i++) if (w.agents.id[i] === id) slot = i;
    if (slot < 0 || !d) return null;
    const A = w.agents;
    const key = this.sectionKey(slot);
    const row: number[] = [
      slot,
      A.kind[slot]!,
      A.flags[slot]!,
      A.pos[slot * 4]!,
      A.pos[slot * 4 + 1]!,
      A.pos[slot * 4 + 2]!,
    ];
    if (key < 0) return row;
    const t = key >> 1;
    let k = 0;
    while (k < MAX_SECTIONS && this.slots[key * MAX_SECTIONS + k] !== slot) k++;
    const shape = d.patShape[d.profPattern[d.tripProfile[t]!]!]!;
    return [...row, t, key & 1, k, shape, this.dist[key]!, this.drawnS[key]!, this.lag[key]!];
  }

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
      // per trip: [ticks standing, ring leader (0/1), drawn front distance, speed, hold reason, shape, draped sections]
      state: Array.from(this.active.subarray(0, this.activeN), (k) => [
        this.heldT[k]!,
        this.ringLeader(k) ? 1 : 0,
        this.drawnS[k]!,
        this.vel[k]!,
        this.holdWhy[k]!,
        d.patShape[d.profPattern[d.tripProfile[k >> 1]!]!]!,
        this.drapedMask(w, k),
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

  /** Bit k: section k of trip `key` is drawn draped on the terrain (tools). */
  private drapedMask(w: SimWorld, key: number): number {
    let m = 0;
    for (let k = 0; k < MAX_SECTIONS; k++) {
      const sl = this.slots[key * MAX_SECTIONS + k]!;
      if (sl >= 0 && w.agents.flags[sl]! & FLAG_DRAPE) m |= 1 << k;
    }
    return m;
  }

  stats(): Record<string, number> {
    return {
      trips: this.activeN,
      sections: this.sections,
      dropped: this.dropped,
      held: this.held,
      ranOut: this.ranOut,
      collisions: this.collisions,
      railStops: this.rail ? this.rail.s.length : -1,
      redRuns: this.redRuns,
      entered: this.entered,
      railMs: this.railMs,
      jumps: this.jumps,
      claimsDropped: this.claims.dropped,
      lostBody: Math.round(this.lost[1]!),
      lostRed: Math.round(this.lost[2]!),
      lostClaim: Math.round(this.lost[3]!),
      lostBrake: Math.round(this.lost[4]!),
      lostBox: Math.round(this.lost[5]!),
      lostKeep: Math.round(this.lost[6]!),
      boxWaits: this.boxWaits,
      closedShapes: this.closed?.cutN ?? 0,
      breakdowns: this.breakdown.started,
      brokenCleared: this.breakdown.cleared,
      replaced: this.closed?.replaced ?? 0,
      busesAsked: this.closed?.busesAsked ?? 0,
    };
  }
}
