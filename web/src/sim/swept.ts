// Where vehicle bodies pass at signalled junctions (M6b, signal poles): the carriageway test
// (traffic/carriageway.ts) knows the lanes, but a tram's body on its own track, a bus following its
// shape round a corner and a lorry's tail in a turn leave them, and drove through the poles there
// (Karlovo náměstí, Náměstí Republiky). Bodies are laid along every surface transit shape and every
// turn near a controller, once, as oriented rectangles in a grid; a pole asks whether it stands in one.
import { MODE, VF_UNDERGROUND, type TransitData } from './data/transit';
import type { Signals } from './traffic/signals';
import type { TurnPath } from './traffic/path';
import type { Links } from './traffic/links';
import { ShapeCursor } from './transit/timetable';

/** Grid cell of the bodies (m): over half the longest body's diagonal. */
const CELL = 8;
/** Poles stand this near a controller's centre (m): bodies farther away are not laid. */
const NEAR_M = 40;
const MASK_CELL = 16;
/** Step between two bodies along a path (m). */
const STEP_M = 3;
/** Shapes looked at per build() call at most (links: 100 times as many). */
const SCAN = 400;
/** Half lengths and widths (m): the longest rigid bodies (a T3 car, a bus, a lorry, a car; sim/kinds.ts). */
const TRAM = [7, 1.25] as const;
const BUS = [6, 1.28] as const;
const LORRY = [4.25, 1.25] as const;
const CAR = [2.25, 0.9] as const;

export const SWEPT_TRANSIT = 1;
export const SWEPT_LORRY = 2;
export const SWEPT_CAR = 4;
export const SWEPT_ALL = 7;

const key = (c: number, r: number): number => (c + 32768) * 65536 + (r + 32768);

/** One integer for a point in steps of 1/`f` m (within ±26 km at f = 10: 2^38). */
const pack = (x: number, z: number, f: number): number =>
  (Math.round(x * f) + 262144) * 524288 + (Math.round(z * f) + 262144);

export class SweptPaths {
  /** Bodies: x, z, cos, sin, half length, half width, kind bit. */
  private readonly body: number[] = [];
  private readonly cells = new Map<number, number[]>();
  private readonly mask = new Set<number>();
  private readonly seen = new Set<number>();

  private readonly p0 = new Float64Array(5);
  private readonly p1 = new Float64Array(5);
  private readonly cur = new ShapeCursor();
  private readonly segs = new Set<number>();
  private mode: Int16Array | null = null;
  private nextShape = 0;
  private nextLink = 0;

