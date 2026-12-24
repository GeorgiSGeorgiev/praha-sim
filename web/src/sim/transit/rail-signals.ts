// Tram stop lines at signalled junctions, laid along each tram shape once (user 2026-12-10: "check
// that trams also have traffic lights wherever needed"). Before, a tram looked for a controller centre
// within 10 m of the straight line ahead of its front: a tram curving into a junction, or crossing a
// wide one off its centre, or running on its own reservation beside it, saw no light. Now a shape that
// passes through a controller's area (its signal nodes' radius + PASS_M) gets a stop line where it
// enters that area, with the phase group of its own direction there; the lights system draws a tram
// head at each one. Prague's tram signals run with the parallel road phase (a simplification of their
// own priority phases).
import { AMBER, GREEN, type Signals } from '../traffic/signals';
import { LEFT0 } from '../traffic/signal-stages';
import type { TransitData } from '../data/transit';
import { MODE, VF_UNDERGROUND } from '../data/transit';
import { shapePoint } from './timetable';

/** A shape passing this far outside a controller's radius still crosses its junction (m). */
const PASS_M = 4;
/** Stop lines lie at least this far before the closest point to the centre (m). */
const STOP_BACK_M = 9;
/** Sampling step along a shape (m). */
const STEP_M = 4;
/** signals.nearby looks this far (m); controllers' zones reach at most 30 + PASS_M. */
const NEAR_M = 60;
const ZONE_MAX_M = 30 + 4;
/** At amber a tram closer than this to its stop line goes on (m). */
const AMBER_GO_M = 12;
/** Sine of the turn from which a tram turns left (45°). */
const LEFT_SIN = 0.7;
/**
 * A tram stops this far short of its line (m), and one this little past it still waits for it: it used
 * to stop on the line itself, and a rounding error later it was past it and drove on at red.
 */
const SHORT_M = 0.6;
const PAST_M = 0.6;
const COLS = 8;

export class RailSignals {
  /** Per shape: its stop lines (CSR into the arrays below), sorted by distance along it. */
  start: Int32Array;
  s = new Float32Array(0);
  /** Controller node and phase group of each stop line. */
  ctrl = new Int32Array(0);
  grp = new Uint8Array(0);
  /** Where each stop line lies and the direction of travel there (for the heads). */
  x = new Float32Array(0);
  z = new Float32Array(0);
  dx = new Float32Array(0);
  dz = new Float32Array(0);
  /** Height of the track there on a deck (m), NaN where it lies on the ground. */
  y = new Float32Array(0);
  /** True once every shape is laid (until then no shape has stop lines: redAhead sees none). */
  ready = false;

  private readonly tram: Uint8Array;
  private readonly out: number[] = []; // COLS numbers per stop line: s, ctrl, grp, x, z, dx, dz, y
  private readonly pt = new Float64Array(5);
  private readonly q = new Float64Array(5);
  private readonly near: number[] = [];
  /** Per controller (as sig.ctrlList): closest distance and where along the shape, while active. */
  private readonly bestD: Float64Array;
  private readonly bestS: Float64Array;
  private readonly active: number[] = [];
  private next = 0;
  private readonly built: Int32Array;

  /**
   * Laying every tram shape (≈3300 km of them, 234k samples) took 100–500 ms in one tick: build()
   * lays them a sample budget at a time (a count, not a clock, so the sim stays deterministic).
   */
  constructor(
    private readonly d: TransitData,
    readonly sig: Signals,
  ) {
    const S = d.shapeStart.length - 1;
    this.tram = new Uint8Array(S);
    for (let t = 0; t < d.tripRoute.length; t++)
      if (d.routeMode[d.tripRoute[t]!] === MODE.tram)
        this.tram[d.patShape[d.profPattern[d.tripProfile[t]!]!]!] = 1;
    this.start = new Int32Array(S + 1);
    this.built = new Int32Array(S + 1);
    const C = sig.ctrlList.length;
    this.bestD = new Float64Array(C).fill(Infinity);
    this.bestS = new Float64Array(C);
  }

