// The metro in a flood (M6b Part 5): trains run through the stations that are shut without stopping, as
// in June 2013, and none run while the whole network is closed (events/flood-metro.ts decides both).
import { MODE, type TransitData } from '../data/transit';
import type { FloodState } from '../flood-state';

/** A platform within this of a shut station's place belongs to it (m). */
const STATION_M = 220;

export class MetroFlood {
  private rev = -1;
  /** Per route: 1 for the metro. */
  private readonly metro: Uint8Array;
  /** Per stop: 1 while its station is shut; null while none is. */
  private shut: Uint8Array | null = null;
  private readonly stops: number[] = [];
  /** The lines' stations in order, from the longest pattern of each metro route (x, z pairs). */
  readonly lines: number[][] = [];

  constructor(private readonly d: TransitData) {
    this.metro = Uint8Array.from(d.routeMode, (m) => (m === MODE.metro ? 1 : 0));
    const best = new Map<number, number>();
    const all = new Set<number>();
    for (let t = 0; t < d.tripRoute.length; t++) {
      const r = d.tripRoute[t]!;
      if (!this.metro[r]) continue;
      const p = d.profPattern[d.tripProfile[t]!]!;
      const n = d.patStart[p + 1]! - d.patStart[p]!;
      const b = best.get(r);
      if (b === undefined || n > d.patStart[b + 1]! - d.patStart[b]!) best.set(r, p);
      if (b !== p) for (let k = d.patStart[p]!; k < d.patStart[p + 1]!; k++) all.add(d.patStop[k]!);
    }
    this.stops.push(...all);
    for (const p of best.values()) {
      const line: number[] = [];
      for (let k = d.patStart[p]!; k < d.patStart[p + 1]!; k++)
        line.push(d.stopX[d.patStop[k]!]!, d.stopZ[d.patStop[k]!]!);
      this.lines.push(line);
    }
  }

  sync(f: FloodState): void {
    if (f.metroLines !== this.lines) f.metroLines = this.lines;
    if (f.metroRev === this.rev) return;
    this.rev = f.metroRev;
    this.shut = null;
    if (!f.metroShut.length) return;
    const shut = new Uint8Array(this.d.stopX.length);
    for (const s of this.stops)
      for (let k = 0; k < f.metroShut.length; k += 2)
        if (
          Math.hypot(this.d.stopX[s]! - f.metroShut[k]!, this.d.stopZ[s]! - f.metroShut[k + 1]!) < STATION_M
        )
          shut[s] = 1;
    this.shut = shut;
  }

  isMetro(trip: number): boolean {
    return this.metro[this.d.tripRoute[trip]!] === 1;
  }

  /** The stops a trip does not serve now (null: it serves all). */
  skips(trip: number): Uint8Array | null {
    return this.shut && this.isMetro(trip) ? this.shut : null;
  }
}
