// Transit system: every PID vehicle of the area, positioned from the timetable at the game clock
// (docs/m4-plan.md "Two clocks"). Every running trip is tracked (cheap: one timetable lookup), but
// only trips near the camera get agents: they appear when they enter the LOD buffer out of view (or at
// their first stop, dissolving in) and are dropped once they are outside the buffer. Trips leave at
// their last stop with a dissolve. Long vehicles are drawn as sections, each its own agent, hung
// between two points on the track (its front and rear end), so the sections stay coupled through
// curves like the bodies of a real tram or train: each one follows the one ahead on the same rails.
import { pragueParts } from '../../core/clock';
import { fetchBinary, fetchJson } from '../../data/decode';
import { decodeTransit, ONLY_NEW, ONLY_OLD, type TransitData } from '../data/transit';
import type { ProjectFlowsFile } from '../traffic/project-flows';
import type { SimSystem, SimWorld } from '../world';
import { MetroFlood } from './metro-flood';
import { distAt, LINGER_S, PRESHOW_S, PT_UNDER, spreadEqualTimes } from './timetable';
import { MAX_SECTIONS } from './consists';
import { smoothRailShapes } from './smooth';
import { RailSignals } from './rail-signals';
import { type Area, BusLines } from './bus-line';
import { TrackRights } from './track-rights';
import { TransitReport } from './report';
import { DAY_S, RAIL_SAMPLES_PER_TICK, FINISH_MPS, STAND_ON_S } from './state';
import { TransitClosed } from './closed';
import { TramBreakdown } from './breakdown';
import { MODE } from '../data/transit';
import { FLAG_UNDERGROUND, type MainToSim } from '../protocol';

/** Trips far out are left alone only while a tick is this short (s of the timetable): in timelapse one comes far in a tick. */
const SLEEP_STEP_S = 0.3;
/** ... and while the camera moves less than this in a tick (m). */
const SLEEP_CAM_M = 8;

export class TransitSystem extends TransitReport implements SimSystem {
  readonly name = 'transit';

  async init(w: SimWorld, owner: number): Promise<void> {
    this.owner = owner;
    if (!w.data.transit) return;
    w.trackAhead = this.trackAhead;
    w.streetTransit = this.street;
    this.area = w.data.area ?? null;
    if (w.data.projectFlows)
      try {
        this.linesOf = (await fetchJson<ProjectFlowsFile>(w.data.projectFlows)).trams;
        this.newLines = this.linesOf !== null && this.finished.includes(this.linesOf);
      } catch (err) {
        console.warn('project flows not loaded (the planned trams do not run)', err);
      }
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
    this.startAt = new Float64Array(keys).fill(NaN);
    this.mute = new Uint8Array(keys);
    this.asleep = new Int32Array(keys);
    this.drawnS = new Float64Array(keys);
    this.hasDrawn = new Uint8Array(keys);
    this.heldS = new Float32Array(keys);
    this.stoodOn = new Float32Array(keys);
    this.heldT = new Int32Array(keys);
    this.grazeT = new Int32Array(keys).fill(-1000);
    this.vel = new Float32Array(keys);
    this.heldBy = new Int32Array(keys).fill(-1);
    this.holdWhy = new Uint8Array(keys);
    this.activeN = 0;
    this.closed = new TransitClosed(d);
    this.metroFlood = new MetroFlood(d);
    const rights = (this.rights = new TrackRights(d));
    this.claims.settled = (a, b) => rights.settles(a, b);
    this.busLines = new BusLines(d, null, this.area);
  }

  private busLines: BusLines | null = null;
  private area: Area | null = null;

  /** What runs now, for the houses' public transport (sim/mood/service.ts). */
  get service(): { newLines: boolean; cutFrom: (shape: number) => number; cuts: number } {
    const c = this.closed;
    return { newLines: this.newLines, cutFrom: (s) => c?.cutFrom(s) ?? Infinity, cuts: c?.cutN ?? 0 };
  }

  /** The project whose planned tram lines the timetable carries, and whether they run (M8). */
  private linesOf: string | null = null;
  private newLines = false;
  private finished: readonly string[] = [];

