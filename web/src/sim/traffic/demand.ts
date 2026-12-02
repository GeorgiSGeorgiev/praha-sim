// Traffic demand on links: density (vehicles per metre of lane) and turn weights per hour. Uses the
// macro flows (11_demand_assignment) when loaded; until then a profile by road class (estimate).
import type { Links } from './links';

/** Vehicles per km per lane at the daily peak by class (1 motorway … 9 service): estimates. */
const PEAK_DENSITY = [0, 22, 20, 18, 14, 10, 6, 4, 2, 1.2];
/** Share of the peak by hour of day (Prague urban profile, estimate). */
const HOURLY = [
  0.12, 0.08, 0.06, 0.06, 0.1, 0.28, 0.62, 0.95, 1, 0.82, 0.74, 0.76, 0.8, 0.8, 0.84, 0.94, 1, 0.98, 0.84,
  0.62, 0.46, 0.36, 0.26, 0.18,
];

export interface MacroFlows {
  /** veh/h per [hour × links + link] */
  flow: Uint16Array;
  /** km/h per [hour × links + link] */
  speed: Uint8Array;
}

export class Demand {
  macro: MacroFlows | null = null;
  private hour = -1;
  private h0 = 0;
  private h1 = 1;
  private f = 0;
  constructor(private readonly links: Links) {}

  /** Vehicles per metre of one lane on link l at hour h (fractional hours interpolate). */
  density(l: number, h: number): number {
    const L = this.links;
    if (h !== this.hour) {
      // the hour changes rarely: the interpolation terms are kept between calls
      this.hour = h;
      this.h0 = Math.floor(h) % 24;
      this.h1 = (this.h0 + 1) % 24;
      this.f = h - Math.floor(h);
    }
    const h0 = this.h0;
    const h1 = this.h1;
    const f = this.f;
    if (this.macro) {
      const n = L.n;
      const q = this.macro.flow[h0 * n + l]! * (1 - f) + this.macro.flow[h1 * n + l]! * f;
      const v =
        Math.max(3, this.macro.speed[h0 * n + l]! * (1 - f) + this.macro.speed[h1 * n + l]! * f) / 3.6;
      return q / 3600 / v / L.lanes[l]!;
    }
    const p = HOURLY[h0]! * (1 - f) + HOURLY[h1]! * f;
    return ((PEAK_DENSITY[L.cls[l]!] ?? 1) * p) / 1000;
  }

  /** Weight of link l as the next link at a junction (its flow share). */
  turnWeight(l: number, h: number): number {
    if (this.macro) return this.macro.flow[(Math.floor(h) % 24) * this.links.n + l]! + 1;
    return (PEAK_DENSITY[this.links.cls[l]!] ?? 1) * this.links.lanes[l]!;
  }
}
