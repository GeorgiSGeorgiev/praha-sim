// Air and noise of the streets (data/curated/air_noise.yaml): what the hour's traffic (macro_flows.bin) gives
// off, spread over a grid. An estimate: the factors are set so that the yearly means fit the measuring
// stations, and the noise fits the points of the ministry's noise map; houses are not modelled one by one,
// only the usual loss behind the first row. Built a slice at a time, so no frame waits for it.
import { decodeNetwork, EDGE_TUNNEL, type NetworkData } from '../sim/data/network';
import type { MacroFlows } from '../sim/traffic/demand';

export type { NetworkData, MacroFlows };
export { decodeNetwork };

export const CELL_M = 25;
const REACH_M = 240;
const STEP_M = 20;
/** The very first field is shown once the roads this near to the view are in it (m); the rest of the city follows. */
const FIRST_M = 2000;
/** g per vehicle-km, the car and the lorry (their road dust is added by DUST). */
const NOX = { car: 0.4, truck: 4 } as const;
const PM = { car: 0.04, truck: 0.2 } as const;
/** Set to the stations' yearly means (µg/m³ per emission of the kernel). */
const NO2 = { k: 0.23, p: 0.45 } as const; // (beside a busy road the ozone runs out: less than in proportion)
const PM10 = { k: 1, p: 0.25 } as const; // (the stations at main roads measure hardly more than those off them)
/** What blows in from outside the streets, yearly mean, and how much more there is in winter (half the swing). */
const BACK = { no2: 14.5, pm: 18 } as const;
const SWING = { no2: 0.27, pm: 0.2 } as const;
/** Noise: one car an hour on a metre of road, heard at a metre (dB); a lorry counts as this many cars. */
const NOISE_DB = 48.5;
const TRUCK_CARS = 8;
/** The quiet of a yard far from any road (dB). */
const QUIET_DB = 40;

/** What the weather does to the air: inversions and calm keep it in, wind carries it off (estimates). */
export function dispersion(wind: number, fog: number, rain: number): number {
  const calm = 1 + 0.3 * Math.max(0, 1 - wind / 2);
  const blown = 1 - 0.3 * Math.min(1, Math.max(0, (wind - 3) / 4));
  return calm * blown * (1 + 0.4 * fog) * (1 - 0.15 * Math.min(1, rain / 2));
}

/** The hour's share in the noise of day, evening and night (Lden: 5 dB more in the evening, 10 dB at night). */
const denWeight = (h: number): number => (h >= 22 || h < 6 ? 10 : h >= 18 ? 10 ** 0.5 : 1);

/** −1 (July) … 1 (January). */
const winter = (month: number): number => Math.cos(((month - 1) * Math.PI) / 6);

export class StreetField {
  readonly x0: number;
  readonly z0: number;
  readonly nx: number;
  readonly nz: number;
  /** Traffic's part of NO₂ and PM10 before weather, and the noise as energy. */
  private no2: Float32Array;
  private pm: Float32Array;
  private noise: Float32Array;
  private next: [Float32Array, Float32Array, Float32Array];
  private readonly airK: Float32Array;
  private readonly noiseK: Float32Array;
  private edge = -1;
  private hour = -1;
  /** Raised each time a new field is complete, and once before for the part round the view. */
  rev = 0;
  /** The roads from the nearest to `start` to the farthest, and how many of them make the first part. */
  private order: Uint32Array | null = null;
  private first = 0;
  private start = [0, 0];
  /** So far from `start` the field holds all that is heard and smelt there (m). */
  private known = Infinity;

  constructor(
    readonly net: NetworkData,
    readonly macro: MacroFlows,
    /** The area it covers, where more streets come later (sim/region/); else that of the streets. */
    area?: { minX: number; minZ: number; maxX: number; maxZ: number },
  ) {
    let [ax, az, bx, bz] = area
      ? [area.minX, area.minZ, area.maxX, area.maxZ]
      : [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; !area && i < net.vx.length; i++) {
      ax = Math.min(ax, net.vx[i]!);
      bx = Math.max(bx, net.vx[i]!);
      az = Math.min(az, net.vz[i]!);
      bz = Math.max(bz, net.vz[i]!);
    }
    this.x0 = Math.floor(ax / CELL_M) * CELL_M;
    this.z0 = Math.floor(az / CELL_M) * CELL_M;
    this.nx = Math.ceil((bx - this.x0) / CELL_M);
    this.nz = Math.ceil((bz - this.z0) / CELL_M);
    const n = this.nx * this.nz;
    const grid = (): Float32Array => new Float32Array(n);
    [this.no2, this.pm, this.noise, this.next] = [grid(), grid(), grid(), [grid(), grid(), grid()]];
    // kernels by the squared distance, in steps of 16 m²
    const K = Math.ceil((REACH_M * REACH_M) / 16) + 1;
    this.airK = new Float32Array(K);
    this.noiseK = new Float32Array(K);
    for (let i = 0; i < K; i++) {
      const d = Math.sqrt(i * 16);
      const end = Math.max(0, 1 - d / REACH_M);
      this.airK[i] = (end * 1) / (1 + (d / 22) ** 1.7);
      // spreading, and the houses of the first row in the way
      this.noiseK[i] = (end / (d * d + 36)) * (0.12 + 0.88 * Math.exp(-(Math.max(0, d - 14) ** 2) / 700));
    }
  }

