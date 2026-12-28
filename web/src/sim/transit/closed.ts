// Trams and buses at a closure (M6 part 2, docs/m6-plan.md). Each shape is mapped once per change of
// the closures (sim/closures.ts) to the stretch [cut0, cut1] of it that a closure of its mode (tram:
// CLOSE_TRAM; bus, trolleybus: CLOSE_BUS) covers. A trip short of it holds at its last stop before the
// stretch; after DIVERT_S there it ends with a fade, counted as replaced, and a replacement bus is asked
// for (traffic/replace.ts) from that stop to the first stop past the stretch. A trip whose timetable
// point is already past that stop while it is not drawn ends at once (it would be stuck too). A trip
// already at or past the stretch drives on, and so does one past its last stop when a street is given to a march or a
// film (it used to stop dead where it was, in the middle of a junction, and nobody got out of the closed street);
// people come when it is through (events/gatherings.ts). Timetabled vehicles cannot leave their shape, so a bus
// diverts the same way as a tram (its replacement drives round on the road network).
import { CLOSE_BUS, CLOSE_TRAM, covers, LEVEL, REASON, type Closure } from '../closures';
import { MODE, SVF_DECK, SVF_UNDER, type TransitData } from '../data/transit';
import type { SimWorld } from '../world';
import { SegmentGrid } from './segment-grid';

/** A tram or bus waits this long at its stop before the closure ends its trip (game estimate). */
export const DIVERT_S = 300;
/** The stop it holds at is at least this far short of the closed stretch (m). */
const STOP_CLEAR_M = 15;
/** Its front this far past its last stop (m): it is on its way. */
const PAST_M = 4;
/** ... and out of the closed stretch once its front is this far beyond (m): its length. */
const THROUGH_M = 45;
/** Shapes are sampled every this many metres against the closure bands. */
const SAMPLE_M = 4;

export class TransitClosed {
  private rev = 0;
  /** Per shape: CLOSE_TRAM / CLOSE_BUS for the modes that run on it (0: metro, train, ferry). */
  private readonly shapeBit: Uint8Array;
  /** Per shape: the closed stretch (Infinity / -Infinity: none). */
  private readonly cut0: Float32Array;
  private readonly cut1: Float32Array;
  /** Per shape: closed only by what waits for a tram on its way (a march, a film). */
  private readonly planned: Uint8Array;
  private readonly cutShapes: number[] = [];
  /** Per closure (id): the stretches it covers (cutBy). */
  private cuts = new Map<number, number[]>();
  private grid: SegmentGrid | null = null;
  /** Per trip key: seconds waited at the stop before a closure; 1 while capped. */
  private readonly waitS: Float32Array;
  readonly capped: Uint8Array;
  /** Per trip key: 1 once its trip ended at a closure (no vehicle until it leaves the timetable). */
  readonly ended: Uint8Array;
  /** Shapes cut now, trips ended at a closure, replacement buses asked for. */
  cutN = 0;
  replaced = 0;
  busesAsked = 0;
  /** Set by limit(): the trip's stop before the stretch, and the first stop past it (pattern stop indices, -1 none). */
  stopA = -1;
  stopB = -1;

  constructor(private readonly d: TransitData) {
    const S = d.shapeStart.length - 1;
    this.shapeBit = new Uint8Array(S);
    for (let t = 0; t < d.tripRoute.length; t++) {
      const m = d.routeMode[d.tripRoute[t]!]!;
      const bit = m === MODE.tram ? CLOSE_TRAM : m === MODE.bus || m === MODE.trolleybus ? CLOSE_BUS : 0;
      this.shapeBit[d.patShape[d.profPattern[d.tripProfile[t]!]!]!]! |= bit;
    }
    this.cut0 = new Float32Array(S).fill(Infinity);
    this.cut1 = new Float32Array(S).fill(-Infinity);
    this.planned = new Uint8Array(S);
    const keys = d.tripStart.length * 2;
    this.waitS = new Float32Array(keys);
    this.capped = new Uint8Array(keys);
    this.ended = new Uint8Array(keys);
  }

  /** Distance along shape s from which nothing runs because of a closure (Infinity: none; sim/mood/). */
  cutFrom(s: number): number {
    return this.cut0[s]!;
  }

  /** Remaps the shapes on a change of the closures; only closures not seen before are compared with them. */
  sync(w: SimWorld): void {
    this.C = w.closures;
    this.now = w.calls.now;
    if (w.closures.rev === this.rev) return;
    this.rev = w.closures.rev;
    for (const s of this.cutShapes) {
      this.cut0[s] = Infinity;
      this.cut1[s] = -Infinity;
    }
    this.cutShapes.length = 0;
    const old = this.cuts;
    this.cuts = new Map();
    for (const c of w.closures.list) {
      if (!(c.modes & (CLOSE_TRAM | CLOSE_BUS)) || !c.line.length) continue;
      const cut = old.get(c.id) ?? this.cutBy(c);
      this.cuts.set(c.id, cut);
      for (let k = 0; k < cut.length; k += 3) {
        const s = cut[k]!;
        if (this.cut0[s] === Infinity) {
          this.cutShapes.push(s);
          this.planned[s] = 1;
        }
        if (c.reason !== REASON.demonstration) this.planned[s] = 0;
        this.cut0[s] = Math.min(this.cut0[s]!, cut[k + 1]!);
        this.cut1[s] = Math.max(this.cut1[s]!, cut[k + 2]!);
      }
    }
    this.cutN = this.cutShapes.length;
  }

