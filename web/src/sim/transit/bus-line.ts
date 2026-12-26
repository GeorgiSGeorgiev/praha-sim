// Bus lines keep clear of the trams that come towards them (M9 round 1, traffic step 2). The shapes put a bus in the
// middle of its lane as counted from the road's middle line, but tracks often lie off that line: on 60 stretches
// the bus drove 1 m too near the oncoming track, and every tram went through its side. A bus shape is moved to the
// right there, as far as it takes, before anything moves. Likewise beside car lanes that run against it: on
// 7 % of their way buses drove down those, through every car in them, with their own lane free beside them.
import type { TransitData } from '../data/transit';
import { MODE } from '../data/transit';
import { shapeModes } from './smooth';
import { ShapeCursor } from './timetable';

/** From the middle of the track to the middle of the bus (m): half of both and a hand's breadth, and how far it may go. */
const APART_M = 2.8;
const MOST_M = 3;
/** The same to the middle of a car lane that runs against it (m). */
const CARS_M = 2.3;
/** It moves over within this distance (m), and the shape is looked at every LOOK_M (the tracks laid every STEP_M). */
const EASE_M = 24;
const STEP_M = 2;
const LOOK_M = 4;
const CELL_M = 4;
/** Opposite ways: headings differ by more than about 155° (cos). */
const ONCOMING_COS = -0.9;

const cell = (x: number, z: number): number =>
  (Math.floor(x / CELL_M) + 8192) * 16384 + Math.floor(z / CELL_M) + 8192;

export interface Area {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export class BusLines {
  private tracks: Map<number, number[]> | null = null;
  private readonly cur = new ShapeCursor();
  private readonly pt = new Float64Array(5);
  /** Metres of bus line moved (stats). */
  moved = 0;

  constructor(
    private readonly d: TransitData,
    /** How far right the nearest car lane against a vehicle lies (world.laneAgainst). */
    private cars: ((x: number, z: number, h: number) => number) | null = null,
    /** The built area: nothing is ever drawn outside it, and most of the lines lie there. */
    private readonly area: Area | null = null,
  ) {}

  /** How far outside the area a point lies at least (m), 0 in it. */
  private outside(x: number, z: number): number {
    const a = this.area;
    if (!a) return 0;
    return Math.max(0, a.minX - x, x - a.maxX, a.minZ - z, z - a.maxZ);
  }

  /** The points of every tram track, once: x, z, heading. */
  private lay(): Map<number, number[]> {
    const { d, pt } = this;
    const mode = shapeModes(d);
    const out = new Map<number, number[]>();
    const seen = new Set<number>();
    for (let s = 0; s < mode.length; s++) {
      if (mode[s] !== MODE.tram) continue;
      const end = d.sd[d.shapeStart[s + 1]! - 1]!;
      for (let at = 0; at < end; at += STEP_M) {
        this.cur.at(d, s, at, pt);
        const far = this.outside(pt[0]!, pt[2]!);
        if (far > 0) {
          at += Math.floor(far / STEP_M) * STEP_M;
          continue;
        }
        // (many lines share a track: once is enough)
        const turn = Math.round((pt[3]! + 7) * 3) & 31;
        const one = ((Math.round(pt[0]!) + 32768) * 65536 + Math.round(pt[2]!) + 32768) * 32 + turn;
        if (seen.has(one)) continue;
        seen.add(one);
        const c = cell(pt[0]!, pt[2]!);
        const list = out.get(c);
        if (list) list.push(pt[0]!, pt[2]!, pt[3]!);
        else out.set(c, [pt[0]!, pt[2]!, pt[3]!]);
      }
    }
    return out;
  }

