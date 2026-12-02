// Transit system: every PID vehicle of the area, positioned from the timetable at the game clock
// (docs/m4-plan.md "Two clocks"). Vehicles appear at their first stop (a terminus, or where the trip
// enters the area) and leave at their last one, dissolving in and out (natural sources and sinks).
// Long vehicles are drawn as sections, each its own agent, so they bend through curves.
import { pragueParts } from '../../core/clock';
import { fetchBinary } from '../../data/decode';
import { FLAG_DRAPE, FLAG_JUMP, FLAG_LEAVING, FLAG_SOURCE, FLAG_UNDERGROUND } from '../protocol';
import { KIND } from '../kinds';
import { decodeTransit, MODE, type TransitData } from '../data/transit';
import type { SimSystem, SimWorld } from '../world';
import { distAt, LINGER_S, PRESHOW_S, shapePoint, spreadEqualTimes } from './timetable';

/** Sections per vehicle, section length and gap (m), by GTFS mode. */
const SECTIONS: Record<number, [kind: number, n: number, len: number, gap: number]> = {
  [MODE.tram]: [KIND.tram, 3, 10.3, 0.4], // Škoda 15T, 31 m
  [MODE.metro]: [KIND.metro, 5, 19.2, 0.6], // M1, 5 cars
  [MODE.rail]: [KIND.train, 4, 26.4, 0.6],
  [MODE.bus]: [KIND.bus, 1, 12, 0],
  [MODE.trolleybus]: [KIND.trolleybus, 1, 12, 0],
  [MODE.funicular]: [KIND.funicular, 1, 13, 0],
  [MODE.ferry]: [KIND.ferry, 1, 14, 0],
};
const MAX_SECTIONS = 5;
const DAY_S = 86400;

export class TransitSystem implements SimSystem {
  readonly name = 'transit';
  data: TransitData | null = null;
  private owner = 0;
  /** Per key (trip × 2 + day offset): agent slots of its sections (-1 = none). */
  private slots = new Int32Array(0);
  private seen = new Uint32Array(0);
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
  /** Front distance along the shape per key, for queries. */
  private dist = new Float64Array(0);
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
    this.data = d;
    const keys = d.tripStart.length * 2;
    this.slots = new Int32Array(keys * MAX_SECTIONS).fill(-1);
    this.seen = new Uint32Array(keys);
    this.active = new Int32Array(keys);
    this.dist = new Float64Array(keys);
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
        sections += this.place(w, d, key, t, dist, jump);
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
      for (let k = 0; k < MAX_SECTIONS; k++) {
        const slot = this.slots[key * MAX_SECTIONS + k]!;
        if (slot >= 0) w.agents.despawn(slot, true);
        this.slots[key * MAX_SECTIONS + k] = -1;
      }
    }
    this.activeN = n;
    this.sections = sections;
  }

  private place(w: SimWorld, d: TransitData, key: number, trip: number, dist: number, jump: boolean): number {
    const mode = d.routeMode[d.tripRoute[trip]!]!;
    const [kind, n, len, gap] = SECTIONS[mode] ?? SECTIONS[MODE.bus]!;
    const base = key * MAX_SECTIONS;
    if (this.slots[base]! < 0) {
      for (let k = 0; k < n; k++) {
        const slot = w.agents.spawn(this.owner, kind, FLAG_SOURCE);
        if (slot < 0) {
          for (let j = 0; j < k; j++) w.agents.despawn(this.slots[base + j]!, false);
          for (let j = 0; j < k; j++) this.slots[base + j] = -1;
          this.dropped++;
          return 0;
        }
        this.slots[base + k] = slot;
      }
      this.active[this.activeN++] = key;
    }
    const shape = d.patShape[d.profPattern[d.tripProfile[trip]!]!]!;
    const pt = this.pt;
    for (let k = 0; k < n; k++) {
      const slot = this.slots[base + k]!;
      shapePoint(d, shape, dist - k * (len + gap) - len / 2, pt);
      const drape = Number.isNaN(pt[1]!);
      w.agents.set(slot, pt[0]!, drape ? 0 : pt[1]!, pt[2]!, pt[3]!);
      const keep = w.agents.flags[slot]! & (FLAG_SOURCE | FLAG_LEAVING);
      w.agents.flags[slot] =
        keep | (pt[4] ? FLAG_UNDERGROUND : 0) | (drape ? FLAG_DRAPE : 0) | (jump ? FLAG_JUMP : 0);
    }
    return n;
  }

  /** Running trips: [trip, day offset (0 today, 1 yesterday), front distance m, x, z of the front]. */
  query(w: SimWorld): unknown {
    const d = this.data;
    if (!d) return null;
    const trips: number[][] = [];
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      const t = key >> 1;
      const shape = d.patShape[d.profPattern[d.tripProfile[t]!]!]!;
      shapePoint(d, shape, this.dist[key]!, this.pt);
      trips.push([t, key & 1, this.dist[key]!, this.pt[0]!, this.pt[2]!]);
    }
    return {
      time: w.time,
      sToday: this.sToday,
      maskToday: this.maskToday,
      maskYesterday: this.maskYesterday,
      trips,
    };
  }

  stats(): Record<string, number> {
    return { trips: this.activeN, sections: this.sections, dropped: this.dropped };
  }
}
