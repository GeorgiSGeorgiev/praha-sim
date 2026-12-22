// Metro stations in the flood (M6 Part 5; flood_protection.yaml): the stations on the closing plan
// shut before the water comes, once the discharge reaches METRO_CLOSE_Q; the others when the flood
// model wets the ground at the station. Replacement buses run on the streets between the closed
// stations of a line, as in June 2013 (Closures.askBus; traffic/replace.ts drives them), one each way
// per pair every BUS_EVERY_S.
import { wseAt, NEVER_Q, type FloodData } from '../data/flood';
import type { MetroGate } from '../data/logistics';
import type { SimWorld } from '../world';

/**
 * Discharge (m³/s at Chuchle) at which the stations on the closing plan shut. Estimate: the eight
 * stations were closed on 2 June 2013 ahead of a 3210 m³/s peak; the plan's trigger is not published.
 */
export const METRO_CLOSE_Q = 2000;
/**
 * Above this the whole network closes, as in August 2002 (5160 m³/s, when the metro flooded): also when
 * the water gets past a barrier section that was not up in time and reaches a station (estimate).
 */
export const METRO_ALL_Q = 5160;
/** A replacement bus each way between two closed stations of a line this often (agent s; estimate). */
const BUS_EVERY_S = 300;
/** A station floods when the model's water is this near it (m). */
const NEAR_M = 60;

/** Line letters of a station from its Czech name: "Metro Florenc (trasy B, C)" → ['B', 'C']. */
export function metroLines(name: string): string[] {
  const m = /\(tras[ay] ([^)]*)\)/.exec(name);
  return m ? m[1]!.split(/[,\s]+/).filter((s) => /^[ABC]$/.test(s)) : [];
}

export class FloodMetro {
  private rev = -1;
  /** Closed stations now (index into w.flood.metro). */
  readonly closed: number[] = [];
  /** Pairs of closed stations next to each other on a line (a, b indices), and the time of the last bus. */
  private readonly pairs: number[] = [];
  private t = 0;
  private lastBus = -Infinity;
  /** Bus rides still to ask for (the queue takes a few a tick): ax, az, bx, bz each. */
  private readonly asks: number[] = [];
  buses = 0;

  tick(w: SimWorld, d: FloodData | null): void {
    const f = w.flood;
    this.t += w.dt;
    if (f.rev !== this.rev) {
      this.rev = f.rev;
      this.closed.length = 0;
      this.pairs.length = 0;
      if (f.q > 0) {
        for (let i = 0; i < f.metro.length; i++) {
          const s = f.metro[i]!;
          if ((s.closes && f.q >= METRO_CLOSE_Q) || (d && wetNear(d, s, w))) this.closed.push(i);
        }
        this.pair(f.metro);
      }
      // the whole network: buses along every line, station by station
      const off =
        f.q >= METRO_ALL_Q ||
        (!!d && !!f.sections && this.closed.some((i) => !!lateWater(d, f.metro[i]!, w)));
      f.metroOff = off;
      f.metroShut = this.closed.flatMap((i) => [f.metro[i]!.x, f.metro[i]!.z]);
      f.metroRev++;
    }
    if ((this.pairs.length || f.metroOff) && this.t - this.lastBus >= BUS_EVERY_S) {
      this.lastBus = this.t;
      if (f.metroOff) {
        this.asks.length = 0;
        for (const l of f.metroLines)
          for (let k = 0; k + 3 < l.length; k += 2)
            this.asks.push(
              ...[l[k]!, l[k + 1]!, l[k + 2]!, l[k + 3]!],
              ...[l[k + 2]!, l[k + 3]!, l[k]!, l[k + 1]!],
            );
      } else {
        const M = f.metro;
        for (let k = 0; k < this.pairs.length; k += 2) {
          const a = M[this.pairs[k]!]!;
          const b = M[this.pairs[k + 1]!]!;
          this.asks.push(a.x, a.z, b.x, b.z, b.x, b.z, a.x, a.z);
        }
      }
    }
    const A = this.asks;
    while (A.length && w.closures.askBus(A[0]!, A[1]!, A[2]!, A[3]!)) {
      A.splice(0, 4);
      this.buses++;
    }
  }

  /** Chains the closed stations of each line by nearest neighbour (the curated list has no order). */
  private pair(M: MetroGate[]): void {
    for (const line of ['A', 'B', 'C']) {
      const on = this.closed.filter((i) => metroLines(M[i]!.name).includes(line));
      if (on.length < 2) continue;
      // start at the station farthest from the others' centre, then walk to the nearest unvisited
      let cx = 0;
      let cz = 0;
      for (const i of on) {
        cx += M[i]!.x / on.length;
        cz += M[i]!.z / on.length;
      }
      let cur = on.reduce((a, b) => (dist2(M[a]!, cx, cz) >= dist2(M[b]!, cx, cz) ? a : b));
      const left = on.filter((i) => i !== cur);
      while (left.length) {
        let best = 0;
        for (let k = 1; k < left.length; k++)
          if (dist2(M[left[k]!]!, M[cur]!.x, M[cur]!.z) < dist2(M[left[best]!]!, M[cur]!.x, M[cur]!.z))
            best = k;
        const next = left.splice(best, 1)[0]!;
        this.pairs.push(cur, next);
        cur = next;
      }
    }
  }

  /** Names of the closed stations (the event panel). */
  names(w: SimWorld): string[] {
    return this.closed.map((i) => w.flood.metro[i]!.name);
  }
}

function dist2(s: MetroGate, x: number, z: number): number {
  return (s.x - x) ** 2 + (s.z - z) ** 2;
}

/** Water at the station that its barrier section would have kept out (it was not up in time). */
function lateWater(d: FloodData, s: MetroGate, w: SimWorld): boolean {
  return s.closes && wetNear(d, s, w, true);
}

/**
 * Whether the model has water within NEAR_M of the station now; `late`: only where a barrier section
 * would have kept it dry.
 */
function wetNear(d: FloodData, s: MetroGate, w: SimWorld, late = false): boolean {
  const { q, up, barriers, sections } = w.flood;
  const r = Math.ceil(NEAR_M / d.cell);
  const ix0 = Math.floor((s.x - d.x0) / d.cell);
  const iz0 = Math.floor((s.z - d.z0) / d.cell);
  for (let iz = iz0 - r; iz <= iz0 + r; iz++) {
    if (iz < 0 || iz >= d.nz) continue;
    // cells are sorted by index: binary search the row's first cell
    const lo = iz * d.nx + Math.max(0, ix0 - r);
    const hi = iz * d.nx + Math.min(d.nx - 1, ix0 + r);
    let a = 0;
    let b = d.index.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (d.index[m]! < lo) a = m + 1;
      else b = m;
    }
    for (let k = a; k < d.index.length && d.index[k]! <= hi; k++) {
      const sec = sections ? sections.ofCell[k]! : -1;
      const kept = sec >= 0 ? (up & (1 << sec)) !== 0 : barriers;
      const wq = kept ? d.wetQBar[k]! : d.wetQ[k]!;
      if (late && (d.wetQBar[k]! <= q || kept)) continue;
      if (wq !== NEVER_Q && wq <= q && wseAt(d, d.chain[k]!, q) - d.ground[k]! > 0.05) return true;
    }
  }
  return false;
}