  /** How far right a bus at (x, z) heading h must move to clear the oncoming track beside it (m). */
  private need(x: number, z: number, h: number): number {
    const [c, s] = [Math.cos(h), Math.sin(h)];
    let most = 0;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const list = this.tracks!.get(cell(x + i * CELL_M, z + j * CELL_M));
        if (!list) continue;
        for (let k = 0; k < list.length; k += 3) {
          if (c * Math.cos(list[k + 2]!) + s * Math.sin(list[k + 2]!) > ONCOMING_COS) continue;
          const [dx, dz] = [list[k]! - x, list[k + 1]! - z];
          if (Math.abs(c * dx + s * dz) > STEP_M) continue;
          const right = c * dz - s * dx; // of the bus: an oncoming track belongs on its left
          if (right < 0.8 && right > -APART_M) most = Math.max(most, right + APART_M);
        }
      }
    const cars = this.cars ? this.cars(x, z, h) : NaN;
    if (cars < 1.2 && cars > -CARS_M) most = Math.max(most, cars + CARS_M);
    return Math.min(most, MOST_M);
  }

  /** All bus lines, once. */
  settle(cars: ((x: number, z: number, h: number) => number) | null): void {
    this.cars = cars;
    const mode = shapeModes(this.d);
    for (let s = 0; s < mode.length; s++)
      if (mode[s] === MODE.bus || mode[s] === MODE.trolleybus) this.fix(s);
  }

  /** Moves bus shape `s` clear of what comes against it along its way. */
  private fix(s: number): void {
    const { d, pt } = this;
    this.tracks ??= this.lay();
    const [a, b] = [d.shapeStart[s]!, d.shapeStart[s + 1]!];
    const end = d.sd[b - 1]!;
    const n = Math.ceil(end / LOOK_M) + 1;
    const want = new Float32Array(n);
    let any = false;
    for (let k = 0; k < n; k++) {
      this.cur.at(d, s, Math.min(end, k * LOOK_M), pt);
      const far = this.outside(pt[0]!, pt[2]!);
      if (far > 0) {
        k += Math.floor(far / LOOK_M); // (no nearer than that before then)
        continue;
      }
      want[k] = this.need(pt[0]!, pt[2]!, pt[3]!);
      if (want[k]) any = true;
    }
    if (!any) return;
    // the most asked for within EASE_M, faded over that distance: it moves over before it has to
    const ease = Math.round(EASE_M / LOOK_M);
    const shift = (at: number): number => {
      const m = Math.round(at / LOOK_M);
      let v = 0;
      for (let k = Math.max(0, m - ease); k <= Math.min(n - 1, m + ease); k++) {
        const u = Math.max(0, (Math.abs(k - m) - 1) / (ease - 1));
        v = Math.max(v, want[k]! * (1 - u * u * (3 - 2 * u)));
      }
      return v;
    };
    const old = new Float64Array(3 * (b - a));
    for (let v = a; v < b; v++) {
      this.cur.at(d, s, d.sd[v]!, pt);
      old.set([d.sx[v]!, d.sz[v]!, pt[3]!], 3 * (v - a));
    }
    for (let v = a; v < b; v++) {
      const by = shift(d.sd[v]!);
      if (by <= 0) continue;
      this.moved += v > a ? d.sd[v]! - d.sd[v - 1]! : 0;
      const o = 3 * (v - a);
      // across the mean of the segments before and after
      const h0 = v > a ? Math.atan2(old[o + 1]! - old[o - 2]!, old[o]! - old[o - 3]!) : old[o + 2]!;
      const h1 = v + 1 < b ? Math.atan2(old[o + 4]! - old[o + 1]!, old[o + 3]! - old[o]!) : h0;
      const h = Math.atan2(Math.sin(h0) + Math.sin(h1), Math.cos(h0) + Math.cos(h1));
      d.sx[v] = old[o]! - Math.sin(h) * by;
      d.sz[v] = old[o + 1]! + Math.cos(h) * by;
    }
    if (d.sh)
      for (let v = a; v + 1 < b; v++) d.sh[v] = Math.atan2(d.sz[v + 1]! - d.sz[v]!, d.sx[v + 1]! - d.sx[v]!);
  }
}