  /** Trips at closures (closed.ts). */
  private closed: TransitClosed | null = null;
  private metroFlood: MetroFlood | null = null;
  /** A broken-down tram (breakdown.ts). */
  readonly breakdown = new TramBreakdown();

  /** M6: a tram breaks down, the drawn one nearest (x, z) within 500 m (times in game s for tests). */
  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t === 'projects') this.newLines = this.linesOf !== null && cmd.done.includes(this.linesOf);
    if (cmd.t === 'projects') this.finished = cmd.done;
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
    this.rights?.forget(key);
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
    this.rights?.forget(key);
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

  /** The bus lines lie in their lanes and the trams' stop lines are placed. */
  laidOut(): boolean {
    return !this.data || (!this.busLines && !this.railNext);
  }

  tick(w: SimWorld): void {
    const d = this.data;
    if (!d) return;
    if (this.busLines && (w.laneAgainst || !(w.data.network || w.data.squares))) {
      // (before the traffic lays its lanes and parked cars beside them: its first tick follows)
      this.busLines.settle(w.laneAgainst);
      this.busLines = null;
    }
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
    const clock = this.clock;
    clock.tick(w, this.levelAt);
    const now = clock.t;
    this.updateDay(now);
    const sToday = (now - this.midnight) / 1000;
    this.sToday = sToday;
    // a clock jump (time slider, season) moves every vehicle discontinuously: no interpolation
    const step = clock.step;
    const jump = clock.jumped;
    if (jump) this.jumps++;
    if (clock.moved) this.keepShown(w, clock.moved);
    const gen = ++this.gen;
    // (the camera flies, the clock runs fast: who was far out may not be any more)
    this.awake =
      w.window.grownSince(this.lastCam) > SLEEP_CAM_M || step > SLEEP_STEP_S || jump || clock.moved !== 0;
    const starts = d.tripStart;
    let sections = 0;
    this.held = 0;
    this.claims.swap();
    this.railClaims.swap();
    const C = this.closed;
    C?.sync(w);
    this.metroFlood?.sync(w.flood);
    const B = this.breakdown;
    // a broken tram whose trip left the timetable (a clock jump) ends its breakdown
    if (B.active && !this.running[B.key]) B.end(w);
    const towKey = B.tick(w, this.owner, d, step);
    if (towKey >= 0) this.tow(w, towKey);
    const off = this.newLines ? ONLY_OLD : ONLY_NEW;
    for (let o = 0; o < 2; o++) {
      const s = sToday + o * DAY_S;
      const mask = o ? this.maskYesterday : this.maskToday;
      // trips whose start lies in [s − maxDuration − linger, s + preshow]
      const from = s - d.maxDuration - LINGER_S;
      for (let t = firstFrom(starts, from); t < starts.length && starts[t]! <= s + PRESHOW_S; t++) {
        if (!(d.tripDays[t]! & mask) || d.tripDays[t]! & off) continue;
        const key = t * 2 + o;
        // still on its run from before the clock moved (below)
        if (!Number.isNaN(this.startAt[key]!)) {
          if (!jump) continue;
          this.startAt[key] = NaN;
        }
        sections += this.runTrip(w, d, key, s - starts[t]!, jump, step);
      }
    }
    // vehicles in view when the clock moved finish their run on the times they had
    if (!jump)
      for (let i = 0; i < this.activeN; i++) {
        const key = this.active[i]!;
        if (Number.isNaN(this.startAt[key]!)) continue;
        sections += this.runTrip(w, d, key, (now - this.startAt[key]!) / 1000, false, step);
        if (this.seen[key] === gen && !this.hasDrawn[key]) this.startAt[key] = NaN; // out of view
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
      } else if (!jump && this.hasDrawn[key] && this.lag[key]! > 0.5 && this.drawnS[key]! < this.dist[key]!) {
        // (not yet at its last stop. Past it, driving out: this and runOut() took turns, one stopping what the other
        // set off, and a bus crept away at 6 cm/s with a street's traffic behind it, 2026-12-25)
        const at = this.hold(w, key, this.dist[key]!, step, FINISH_MPS);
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
        const placed = this.runOut(w, d, key, step) || this.standOn(w, d, key, step);
        if (placed) {
          sections += placed;
          this.active[n++] = key;
          continue;
        }
      }
      this.running[key] = 0;
      this.rights?.forget(key);
      this.stoodOn[key] = 0;
      this.startAt[key] = NaN;
      this.mute[key] = 0;
      C?.forget(key);
      for (let k = 0; k < MAX_SECTIONS; k++) {
        const slot = this.slots[key * MAX_SECTIONS + k]!;
        if (slot >= 0) w.agents.despawn(slot, true);
        this.slots[key * MAX_SECTIONS + k] = -1;
      }
    }
    this.activeN = n;
    this.sections = sections;
    this.onStreets(w, d);
  }

  /** Trip `key`, `into` s after its start: claims, queueing, placing. Returns the sections drawn. */
  private runTrip(
    w: SimWorld,
    d: TransitData,
    key: number,
    into: number,
    jump: boolean,
    step: number,
  ): number {
    const t = key >> 1;
    const C = this.closed;
    const B = this.breakdown;
    const M = this.metroFlood;
    // far out in the city, without a vehicle (most trips, most ticks)
    if (this.asleep[key]! > w.tick) {
      if (this.running[key] && !this.awake && key !== B.key) {
        this.seen[key] = this.gen;
        return 0;
      }
      this.asleep[key] = 0;
    }
    const dist = distAt(d, d.tripProfile[t]!, into, M?.skips(t));
    if (Number.isNaN(dist)) return 0;
    this.seen[key] = this.gen;
    this.dist[key] = dist;
    if (!this.running[key]) {
      this.running[key] = 1;
      this.active[this.activeN++] = key;
    }
    if (jump) {
      // (put down anew: where it is due now may be another tram's way)
      if (this.rights?.held.has(key)) this.fadeOut(w, key);
      this.lag[key] = 0;
      this.hasDrawn[key] = 0;
      this.mute[key] = 0;
    }
    // the clock has just moved and it would stand in view, where the old service still runs: it joins
    // once it is out of view
    if (this.clock.moved && this.slots[key * MAX_SECTIONS]! < 0) this.mute[key] = 1;
    if (this.mute[key]) {
      this.cur.at(d, d.patShape[d.profPattern[d.tripProfile[t]!]!]!, dist, this.pt);
      if (!(this.pt[4]! & PT_UNDER) && w.window.shown(this.pt[0]!, this.pt[2]!)) return 0;
      this.mute[key] = 0;
    }
    // the whole metro is closed: its trains leave (underground: a fade nobody sees)
    if (w.flood.metroOff && M?.isMetro(t)) {
      if (this.hasDrawn[key]) this.fadeOut(w, key);
      return 0;
    }
    // broken down: it stands, or hangs on the recovery tram
    if (key === B.key) {
      const n = this.place(w, d, key, t, B.s, jump);
      this.drawnS[key] = B.s;
      this.hasDrawn[key] = n > 0 ? 1 : 0;
      return n;
    }
    let lim = dist;
    if (C) {
      if (C.ended[key]) return 0;
      const was = C.capped[key];
      lim = C.limit(key, t, dist, this.hasDrawn[key] ? this.drawnS[key]! : NaN, jump ? 0 : step);
      if (lim < 0) {
        this.endAtClosure(w, d, key, C.stopA >= 0);
        return 0;
      }
      // the closure lifted: it catches up with its timetable from where it stands, no jump
      if (was && !C.capped[key] && this.hasDrawn[key]) this.lag[key] = Math.max(0, dist - this.drawnS[key]!);
    }
    let at = jump ? lim : this.hold(w, key, lim, step);
    if (!jump && this.slots[key * MAX_SECTIONS]! < 0) at = this.entry(w, d, key, t, at);
    const placed = this.place(w, d, key, t, Math.max(at, 0), jump);
    for (let k = 0; k < MAX_SECTIONS; k++) {
      const sl = this.slots[key * MAX_SECTIONS + k]!;
      if (sl >= 0) w.agents.vel[sl] = Math.max(0, this.vel[key]!);
    }
    this.drawnS[key] = at;
    this.hasDrawn[key] = placed > 0 ? 1 : 0;
    return placed;
  }

  /** Vehicles out at `time` (epoch ms), for the service clock. */
  private readonly levelAt = (time: number): number => {
    const d = this.data!;
    this.updateDay(time);
    const s0 = (time - this.midnight) / 1000;
    const starts = d.tripStart;
    const off = this.newLines ? ONLY_OLD : ONLY_NEW;
    let n = 0;
    for (let o = 0; o < 2; o++) {
      const s = s0 + o * DAY_S;
      const mask = o ? this.maskYesterday : this.maskToday;
      for (let t = firstFrom(starts, s - d.maxDuration); t < starts.length && starts[t]! <= s; t++) {
        if (!(d.tripDays[t]! & mask) || d.tripDays[t]! & off) continue;
        const f = d.tripProfile[t]!;
        if (starts[t]! + d.arr[d.profStart[f + 1]! - 1]! >= s) n++;
      }
    }
    return n;
  };

  /** The clock moved by `ms`: vehicles in view keep the times they had, the others leave unseen. */
  private keepShown(w: SimWorld, ms: number): void {
    const old = this.clock.t - ms;
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      if (!Number.isNaN(this.startAt[key]!)) {
        this.startAt[key] = this.startAt[key]! + ms;
        continue;
      }
      const s0 = this.slots[key * MAX_SECTIONS]!;
      if (s0 < 0 || !this.hasDrawn[key]) continue;
      let shown = false;
      for (let k = 0; k < MAX_SECTIONS && !shown; k++) {
        const s = this.slots[key * MAX_SECTIONS + k]!;
        if (s < 0 || w.agents.flags[s]! & FLAG_UNDERGROUND) continue;
        shown = w.window.shown(w.agents.pos[s * 4]!, w.agents.pos[s * 4 + 2]!);
      }
      if (shown || key === this.breakdown.key) {
        // (its start on the old clock, moved with it: day offset 1 started the day before)
        const start = this.oldMidnight(old) + (this.data!.tripStart[key >> 1]! - (key & 1) * DAY_S) * 1000;
        this.startAt[key] = start + ms;
      } else this.fadeOut(w, key);
    }
  }

  private oldMidnight(time: number): number {
    this.updateDay(time);
    const m = this.midnight;
    this.updateDay(this.clock.t);
    return m;
  }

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

  /**
   * A train whose trip is over stays at its platform while people can see it, for up to STAND_ON_S and
   * unless another train waits for the track (it dissolved in front of the viewer 30 s after arriving).
   */
  private standOn(w: SimWorld, d: TransitData, key: number, step: number): number {
    const s0 = this.slots[key * MAX_SECTIONS]!;
    if (s0 < 0 || d.routeMode[d.tripRoute[key >> 1]!] !== MODE.rail) return 0;
    this.stoodOn[key] = this.stoodOn[key]! + step;
    if (this.stoodOn[key]! > STAND_ON_S || w.agents.flags[s0]! & FLAG_UNDERGROUND) return 0;
    let shown = false;
    for (let k = 0; k < MAX_SECTIONS && !shown; k++) {
      const s = this.slots[key * MAX_SECTIONS + k]!;
      if (s >= 0) shown = w.window.shown(w.agents.pos[s * 4]!, w.agents.pos[s * 4 + 2]!);
    }
    if (!shown) return 0;
    for (let i = 0; i < this.activeN; i++) {
      const by = this.heldBy[this.active[i]!]!;
      if (by >= 0 && this.active[i] !== key && this.sectionKey(by) === key) return 0;
    }
    this.vel[key] = 0;
    return this.place(w, d, key, key >> 1, this.drawnS[key]!, false);
  }

  /** Ticks a finished trip drove on past its last stop (runOut), for stats. */
  private ranOut = 0;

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
      clockMoves: this.clock.moves,
      tramWaits: this.rights?.refused ?? 0,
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
      brokenTowed: this.breakdown.towed,
      replaced: this.closed?.replaced ?? 0,
      busesAsked: this.closed?.busesAsked ?? 0,
    };
  }
}

/** First index of the sorted `a` with a value of at least `v`. */
function firstFrom(a: ArrayLike<number>, v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
