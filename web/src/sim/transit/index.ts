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
import { decodeTransit, MODE, type TransitData } from '../data/transit';
import { ZONE_OUTSIDE } from '../lod-window';
import type { SimSystem, SimWorld } from '../world';
import { distAt, LINGER_S, PRESHOW_S, shapePoint, spreadEqualTimes } from './timetable';
import { consistOf, MAX_SECTIONS } from './consists';
import { smoothRailShapes } from './smooth';

const DAY_S = 86400;
/** Clear distance a transit vehicle keeps to whatever is ahead on its track or lane (m). */
const MIN_GAP_M = 3;
/** Most a vehicle falls behind its timetable position while held up (m); past it, it drives
 * through (the fail-safe that keeps the timetable). */
const LAG_MAX_M = 150;
/** Catch-up speed above the timetable once the way is clear (m per game second). */
const CATCH_UP_MPS = 3;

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
  private dropped = 0;
  /** Recent silent removals (left the buffer): [tick, x, z, camX, camZ] for tests and debugging. */
  private readonly drops: number[][] = [];
  /** Front distance along the shape per key (timetable), for queries. */
  private dist = new Float64Array(0);
  /** Per key: metres the vehicle is held behind its timetable position (queueing), ≥ 0. */
  private lag = new Float32Array(0);
  /** Per key: front point (x, z) last tick, to check the ground covered since. */
  private front = new Float32Array(0);
  private hasFront = new Uint8Array(0);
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
    this.front = new Float32Array(keys * 2);
    this.hasFront = new Uint8Array(keys);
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

  tick(w: SimWorld): void {
    const d = this.data;
    if (!d) return;
    this.updateDay(w.time);
    const sToday = (w.time - this.midnight) / 1000;
    this.sToday = sToday;
    // a clock jump (time slider, season) moves every vehicle discontinuously: no interpolation
    const step = Math.abs(w.time - this.lastTime) / 1000;
    const expected = 0.1 * 60 * w.speed;
    const jump = Number.isNaN(step) || step > Math.max(30, 3 * expected);
    this.lastTime = w.time;
    const gen = ++this.gen;
    const starts = d.tripStart;
    let sections = 0;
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
        if (jump) this.lag[key] = 0;
        sections += this.place(w, d, key, t, Math.max(dist - this.lag[key]!, 0), jump);
      }
    }
    // trips no longer out leave at their last stop (or everywhere after a clock jump)
    let n = 0;
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      if (this.seen[key] === gen) {
        this.active[n++] = key;
        continue;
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
    this.space(w, jump ? 0 : step);
  }

  /**
   * Queueing: each vehicle with agents looks along its track from last tick's front over the ground
   * it covered plus a margin. Something in the way (a vehicle heading the same way, a person) holds it
   * back (lag grows); a clear way lets it catch up with the timetable at CATCH_UP_MPS.
   */
  private space(w: SimWorld, gameStep: number): void {
    const pos = w.agents.pos;
    let held = 0;
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      const s0 = this.slots[key * MAX_SECTIONS]!;
      if (s0 < 0 || w.agents.flags[s0]! & FLAG_UNDERGROUND) {
        this.lag[key] = 0;
        this.hasFront[key] = 0;
        continue;
      }
      const look = kindLook(w.agents.kind[s0]!);
      const h = pos[s0 * 4 + 3]!;
      const fx = pos[s0 * 4]! + Math.cos(h) * look.length * 0.5;
      const fz = pos[s0 * 4 + 2]! + Math.sin(h) * look.length * 0.5;
      // from last tick's front, along the new heading: the ground covered and a margin
      const px = this.hasFront[key] ? this.front[key * 2]! : fx;
      const pz = this.hasFront[key] ? this.front[key * 2 + 1]! : fz;
      const moved = Math.max(0, (fx - px) * Math.cos(h) + (fz - pz) * Math.sin(h));
      const gap = w.obstacles.ahead(px, pz, h, moved + 25, 1.0, 7, 0.6, s0, -1, -1);
      const need = moved + MIN_GAP_M - gap; // how far the front is past where it should stop
      let lag = this.lag[key]!;
      if (need > 0 && lag < LAG_MAX_M) {
        lag = Math.min(LAG_MAX_M, lag + need);
        held++;
      } else if (lag > 0) {
        const room = Math.max(0, gap - moved - MIN_GAP_M);
        lag = Math.max(0, lag - Math.min(CATCH_UP_MPS * gameStep, room));
      }
      this.lag[key] = lag;
      this.front[key * 2] = fx;
      this.front[key * 2 + 1] = fz;
      this.hasFront[key] = 1;
    }
    this.held = held;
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
    // each section hangs between its front and rear end on the track (a chord of the curve), the
    // next one starting a coupler gap behind: coupled bodies, no section with its own heading
    let outside = 0;
    let far = 0;
    let s = dist;
    for (let k = 0; k < n; k++) {
      const len = kindLook(kinds[k]!).length;
      shapePoint(d, shape, s, pt);
      const fx = pt[0]!;
      const fz = pt[2]!;
      shapePoint(d, shape, s - len, pt);
      const rx = pt[0]!;
      const rz = pt[2]!;
      shapePoint(d, shape, s - len / 2, pt); // height and underground flag at the middle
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
      this.hasFront[key] = 0;
      return 0;
    }
    if (this.slots[base]! < 0) {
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
      }
    }
    for (let k = 0; k < n; k++) {
      const slot = this.slots[base + k]!;
      const o = k * 5;
      const drape = Number.isNaN(sp[o + 1]!);
      w.agents.set(slot, sp[o]!, drape ? 0 : sp[o + 1]!, sp[o + 2]!, sp[o + 3]!);
      const keep = w.agents.flags[slot]! & (FLAG_SOURCE | FLAG_LEAVING);
      w.agents.flags[slot] =
        keep | (sp[o + 4] ? FLAG_UNDERGROUND : 0) | (drape ? FLAG_DRAPE : 0) | (jump ? FLAG_JUMP : 0);
    }
    return n;
  }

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
      trips.push([t, key & 1, this.dist[key]!, this.pt[0]!, this.pt[2]!, this.lag[key]!]);
    }
    return {
      time: w.time,
      sToday: this.sToday,
      maskToday: this.maskToday,
      maskYesterday: this.maskYesterday,
      drops: this.drops,
      trips,
    };
  }

  stats(): Record<string, number> {
    return { trips: this.activeN, sections: this.sections, dropped: this.dropped, held: this.held };
  }
}
