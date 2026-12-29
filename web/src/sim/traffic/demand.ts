// Traffic demand on links: density (vehicles per metre of lane) and turn weights per hour. Uses the
// macro flows (11_demand_assignment) when loaded; until then a profile by road class (estimate).
import type { Links } from './links';

/** Vehicles per km per lane at the daily peak by class (1 motorway … 9 service): estimates. */
const PEAK_DENSITY = [0, 22, 20, 18, 14, 10, 6, 4, 2, 1.2];
/** Share of the peak by hour of day (Prague urban profile, estimate). */
export const HOURLY = [
  0.12, 0.08, 0.06, 0.06, 0.1, 0.28, 0.62, 0.95, 1, 0.82, 0.74, 0.76, 0.8, 0.8, 0.84, 0.94, 1, 0.98, 0.84,
  0.62, 0.46, 0.36, 0.26, 0.18,
];

export interface MacroFlows {
  /** veh/h per [hour × links + link] */
  flow: Uint16Array;
  /** km/h per [hour × links + link] */
  speed: Uint8Array;
  /** Links of the published network (Demand.src maps edited links onto them). */
  n: number;
  /** Per link: lorries over 3.5 t in per mille of the daily flow (11 heavy class; optional). */
  heavy?: Uint8Array;
}

export class Demand {
  macro: MacroFlows | null = null;
  /**
   * Per link: the published link whose macro flows it carries (a piece of a road the editor split
   * keeps the road's flows), or -1 for a road drawn in the editor (class profile). Null: identity.
   */
  src: Int32Array | null = null;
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
    const m = this.src ? this.src[l]! : l;
    if (this.macro && m >= 0 && m < this.macro.n) {
      const n = this.macro.n;
      const q = this.macro.flow[h0 * n + m]! * (1 - f) + this.macro.flow[h1 * n + m]! * f;
      const v =
        Math.max(3, this.macro.speed[h0 * n + m]! * (1 - f) + this.macro.speed[h1 * n + m]! * f) / 3.6;
      return q / 3600 / v / L.lanes[l]!;
    }
    const p = HOURLY[h0]! * (1 - f) + HOURLY[h1]! * f;
    return ((PEAK_DENSITY[L.cls[l]!] ?? 1) * p) / 1000;
  }

  /** Speed on link l at hour h (m/s): what the traffic of that hour leaves of the limit. */
  speed(l: number, h: number): number {
    const m = this.src ? this.src[l]! : l;
    if (!this.macro || m < 0 || m >= this.macro.n) return this.links.speed[l]!;
    return this.macro.speed[(Math.floor(h) % 24) * this.macro.n + m]! / 3.6 || this.links.speed[l]!;
  }

  /** Share of lorries over 3.5 t on link l (macro heavy class), or -1 where it is not known. */
  heavyShare(l: number): number {
    const m = this.src ? this.src[l]! : l;
    const h = this.macro?.heavy;
    return h && m >= 0 && m < h.length ? h[m]! / 1000 : -1;
  }

  /** Weight of link l as the next link at a junction (its flow share). */
  turnWeight(l: number, h: number): number {
    const m = this.src ? this.src[l]! : l;
    if (this.macro && m >= 0 && m < this.macro.n)
      return this.macro.flow[(Math.floor(h) % 24) * this.macro.n + m]! + 1;
    const L = this.links;
    const profile = (PEAK_DENSITY[L.cls[l]!] ?? 1) * L.lanes[l]!;
    // beside macro flows (veh/h) a drawn road weighs its profile flow: density × speed (km/h)
    return this.macro ? profile * HOURLY[Math.floor(h) % 24]! * L.speed[l]! * 3.6 + 1 : profile;
  }
}