  /** Works from (x, z) outwards, so that the first field can be shown there long before the whole city is done. */
  from(x: number, z: number): void {
    const { net } = this;
    const E = net.edgeFrom.length;
    const near = new Float32Array(E).fill(Infinity);
    for (let e = 0; e < E; e++)
      for (let i = net.vertStart[e]!; i + 1 < net.vertStart[e + 1]!; i++) {
        const [ax, az, bx, bz] = [net.vx[i]!, net.vz[i]!, net.vx[i + 1]!, net.vz[i + 1]!];
        const d = Math.hypot((ax + bx) / 2 - x, (az + bz) / 2 - z) - Math.hypot(bx - ax, bz - az) / 2;
        near[e] = Math.min(near[e]!, d);
      }
    this.order = Uint32Array.from(near.keys()).sort((a, b) => near[a]! - near[b]!);
    this.first = near.reduce((n, d) => n + (d < FIRST_M ? 1 : 0), 0);
    this.start = [x, z];
  }

  /** Whether the field holds all that reaches (x, z). */
  knows(x: number, z: number): boolean {
    return this.rev > 0 && Math.hypot(x - this.start[0]!, z - this.start[1]!) <= this.known;
  }

  /** Starts on an hour (0–23), or the mean of the day (−2; noise as Lden), unless it is done or under way. */
  aim(hour: number, again = false): void {
    if (hour === this.hour && !again) return;
    this.hour = hour;
    this.edge = 0;
    for (const g of this.next) g.fill(0);
  }

  get busy(): boolean {
    return this.edge >= 0;
  }

  /** Works through up to `edges` roads; true when a new field is ready. */
  work(edges: number): boolean {
    if (this.edge < 0) return false;
    const E = this.net.edgeFrom.length;
    const to = Math.min(E, this.edge + edges);
    for (; this.edge < to; this.edge++) this.road(this.order ? this.order[this.edge]! : this.edge);
    if (this.edge < E) {
      if (this.rev > 0 || !this.order || this.edge < this.first) return false;
      this.no2.set(this.next[0]);
      this.pm.set(this.next[1]);
      this.noise.set(this.next[2]);
      this.known = FIRST_M - REACH_M;
      this.rev++;
      return false;
    }
    this.edge = -1;
    this.known = Infinity;
    const old: [Float32Array, Float32Array, Float32Array] = [this.no2, this.pm, this.noise];
    [this.no2, this.pm, this.noise] = this.next;
    this.next = old;
    this.rev++;
    return true;
  }

  private flowOf(link: number): number {
    const L = this.macro.n;
    if (this.hour >= 0) return this.macro.flow[this.hour * L + link]!;
    let s = 0;
    for (let h = 0; h < 24; h++) s += this.macro.flow[h * L + link]!;
    return s / 24;
  }

  /** Vehicles an hour that would make the same Lden all day long. */
  private denFlow(e: number): number {
    const { flow, n } = this.macro;
    let s = 0;
    for (let h = 0; h < 24; h++) s += (flow[h * n + 2 * e]! + flow[h * n + 2 * e + 1]!) * denWeight(h);
    return s / 24;
  }

  private road(e: number): void {
    const { net, macro, nx, nz, x0, z0 } = this;
    if (net.edgeFlags[e]! & EDGE_TUNNEL) return;
    const [f, b] = [this.flowOf(2 * e), this.flowOf(2 * e + 1)];
    const q = f + b;
    if (q < 1) return;
    const heavy = macro.heavy ? (f * macro.heavy[2 * e]! + b * macro.heavy[2 * e + 1]!) / q / 1000 : 0.03;
    // slow streets give off more a kilometre and are a little quieter
    const kmh = net.speed[e]! * 3.6;
    const nox = q * (NOX.car * (1 - heavy) + NOX.truck * heavy);
    const pm = q * (PM.car * (1 - heavy) + PM.truck * heavy);
    const loud =
      (this.hour >= 0 ? q : this.denFlow(e)) *
      (1 - heavy + TRUCK_CARS * heavy) *
      (Math.max(20, kmh) / 50) ** 1.5;
    const [N, P, S] = this.next;
    const R = Math.ceil(REACH_M / CELL_M);
    for (let i = net.vertStart[e]!; i + 1 < net.vertStart[e + 1]!; i++) {
      const [ax, az] = [net.vx[i]!, net.vz[i]!];
      const [dx, dz] = [net.vx[i + 1]! - ax, net.vz[i + 1]! - az];
      const len = Math.hypot(dx, dz);
      const n = Math.max(1, Math.round(len / STEP_M));
      const part = len / n;
      for (let k = 0; k < n; k++) {
        const x = ax + (dx * (k + 0.5)) / n;
        const z = az + (dz * (k + 0.5)) / n;
        const ci = Math.floor((x - x0) / CELL_M);
        const cj = Math.floor((z - z0) / CELL_M);
        const i1 = Math.min(nx - 1, ci + R);
        const j1 = Math.min(nz - 1, cj + R);
        for (let j = Math.max(0, cj - R); j <= j1; j++) {
          const ez = z0 + (j + 0.5) * CELL_M - z;
          for (let c = Math.max(0, ci - R); c <= i1; c++) {
            const ex = x0 + (c + 0.5) * CELL_M - x;
            const t = (ex * ex + ez * ez) >> 4;
            if (t >= this.airK.length) continue;
            const g = j * nx + c;
            const a = this.airK[t]! * part;
            N[g]! += a * nox;
            P[g]! += a * pm;
            S[g]! += this.noiseK[t]! * part * loud;
          }
        }
      }
    }
  }