  /** Lays shapes until about `budget` samples are taken; true once all are laid. */
  build(budget: number): boolean {
    if (this.ready) return true;
    const S = this.start.length - 1;
    let used = 0;
    while (this.next < S && used < budget) used += this.layShape(this.next++);
    if (this.next < S) return false;
    const out = this.out;
    this.start.set(this.built.subarray(0, S));
    this.start[S] = out.length / COLS;
    const n = out.length / COLS;
    const col = (j: number): number[] => Array.from({ length: n }, (_, i) => out[COLS * i + j]!);
    this.s = Float32Array.from(col(0));
    this.ctrl = Int32Array.from(col(1));
    this.grp = Uint8Array.from(col(2));
    this.x = Float32Array.from(col(3));
    this.z = Float32Array.from(col(4));
    this.dx = Float32Array.from(col(5));
    this.dz = Float32Array.from(col(6));
    this.y = Float32Array.from(col(7));
    out.length = 0;
    this.ready = true;
    return true;
  }

  /** Lays the stop lines of shape sh; returns the samples taken. */
  private layShape(sh: number): number {
    const d = this.d;
    const sig = this.sig;
    const out = this.out;
    const { pt, q, near, bestD, bestS, active } = this;
    let samples = 1;
    this.built[sh] = out.length / COLS;
    if (!this.tram[sh]) return samples;
    const a0 = d.shapeStart[sh]!;
    const b0 = d.shapeStart[sh + 1]! - 1;
    if (b0 <= a0) return samples;
    const len = d.sd[b0]!;
    const emit = (k: number): void => {
      const r = sig.ctrlR[k]! + PASS_M;
      const dmin = bestD[k]!;
      const sMin = bestS[k]!;
      bestD[k] = Infinity;
      if (dmin > r) return;
      const back = Math.max(STOP_BACK_M, Math.sqrt(Math.max(0, r * r - dmin * dmin)));
      const s = Math.max(0, sMin - back);
      shapePoint(d, sh, s, pt);
      shapePoint(d, sh, Math.min(len, s + 2), q);
      const ux = q[0]! - pt[0]!;
      const uz = q[2]! - pt[2]!;
      const ul = Math.hypot(ux, uz) || 1;
      // the light of the approach it comes in by (one turning in the junction had that of the half-way
      // direction, by chance either road's); turning left it goes with that axis' left arrow, if any
      const id = sig.ctrlList[k]!;
      const g = sig.axisGroup(id, ux / ul, uz / ul);
      const out1 = Math.min(len, sMin + (sMin - s));
      shapePoint(d, sh, Math.max(0, out1 - 2), pt);
      shapePoint(d, sh, out1, q);
      const vx = q[0]! - pt[0]!;
      const vz = q[2]! - pt[2]!;
      const vl = Math.hypot(vx, vz) || 1;
      const left = (ux * vz - uz * vx) / (ul * vl) < -LEFT_SIN && sig.stages.hasLeft(id, g);
      const code = left ? LEFT0 + g : g;
      shapePoint(d, sh, s, pt);
      out.push(s, id, code, pt[0]!, pt[2]!, ux / ul, uz / ul, pt[1]!);
    };
    // samples every STEP_M along the shape, walking its segments (no search per sample)
    let seg = a0;
    let step = STEP_M;
    for (let s = 0; s <= len; s += step) {
      samples++;
      if (step !== STEP_M) step = STEP_M;
      while (seg < b0 - 1 && d.sd[seg + 1]! < s) seg++;
      if (d.svf[seg]! & VF_UNDERGROUND) continue; // tram tunnels have no road lights
      const sl = d.sd[seg + 1]! - d.sd[seg]!;
      const f = sl > 0 ? (s - d.sd[seg]!) / sl : 0;
      const x = d.sx[seg]! + (d.sx[seg + 1]! - d.sx[seg]!) * f;
      const z = d.sz[seg]! + (d.sz[seg + 1]! - d.sz[seg]!) * f;
      near.length = 0;
      sig.nearby(x, z, near);
      // only samples inside a controller's zone count (a closest point outside it lays no line), and
      // the shape comes at most 1 m closer per metre along: with no zone active, the samples up to the
      // nearest zone are skipped (whole steps, so the samples taken are the same 4 m grid as before)
      let gap = NEAR_M - ZONE_MAX_M;
      for (const k of near) {
        const dist = Math.hypot(sig.ctrlX[k]! - x, sig.ctrlZ[k]! - z);
        const zone = sig.ctrlR[k]! + PASS_M;
        if (dist > zone) {
          if (dist - zone < gap) gap = dist - zone;
          if (bestD[k] === Infinity) continue;
        }
        if (bestD[k] === Infinity) active.push(k);
        if (dist < bestD[k]!) {
          bestD[k] = dist;
          bestS[k] = s;
        }
      }
      if (active.length === 0 && gap >= 2 * STEP_M) step = Math.floor(gap / STEP_M) * STEP_M;
      // a controller left behind (farther than its zone again after its closest point): emit it
      for (let i = active.length - 1; i >= 0; i--) {
        const k = active[i]!;
        const dist = Math.hypot(sig.ctrlX[k]! - x, sig.ctrlZ[k]! - z);
        if (dist > sig.ctrlR[k]! + PASS_M + 20 && dist > bestD[k]! + 20) {
          emit(k);
          active[i] = active[active.length - 1]!;
          active.pop();
        }
      }
    }
    for (const k of active) emit(k);
    active.length = 0;
    // sort this shape's stop lines by distance along it
    const a = this.built[sh]!;
    const rows: number[][] = [];
    for (let i = a; i < out.length / COLS; i++) rows.push(out.slice(COLS * i, COLS * i + COLS));
    rows.sort((u, v) => u[0]! - v[0]!);
    out.length = COLS * a;
    for (const r of rows) out.push(...r);
    return samples;
  }