  constructor(sig: Signals) {
    const R = Math.ceil(NEAR_M / MASK_CELL);
    for (let k = 0; k < sig.ctrlList.length; k++) {
      const c = Math.floor(sig.ctrlX[k]! / MASK_CELL);
      const r = Math.floor(sig.ctrlZ[k]! / MASK_CELL);
      for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) this.mask.add(key(c + i, r + j));
    }
  }

  get size(): number {
    return this.body.length / 7;
  }

  private near(x: number, z: number): boolean {
    return this.mask.has(key(Math.floor(x / MASK_CELL), Math.floor(z / MASK_CELL)));
  }

  private add(x: number, z: number, h: number, half: readonly [number, number], bit: number): void {
    // (many shapes share a street: one body per half metre and few degrees)
    const turn = Math.round(((h + 2 * Math.PI) % Math.PI) * 20); // 0–63: a body is symmetric
    const id = ((pack(x, z, 2) * 64 + turn) * 8 + bit) * 2 + (half === TRAM ? 1 : 0);
    if (this.seen.has(id)) return;
    this.seen.add(id);
    const i = this.body.length;
    this.body.push(x, z, Math.cos(h), Math.sin(h), half[0], half[1], bit);
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    const list = this.cells.get(k);
    if (list) list.push(i);
    else this.cells.set(k, [i]);
  }

  /**
   * Lays about `budget` bodies more (a count, not a clock, so the sim stays deterministic: all at once
   * took 0.4 s); true once everything is laid.
   */
  build(
    budget: number,
    d: TransitData | null,
    L: Links,
    path: TurnPath,
    nodeX: ArrayLike<number>,
    nodeZ: ArrayLike<number>,
  ): boolean {
    const until = this.size + budget;
    // (shapes and links without a body near a junction cost a little too: at most SCAN of them a call)
    let scan = SCAN;
    const S = d ? d.shapeStart.length - 1 : 0;
    while (d && this.nextShape < S && this.size < until && scan-- > 0) this.addShape(d, this.nextShape++);
    if (this.nextShape < S) return false;
    scan *= 100;
    while (this.nextLink < L.n && this.size < until && scan-- > 0)
      this.addTurn(L, path, this.nextLink++, nodeX, nodeZ);
    return this.nextLink >= L.n;
  }

  /** A tram, bus or trolleybus along shape sh, each body a chord of the curve (placing.ts). */
  private addShape(d: TransitData, sh: number): void {
    if (!this.mode) {
      this.mode = new Int16Array(d.shapeStart.length - 1).fill(-1);
      for (let t = 0; t < d.tripRoute.length; t++)
        this.mode[d.patShape[d.profPattern[d.tripProfile[t]!]!]!] = d.routeMode[d.tripRoute[t]!]!;
    }
    const m = this.mode[sh]!;
    const half = m === MODE.tram ? TRAM : m === MODE.bus || m === MODE.trolleybus ? BUS : null;
    if (!half) return;
    const a = this.p0;
    const b = this.p1;
    for (let v = d.shapeStart[sh]!; v < d.shapeStart[sh + 1]! - 1; v++) {
      if (d.svf[v]! & VF_UNDERGROUND) continue;
      const x = d.sx[v]!;
      const z = d.sz[v]!;
      const x1 = d.sx[v + 1]!;
      const z1 = d.sz[v + 1]!;
      const len = d.sd[v + 1]! - d.sd[v]!;
      if (len < 60 && !this.near(x, z) && !this.near(x1, z1)) continue;
      // a segment another shape of the same kind already ran along
      const id = pack((x + x1) / 2, (z + z1) / 2, 10) * 2 + (half === TRAM ? 1 : 0);
      if (this.segs.has(id)) continue;
      this.segs.add(id);
      for (let s = d.sd[v]!; s < d.sd[v + 1]!; s += STEP_M) {
        const f = (s - d.sd[v]!) / len;
        if (!this.near(x + (x1 - x) * f, z + (z1 - z) * f)) continue;
        this.cur.at(d, sh, s - half[0], a);
        this.cur.at(d, sh, s + half[0], b);
        const h = Math.atan2(b[2]! - a[2]!, b[0]! - a[0]!);
        this.add((a[0]! + b[0]!) / 2, (a[2]! + b[2]!) / 2, h, half, SWEPT_TRANSIT);
      }
    }
  }

  /** A lorry and a car through every turn at the end of link l, from every lane. */
  private addTurn(
    L: Links,
    path: TurnPath,
    l: number,
    nodeX: ArrayLike<number>,
    nodeZ: ArrayLike<number>,
  ): void {
    const node = L.to[l]!;
    if (!L.valid[l] || !this.near(nodeX[node]!, nodeZ[node]!)) return;
    const pt = this.p0;
    const len = L.length[l]!;
    for (let k = L.outStart[node]!; k < L.outStart[node + 1]!; k++) {
      const m = L.outList[k]!;
      if (m === (l ^ 1) || !L.valid[m]) continue;
      const end = Math.min(path.turnOut(m) + LORRY[0], L.length[m]!);
      for (let lane = 0; lane < L.lanes[l]!; lane++) {
        const lat = path.laneLat(l, lane, len);
        for (let s = Math.max(0, len - path.turnIn(l) - LORRY[0]); s < len; s += STEP_M) {
          path.point(l, s, path.laneLat(l, lane, s), lane, lat, 0, -1, m, pt);
          this.lay(pt);
        }
        const into = path.laneInto(l, m, lane);
        for (let s = 0; s < end; s += STEP_M) {
          path.point(m, s, path.laneLat(m, into, s), into, lat, 0, l, -1, pt);
          this.lay(pt);
        }
      }
    }
  }

  private lay(pt: Float64Array): void {
    this.add(pt[0]!, pt[2]!, pt[3]!, LORRY, SWEPT_LORRY);
    this.add(pt[0]!, pt[2]!, pt[3]!, CAR, SWEPT_CAR);
  }

  /** Does a body of the kinds in `bits` pass within `margin` m of (x, z)? */
  hit(x: number, z: number, margin: number, bits = SWEPT_ALL): boolean {
    const c = Math.floor(x / CELL);
    const r = Math.floor(z / CELL);
    const B = this.body;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const o of this.cells.get(key(c + i, r + j)) ?? []) {
          if (!(B[o + 6]! & bits)) continue;
          const dx = x - B[o]!;
          const dz = z - B[o + 1]!;
          if (Math.abs(dx * B[o + 2]! + dz * B[o + 3]!) > B[o + 4]! + margin) continue;
          if (Math.abs(-dx * B[o + 3]! + dz * B[o + 2]!) <= B[o + 5]! + margin) return true;
        }
    return false;
  }
}
