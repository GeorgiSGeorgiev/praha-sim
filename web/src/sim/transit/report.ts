// Transit as plain data, for tests and tools (simQuery): the running trips, one agent, the shapes.
import { KIND } from '../kinds';
import { MODE } from '../data/transit';
import { FLAG_DRAPE, FLAG_UNDERGROUND } from '../protocol';
import { TRANSIT0, waitRow } from '../waits';
import type { SimWorld } from '../world';
import { MAX_SECTIONS } from './consists';
import { shapeKinks, shapeNear } from './kinks';
import { TransitPlace } from './placing';
import { DAY_S } from './state';
import { shapePoint } from './timetable';
import { peopleInside, roomOf, timeAt, type TransitProfile } from './profile';
import { pragueParts } from '../../core/clock';

/** How far ahead of a train its signal turns green (m; estimate). */
const WAY_M = 450;
/** The way on is drawn this far for the card (m). */
const WAY_SHOWN_M = 2500;

export abstract class TransitReport extends TransitPlace {
  /** Which vehicles stand held up, and by whom (query 'waits'; a stop of the timetable is no wait). */
  waits(w: SimWorld, out: number[][]): void {
    for (let k = 0; k < this.activeN; k++) {
      const key = this.active[k]!;
      const slot = this.slots[key * MAX_SECTIONS]!;
      if (slot < 0 || !this.heldT[key]) continue;
      waitRow(w, out, slot, this.heldS[key]!, TRANSIT0 + this.holdWhy[key]!, this.heldBy[key]!);
    }
  }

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

  /**
   * For someone riding along with the vehicle agent `id`: [route, next stop, last stop, seconds of timetable
   * to it, 1 while it stands at a stop]; null if it is no transit vehicle.
   */
  rideInfo(w: SimWorld, id: number): number[] | null {
    const d = this.data;
    const slot = w.agents.id.indexOf(id);
    if (slot < 0 || !d) return null;
    const key = this.sectionKey(slot);
    if (key < 0) return null;
    const trip = key >> 1;
    const prof = d.tripProfile[trip]!;
    const pat = d.profPattern[prof]!;
    const [a, b] = [d.patStart[pat]!, d.patStart[pat + 1]!];
    // (where it is, not where the timetable has it)
    const s = this.hasDrawn[key] ? this.drawnS[key]! : this.dist[key]!;
    let k = a;
    while (k < b - 1 && d.patDist[k]! < s - 1) k++;
    const stands = Math.abs(d.patDist[k]! - s) < 3 && Math.abs(this.vel[key]!) < 0.5;
    // at a stop it is already bound for the one after
    const next = stands && k < b - 1 ? k + 1 : k;
    const secs = Math.max(0, d.patDist[next]! - s) / 7;
    return [d.tripRoute[trip]!, d.patStop[next]!, d.patStop[b - 1]!, Math.round(secs), stands ? 1 : 0];
  }