  /** True while stop line i shows go (green). */
  go(i: number): boolean {
    return this.sig.phase(this.ctrl[i]!, this.grp[i]!, this.sig.t) === GREEN;
  }

  /** Distance from `front` along shape `sh` to the first stop line ahead within `range`, any colour. */
  lineAhead(sh: number, front: number, range: number): number {
    for (let i = this.start[sh]!; i < this.start[sh + 1]!; i++) {
      const gap = this.s[i]! - front;
      if (gap < 0) continue;
      return gap > range ? Infinity : gap;
    }
    return Infinity;
  }

  /** A stop line showing red lies between `from` and `to` along shape sh (stats). */
  passedRed(sh: number, from: number, to: number): boolean {
    for (let i = this.start[sh]!; i < this.start[sh + 1]!; i++)
      if (
        this.s[i]! >= from &&
        this.s[i]! < to &&
        this.sig.phase(this.ctrl[i]!, this.grp[i]!, this.sig.t) === 2
      )
        return true;
    return false;
  }

  /**
   * Distance from a tram front at `front` along shape `sh` to the first stop line ahead within `range`
   * that is not green (amber when it is still far enough to stop), or Infinity.
   */
  redAhead(sh: number, front: number, range: number): number {
    const a = this.start[sh]!;
    const b = this.start[sh + 1]!;
    // first stop line past the front (the lists are short: a scan)
    for (let i = a; i < b; i++) {
      const gap = this.s[i]! - front;
      if (gap < -PAST_M) continue;
      if (gap > range + SHORT_M) return Infinity;
      const st = this.sig.phase(this.ctrl[i]!, this.grp[i]!, this.sig.t);
      if (st === GREEN || (st === AMBER && gap < AMBER_GO_M)) continue;
      return Math.max(0, gap - SHORT_M);
    }
    return Infinity;
  }
}