  private at(g: Float32Array, x: number, z: number): number {
    const u = Math.min(this.nx - 1.001, Math.max(0, (x - this.x0) / CELL_M - 0.5));
    const v = Math.min(this.nz - 1.001, Math.max(0, (z - this.z0) / CELL_M - 0.5));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [s, t] = [u - i, v - j];
    const k = j * this.nx + i;
    return (
      (g[k]! * (1 - s) + g[k + 1]! * s) * (1 - t) + (g[k + this.nx]! * (1 - s) + g[k + this.nx + 1]! * s) * t
    );
  }

  /** µg/m³ from what the traffic adds there. */
  static no2(traffic: number, month: number, spread: number): number {
    return spread * (BACK.no2 * (1 + SWING.no2 * winter(month)) + NO2.k * traffic ** NO2.p);
  }
  static pm(traffic: number, month: number, spread: number): number {
    return spread * (BACK.pm * (1 + SWING.pm * winter(month)) + PM10.k * traffic ** PM10.p);
  }
  static db(energy: number): number {
    return 10 * Math.log10(10 ** (QUIET_DB / 10) + energy * 10 ** (NOISE_DB / 10));
  }

  no2At(x: number, z: number, month: number, spread: number): number {
    return StreetField.no2(this.at(this.no2, x, z), month, spread);
  }
  pmAt(x: number, z: number, month: number, spread: number): number {
    return StreetField.pm(this.at(this.pm, x, z), month, spread);
  }
  dbAt(x: number, z: number): number {
    return StreetField.db(this.at(this.noise, x, z));
  }

  /** Colours of the whole grid (RGBA) by bins, blended between them; grey where it is not known yet. */
  paint(kind: 'air' | 'noise', month: number, spread: number, out: Uint8Array): void {
    const [bins, cols] = kind === 'air' ? [AIR_BINS, AIR_RGB] : [NOISE_BINS, NOISE_RGB];
    const src = kind === 'air' ? this.no2 : this.noise;
    for (let g = 0; g < src.length; g++) {
      if (this.known < Infinity) {
        const x = this.x0 + ((g % this.nx) + 0.5) * CELL_M;
        if (!this.knows(x, this.z0 + (Math.floor(g / this.nx) + 0.5) * CELL_M)) {
          out.fill(UNKNOWN, 4 * g, 4 * g + 3);
          out[4 * g + 3] = 255;
          continue;
        }
      }
      const v = kind === 'air' ? StreetField.no2(src[g]!, month, spread) : StreetField.db(src[g]!);
      let b = 0;
      while (b < bins.length && v >= bins[b]!) b++;
      // soft within a quarter of a bin of its edge
      let mix = 0;
      if (b < bins.length) {
        const w = (bins[b]! - (bins[b - 1] ?? bins[b]! - (bins[1]! - bins[0]!))) * 0.3;
        mix = Math.max(0, 1 - (bins[b]! - v) / w);
      }
      const [p, q] = [cols[b]!, cols[Math.min(b + 1, cols.length - 1)]!];
      for (let k = 0; k < 3; k++) out[4 * g + k] = p[k]! + (q[k]! - p[k]!) * mix;
      out[4 * g + 3] = 255;
    }
  }
}

/** The grey (0–255) of what is not worked out yet. */
export const UNKNOWN = 120;
/** NO₂ (µg/m³): the EU's limit for a year is 40, and 20 from 2030; noise (dB) in the steps of the noise map. */
export const AIR_BINS = [15, 20, 30, 40];
export const NOISE_BINS = [50, 55, 65, 75];
/** Blue over pale yellow to red: tells apart also without red and green, and stays clear in the shade. */
export const FIELD_COLORS = ['#3b86d1', '#8ccbe8', '#f6efb0', '#f2993a', '#c5281c'];
const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const AIR_RGB = FIELD_COLORS.map(rgb);
const NOISE_RGB = AIR_RGB;
