// How often something leaves the stops near a house by day (M8 part 6), from the timetable: a line cut by a
// closure, a drowned metro station or a tram line a project moves counts from that moment on.
import { MODE, ONLY_NEW, ONLY_OLD, type TransitData } from '../data/transit';

const FROM_S = 7 * 3600;
const TO_S = 19 * 3600;
const DAY_MIN = (TO_S - FROM_S) / 60;
/** Stops looked at from a house, as the crow flies (m). */
export const STOP_REACH_M = 900;
/** People walk this far to a better line than the nearest stop has (m on foot; estimate). */
export const BETTER_M = 600;
/** Stops kept per house: the nearest ones. */
const PER_HOME = 16;
/** A station drowned at this place shuts the metro stops this near (m). */
const STATION_M = 160;
/** No service at all. */
export const NO_WAIT = 720;

export interface ServiceNow {
  /** Whether the planned lines of a finished project run. */
  newLines: boolean;
  /** Distance along shape s from which nothing runs now (Infinity: all of it does). */
  cutFrom: (shape: number) => number;
  metroOff: boolean;
  /** Metro stations shut (x, z pairs). */
  shut: readonly number[];
}

export class StopService {
  /** Weekday trips by day per pattern: of today's lines, and with the planned ones. */
  private readonly old: Uint16Array;
  private readonly neu: Uint16Array;
  private readonly metro: Uint8Array;
  /** Departures a day per stop now. */
  readonly departures: Float32Array;
  private readonly near: Uint16Array;
  private readonly start: Uint32Array;
  private readonly dist: Float32Array;

  constructor(
    private readonly d: TransitData,
    x: ArrayLike<number>,
    z: ArrayLike<number>,
    private readonly detour: number,
  ) {
    const P = d.patShape.length;
    this.old = new Uint16Array(P);
    this.neu = new Uint16Array(P);
    this.metro = new Uint8Array(P);
    for (let t = 0; t < d.tripStart.length; t++) {
      const p = d.profPattern[d.tripProfile[t]!]!;
      if (d.routeMode[d.tripRoute[t]!] === MODE.metro) this.metro[p] = 1;
      const day = d.tripDays[t]!;
      const s = d.tripStart[t]! % 86400;
      if (!(day & 1) || s < FROM_S || s >= TO_S) continue;
      if (!(day & ONLY_NEW)) this.old[p] = this.old[p]! + 1;
      if (!(day & ONLY_OLD)) this.neu[p] = this.neu[p]! + 1;
    }
    this.departures = new Float32Array(d.stopX.length);
    [this.start, this.near, this.dist] = this.neighbours(x, z);
    this.update({ newLines: false, cutFrom: () => Infinity, metroOff: false, shut: [] });
  }

  private neighbours(x: ArrayLike<number>, z: ArrayLike<number>): [Uint32Array, Uint16Array, Float32Array] {
    const { stopX, stopZ } = this.d;
    const cells = new Map<number, number[]>();
    const key = (i: number, j: number): number => (i + 4096) * 8192 + j + 4096;
    const C = STOP_REACH_M;
    for (let s = 0; s < stopX.length; s++) {
      const k = key(Math.floor(stopX[s]! / C), Math.floor(stopZ[s]! / C));
      const c = cells.get(k);
      if (c) c.push(s);
      else cells.set(k, [s]);
    }
    const start = new Uint32Array(x.length + 1);
    const near: number[] = [];
    const dist: number[] = [];
    for (let h = 0; h < x.length; h++) {
      const got: [number, number][] = [];
      const [ci, cj] = [Math.floor(x[h]! / C), Math.floor(z[h]! / C)];
      for (let i = ci - 1; i <= ci + 1; i++)
        for (let j = cj - 1; j <= cj + 1; j++)
          for (const s of cells.get(key(i, j)) ?? []) {
            const m = Math.hypot(stopX[s]! - x[h]!, stopZ[s]! - z[h]!);
            if (m <= C) got.push([m * this.detour, s]);
          }
      got.sort((a, b) => a[0] - b[0]);
      for (const [m, s] of got.slice(0, PER_HOME)) {
        near.push(s);
        dist.push(m);
      }
      start[h + 1] = near.length;
    }
    return [start, Uint16Array.from(near), Float32Array.from(dist)];
  }

  /** Counts the departures anew. */
  update(now: ServiceNow): void {
    const { d, departures } = this;
    const trips = now.newLines ? this.neu : this.old;
    departures.fill(0);
    for (let p = 0; p < trips.length; p++) {
      const n = trips[p]!;
      if (!n || (now.metroOff && this.metro[p])) continue;
      const cut = now.cutFrom(d.patShape[p]!);
      // (nobody gets on at the last stop)
      for (let k = d.patStart[p]!; k + 1 < d.patStart[p + 1]!; k++) {
        if (d.patDist[k]! >= cut) break;
        const s = d.patStop[k]!;
        if (this.metro[p] && now.shut.length && this.drowned(s, now.shut)) continue;
        departures[s] = departures[s]! + n;
      }
    }
  }

  private drowned(s: number, shut: readonly number[]): boolean {
    for (let k = 0; k < shut.length; k += 2)
      if (Math.hypot(this.d.stopX[s]! - shut[k]!, this.d.stopZ[s]! - shut[k + 1]!) < STATION_M) return true;
    return false;
  }

  /** out[0]: metres on foot to the nearest stop with service; out[1]: minutes between departures of the best line near. */
  at(home: number, out: Float32Array): void {
    out[0] = STOP_REACH_M * this.detour;
    out[1] = NO_WAIT;
    let first = true;
    for (let k = this.start[home]!; k < this.start[home + 1]!; k++) {
      const n = this.departures[this.near[k]!]!;
      if (n <= 0) continue;
      const m = this.dist[k]!;
      if (first) out[0] = m;
      else if (m > BETTER_M) return;
      first = false;
      out[1] = Math.min(out[1]!, DAY_MIN / n);
    }
  }
}