  private C: SimWorld['closures'] | null = null;
  private now = 0;

  /** Tells the closures on shape s that something still comes through. */
  private comes(s: number): void {
    for (const [id, cut] of this.cuts)
      for (let k = 0; k < cut.length; k += 3) if (cut[k] === s) this.C?.coming.set(id, this.now);
  }

  /** The stretches closure c covers: shape, from, to (m along it) each. */
  private cutBy(c: Closure): number[] {
    const d = this.d;
    this.grid ??= new SegmentGrid(d, (s) => this.shapeBit[s] !== 0);
    const grid = this.grid;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let k = 0; k < c.line.length; k += 2) {
      x0 = Math.min(x0, c.line[k]! - c.hw);
      x1 = Math.max(x1, c.line[k]! + c.hw);
      z0 = Math.min(z0, c.line[k + 1]! - c.hw);
      z1 = Math.max(z1, c.line[k + 1]! + c.hw);
    }
    const from = new Map<number, number>();
    const to = new Map<number, number>();
    grid.near(x0, z0, x1, z1, (v) => {
      const s = grid.shapeOf[v]!;
      if (!(this.shapeBit[s]! & c.modes)) return;
      const f0 = d.svf[v]! & d.svf[v + 1]!;
      const lev = f0 & SVF_UNDER ? LEVEL.tunnel : f0 & SVF_DECK ? LEVEL.bridge : LEVEL.ground;
      if (c.level !== LEVEL.any && lev !== c.level) return;
      const ax = d.sx[v]!;
      const az = d.sz[v]!;
      const ex = d.sx[v + 1]! - ax;
      const ez = d.sz[v + 1]! - az;
      const da = d.sd[v]!;
      const len = d.sd[v + 1]! - da;
      for (let u = 0; u <= len; u += SAMPLE_M) {
        const f = len > 0 ? u / len : 0;
        if (!covers(c, ax + ex * f, az + ez * f)) continue;
        from.set(s, Math.min(from.get(s) ?? Infinity, da + u));
        to.set(s, Math.max(to.get(s) ?? -Infinity, da + u));
      }
    });
    const out: number[] = [];
    for (const [s, a] of from) out.push(s, a, to.get(s)!);
    return out;
  }

  /**
   * How far trip key (trip t) may go this tick with the timetable at `dist`: `dist`, or its stop before
   * a closed stretch; -1 when the trip ends here (waited DIVERT_S, or it is out of sight past that
   * stop). `front` is its drawn front (NaN when not drawn); `step` game seconds this tick.
   */
  limit(key: number, t: number, dist: number, front: number, step: number): number {
    const d = this.d;
    const p = d.profPattern[d.tripProfile[t]!]!;
    const shape = d.patShape[p]!;
    const c0 = this.cut0[shape]!;
    this.stopA = -1;
    this.stopB = -1;
    if (c0 === Infinity) return this.release(key, dist);
    const first = d.patStart[p]!;
    const end = d.patStart[p + 1]!;
    // the closure lies before its first stop, or the trip is at or past it already: it drives on
    if (c0 <= d.patDist[first]! || front >= c0 - 1) {
      if (front < this.cut1[shape]! + THROUGH_M) this.comes(shape);
      return this.release(key, dist);
    }
    let a = -1;
    for (let k = first; k < end && d.patDist[k]! <= c0 - STOP_CLEAR_M; k++) a = k;
    const stop = a >= 0 ? d.patDist[a]! : c0 - STOP_CLEAR_M;
    if (Number.isNaN(front) && dist > stop + 1) return -1; // not drawn and already past it: stuck too
    if (this.planned[shape] && front > stop + PAST_M) {
      this.comes(shape);
      return this.release(key, dist);
    }
    this.capped[key] = 1;
    this.stopA = a;
    for (let k = first; k < end; k++) {
      if (d.patDist[k]! > this.cut1[shape]! + STOP_CLEAR_M) {
        this.stopB = k;
        break;
      }
    }
    if (dist >= stop && (Number.isNaN(front) || front >= stop - 2)) {
      this.waitS[key] = this.waitS[key]! + step;
      if (this.waitS[key]! >= DIVERT_S) return -1;
    }
    return Math.min(dist, stop);
  }

  private release(key: number, dist: number): number {
    this.capped[key] = 0;
    this.waitS[key] = 0;
    return dist;
  }

  /** The trip key's state is reset (the trip left the timetable). */
  forget(key: number): void {
    this.ended[key] = 0;
    this.capped[key] = 0;
    this.waitS[key] = 0;
  }
}
