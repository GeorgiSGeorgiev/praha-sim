// Tram stop lines at signalled junctions, laid along each tram shape once (user 2026-12-10: "check
// that trams also have traffic lights wherever needed"). Before, a tram looked for a controller centre
// within 10 m of the straight line ahead of its front: a tram curving into a junction, or crossing a
// wide one off its centre, or running on its own reservation beside it, saw no light. Now a shape that
// passes through a controller's area (its signal nodes' radius + PASS_M) gets a stop line where it
// enters that area, with the phase group of its own direction there; the lights system draws a tram
// head at each one. Prague's tram signals run with the parallel road phase (a simplification of their
// own priority phases).
import { AMBER, GREEN, type Signals } from '../traffic/signals';
import type { TransitData } from '../data/transit';
import { MODE, VF_UNDERGROUND } from '../data/transit';
import { shapePoint } from './timetable';

/** A shape passing this far outside a controller's radius still crosses its junction (m). */
const PASS_M = 4;
/** Stop lines lie at least this far before the closest point to the centre (m). */
const STOP_BACK_M = 9;
/** Sampling step along a shape (m). */
const STEP_M = 4;
/** … and with no controller within 60 m (signals.nearby), this far. */
const FAR_STEP_M = 24;
/** At amber a tram closer than this to its stop line goes on (m). */
const AMBER_GO_M = 12;

export class RailSignals {
  /** Per shape: its stop lines (CSR into the arrays below), sorted by distance along it. */
  readonly start: Int32Array;
  readonly s: Float32Array;
  /** Controller node and phase group of each stop line. */
  readonly ctrl: Int32Array;
  readonly grp: Uint8Array;
  /** Where each stop line lies and the direction of travel there (for the heads). */
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly dx: Float32Array;
  readonly dz: Float32Array;

  constructor(
    d: TransitData,
    readonly sig: Signals,
  ) {
    const S = d.shapeStart.length - 1;
    const tram = new Uint8Array(S);
    for (let t = 0; t < d.tripRoute.length; t++)
      if (d.routeMode[d.tripRoute[t]!] === MODE.tram)
        tram[d.patShape[d.profPattern[d.tripProfile[t]!]!]!] = 1;
    const start = new Int32Array(S + 1);
    const out: number[] = []; // s, ctrl, grp, x, z, dx, dz per stop line
    const pt = new Float64Array(5);
    const q = new Float64Array(5);
    const near: number[] = [];
    // per controller (as sig.ctrlList): closest distance and where along the shape, while active
    const C = sig.ctrlList.length;
    const bestD = new Float64Array(C).fill(Infinity);
    const bestS = new Float64Array(C);
    const active: number[] = [];
    for (let sh = 0; sh < S; sh++) {
      start[sh] = out.length / 7;
      if (!tram[sh]) continue;
      const a0 = d.shapeStart[sh]!;
      const b0 = d.shapeStart[sh + 1]! - 1;
      if (b0 <= a0) continue;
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
        // the group is the direction through the junction (closest point), not at the stop line
        shapePoint(d, sh, Math.max(0, sMin - 2), pt);
        shapePoint(d, sh, Math.min(len, sMin + 2), q);
        const gx = q[0]! - pt[0]!;
        const gz = q[2]! - pt[2]!;
        const gl = Math.hypot(gx, gz) || 1;
        const id = sig.ctrlList[k]!;
        shapePoint(d, sh, s, pt);
        out.push(s, id, sig.axisGroup(id, gx / gl, gz / gl), pt[0]!, pt[2]!, ux / ul, uz / ul);
      };
      // samples every STEP_M along the shape, walking its segments (no search per sample)
      let seg = a0;
      let step = STEP_M;
      for (let s = 0; s <= len; s += step) {
        if (step !== STEP_M) step = STEP_M;
        while (seg < b0 - 1 && d.sd[seg + 1]! < s) seg++;
        if (d.svf[seg]! & VF_UNDERGROUND) continue; // tram tunnels have no road lights
        const sl = d.sd[seg + 1]! - d.sd[seg]!;
        const f = sl > 0 ? (s - d.sd[seg]!) / sl : 0;
        const x = d.sx[seg]! + (d.sx[seg + 1]! - d.sx[seg]!) * f;
        const z = d.sz[seg]! + (d.sz[seg + 1]! - d.sz[seg]!) * f;
        near.length = 0;
        sig.nearby(x, z, near);
        // nothing within the lookup radius: no junction zone (≤ 34 m) can be reached for a while
        if (near.length === 0 && active.length === 0) step = FAR_STEP_M;
        for (const k of near) {
          const dist = Math.hypot(sig.ctrlX[k]! - x, sig.ctrlZ[k]! - z);
          if (bestD[k] === Infinity) active.push(k);
          if (dist < bestD[k]!) {
            bestD[k] = dist;
            bestS[k] = s;
          }
        }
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
      const a = start[sh]!;
      const rows: number[][] = [];
      for (let i = a; i < out.length / 7; i++) rows.push(out.slice(7 * i, 7 * i + 7));
      rows.sort((u, v) => u[0]! - v[0]!);
      out.length = 7 * a;
      for (const r of rows) out.push(...r);
    }
    start[S] = out.length / 7;
    this.start = start;
    const n = out.length / 7;
    const col = (j: number): number[] => Array.from({ length: n }, (_, i) => out[7 * i + j]!);
    this.s = Float32Array.from(col(0));
    this.ctrl = Int32Array.from(col(1));
    this.grp = Uint8Array.from(col(2));
    this.x = Float32Array.from(col(3));
    this.z = Float32Array.from(col(4));
    this.dx = Float32Array.from(col(5));
    this.dz = Float32Array.from(col(6));
  }

  /** True while stop line i shows go (green). */
  go(i: number): boolean {
    return this.sig.phase(this.ctrl[i]!, this.grp[i]!, this.sig.t) === GREEN;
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
      if (gap < 0) continue;
      if (gap > range) return Infinity;
      const st = this.sig.phase(this.ctrl[i]!, this.grp[i]!, this.sig.t);
      if (st === GREEN || (st === AMBER && gap < AMBER_GO_M)) continue;
      return gap;
    }
    return Infinity;
  }
}