  /**
   * Trams and trains that stand at a stop and leave it by the timetable within `ahead` seconds: [agent id, seconds]
   * each (query 'doors': the warning before their doors close, audio/world.ts).
   */
  leaving(w: SimWorld, ahead = 9): number[] {
    const d = this.data;
    const out: number[] = [];
    if (!d) return out;
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      const slot = this.slots[key * MAX_SECTIONS]!;
      const mode = d.routeMode[d.tripRoute[key >> 1]!]!;
      if (slot < 0 || !this.hasDrawn[key] || (mode !== MODE.tram && mode !== MODE.rail)) continue;
      if (w.agents.flags[slot]! & FLAG_UNDERGROUND || Math.abs(this.vel[key]!) > 0.3) continue;
      const trip = key >> 1;
      const prof = d.tripProfile[trip]!;
      const pat = d.profPattern[prof]!;
      const [a, b] = [d.patStart[pat]!, d.patStart[pat + 1]!];
      const start = this.startAt[key]!;
      const into = Number.isNaN(start) ? this.sToday + (key & 1) * DAY_S - d.tripStart[trip]! : (this.clock.t - start) / 1000; // prettier-ignore
      // (the last stop is no place to leave from)
      for (let k = a; k < b - 1; k++) {
        if (Math.abs(d.patDist[k]! - this.drawnS[key]!) > 3) continue;
        const left = d.dep[d.profStart[prof]! + k - a]! - into;
        if (left > 0 && left <= ahead) out.push(w.agents.id[slot]!, left);
        break;
      }
    }
    return out;
  }

  /** The card of the vehicle agent `id` (query 'vehicle:<id>'); null if it runs no line. */
  profile(w: SimWorld, id: number): TransitProfile | null {
    const d = this.data;
    const ride = this.rideInfo(w, id);
    const slot = w.agents.id.indexOf(id);
    const key = this.sectionKey(slot);
    if (!d || !ride || key < 0) return null;
    const trip = key >> 1;
    const prof = d.tripProfile[trip]!;
    const pat = d.profPattern[prof]!;
    const [a, b] = [d.patStart[pat]!, d.patStart[pat + 1]! - 1];
    const s = this.drawnS[key]!;
    let room = 0;
    for (let k = 0; k < MAX_SECTIONS; k++) {
      const q = this.slots[key * MAX_SECTIONS + k]!;
      if (q >= 0) room += roomOf(w.agents.kind[q]!);
    }
    let k = a;
    while (k < b && d.patDist[k + 1]! < s + 1) k++;
    const start = this.startAt[key]!;
    const into = Number.isNaN(start)
      ? this.sToday + (key & 1) * DAY_S - d.tripStart[trip]!
      : (this.clock.t - start) / 1000;
    const pp = pragueParts(w.time);
    const day = new Date(Date.UTC(pp.year, pp.month - 1, pp.day)).getUTCDay();
    const shape = d.patShape[pat]!;
    const end = d.patDist[b]!;
    const [x, y, z] = [0, 1, 2].map((q) => w.agents.pos[slot * 4 + q]!);
    const way = [x!, y! || 0, z!]; // (NaN: on the ground)
    for (let at = s + 10; at <= Math.min(end, s + WAY_SHOWN_M); at += 10) {
      shapePoint(d, shape, at, this.pt);
      way.push(this.pt[0]!, Number.isNaN(this.pt[1]!) ? 0 : this.pt[1]!, this.pt[2]!);
    }
    return {
      type: 'transit',
      id,
      kind: w.agents.kind[slot]!,
      mode: d.routeMode[d.tripRoute[trip]!]!,
      route: ride[0]!,
      next: ride[1]!,
      last: ride[2]!,
      secs: ride[3]!,
      atStop: ride[4] === 1,
      late: Math.max(0, Math.round(into - timeAt(d, prof, s))),
      stood: this.heldT[key]! / 10,
      why: this.heldT[key] ? TRANSIT0 + this.holdWhy[key]! : 0,
      people: peopleInside(room, pp.hours, day % 6 === 0, trip, (k - a) / Math.max(1, b - a)),
      room,
      x: x!,
      z: z!,
      way: way.map((v) => Math.round(v * 10) / 10),
      goal: {
        x: d.stopX[d.patStop[ride[4] ? k : Math.min(b, k + 1)]!]!,
        z: d.stopZ[d.patStop[ride[4] ? k : Math.min(b, k + 1)]!]!,
        kind: 0,
      },
    };
  }

  /** The way ahead of every train in the window: [x, z …] from its front, a point each 10 m (railway signals). */
  trainWays(w: SimWorld): number[][] {
    const d = this.data;
    const out: number[][] = [];
    if (!d) return out;
    for (let i = 0; i < this.activeN; i++) {
      const key = this.active[i]!;
      const slot = this.slots[key * MAX_SECTIONS]!;
      if (slot < 0 || w.agents.kind[slot] !== KIND.trainHead) continue;
      const shape = d.patShape[d.profPattern[d.tripProfile[key >> 1]!]!]!;
      const way: number[] = [];
      for (let s = 0; s <= WAY_M; s += 10) {
        shapePoint(d, shape, this.drawnS[key]! + s, this.pt);
        way.push(this.pt[0]!, this.pt[2]!);
      }
      out.push(way);
    }
    return out;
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
      time: this.clock.t,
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
}
