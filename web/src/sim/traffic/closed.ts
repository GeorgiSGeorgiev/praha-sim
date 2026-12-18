// Closures on the car links (M6 part 2): the world's closures (sim/closures.ts) mapped to stretches of
// links, and the cars that meet one. No car turns into a closed link while it has another way on
// (window.ts `dead`); cars already on one stop short of the closed stretch and, after a few seconds
// standing, turn round onto the reverse link where there is room (an animated U-turn, never a jump).
// On a one-way street there is no way back: they wait and, held long, dissolve as stuck cars do.
import { CLOSE_CAR, distToLine2 } from '../closures';
import type { NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { KIND } from '../kinds';
import { linkPoint, type Links } from './links';
import type { Parking } from './parking';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';

/** Cars stop this far (m) short of a closed stretch (room for the U-turn's swing). */
export const CLOSED_STOP_M = 3;
/** A car standing this long (s) at a closure, or queued behind one, turns round. */
const UTURN_WAIT_S = 4;
/** A U-turn in view takes this long (s; a three-point turn on a narrow street). */
const UTURN_S = 7;
/** Room needed on the reverse lane behind and ahead of where the car ends (m). */
const ROOM_BEHIND_M = 45;
const ROOM_AHEAD_M = 6;
/** Turns start only this far (m) from either end of the link (never inside a junction). */
const END_CLEAR_M = 12;
/** Links are sampled every this many metres to find a closed band's stretch. */
const SAMPLE_M = 2;

export class ClosedLinks {
  /** Per link: the closed stretch [b0, b1] (m along it); b0 Infinity: open. */
  readonly b0: Float32Array;
  readonly b1: Float32Array;
  /** Per link: a temporary stop point (a car turning round across it) and until when (agent s). */
  private readonly tStop: Float32Array;
  private readonly tUntil: Float32Array;
  private readonly closedList: number[] = [];
  private rev = -1;
  /** Per vehicle index: seconds into its U-turn (-1: none), its length, start pose and end. */
  readonly turnT: Float32Array;
  private readonly turnDur: Float32Array;
  private readonly x0: Float32Array;
  private readonly z0: Float32Array;
  private readonly h0: Float32Array;
  private readonly toLink: Int32Array;
  private readonly toS: Float32Array;
  private readonly pt = new Float64Array(5);
  /** Counters (stats). */
  uturns = 0;
  closedLinks = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    capacity: number,
  ) {
    this.b0 = new Float32Array(L.n).fill(Infinity);
    this.b1 = new Float32Array(L.n).fill(-Infinity);
    this.tStop = new Float32Array(L.n).fill(Infinity);
    this.tUntil = new Float32Array(L.n).fill(-Infinity);
    this.turnT = new Float32Array(capacity).fill(-1);
    this.turnDur = new Float32Array(capacity);
    this.x0 = new Float32Array(capacity);
    this.z0 = new Float32Array(capacity);
    this.h0 = new Float32Array(capacity);
    this.toLink = new Int32Array(capacity);
    this.toS = new Float32Array(capacity);
  }

  /**
   * Where a vehicle at s on link l must stop for a closure (m along l), or Infinity. Inside the
   * stretch it drives out; past it nothing holds it.
   */
  stopAt(l: number, s: number, t: number): number {
    let at = Infinity;
    const b0 = this.b0[l]!;
    if (b0 !== Infinity && s <= b0 - CLOSED_STOP_M + 0.5) at = b0 - CLOSED_STOP_M;
    if (this.tUntil[l]! > t && s <= this.tStop[l]! + 0.5) at = Math.min(at, this.tStop[l]!);
    return at;
  }

  /** Maps the world's closures to link stretches when they changed; cars about to turn in choose again. */
  sync(w: SimWorld, V: Vehicles, win: TrafficWindow): void {
    const C = w.closures;
    if (C.rev === this.rev) return;
    this.rev = C.rev;
    const L = this.L;
    for (const l of this.closedList) {
      this.b0[l] = Infinity;
      this.b1[l] = -Infinity;
      win.block(l, false);
    }
    this.closedList.length = 0;
    for (const c of C.list) {
      if (!(c.modes & CLOSE_CAR)) continue;
      if (c.link >= 0) this.mark(c.link, c.s0, c.s1);
      else this.band(c.line, c.hw);
    }
    for (const l of this.closedList) win.block(l, true);
    this.closedLinks = this.closedList.length;
    // vehicles about to turn into a closed link choose again (unless already driving into the junction)
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const toEnd = L.length[V.link[i]!]! - V.s[i]!;
      const n = V.next[i]!;
      // (also a car standing at the stop line: it can still take another way)
      if (n >= 0 && this.b0[n] !== Infinity && (toEnd > 25 || V.v[i]! < 1)) {
        V.next[i] = -1;
        V.next2[i] = -1;
      } else if (V.next2[i]! >= 0 && this.b0[V.next2[i]!] !== Infinity) V.next2[i] = -1;
    }
  }

  private mark(l: number, s0: number, s1: number): void {
    if (this.b0[l] === Infinity) this.closedList.push(l);
    this.b0[l] = Math.min(this.b0[l]!, Math.max(0, s0));
    this.b1[l] = Math.max(this.b1[l]!, Math.min(this.L.length[l]!, s1));
  }

  /** Every car link whose centreline runs within `hw` of `line` is closed over that stretch. */
  private band(line: readonly number[], hw: number): void {
    const L = this.L;
    const net = this.net;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let k = 0; k < line.length; k += 2) {
      x0 = Math.min(x0, line[k]! - hw);
      x1 = Math.max(x1, line[k]! + hw);
      z0 = Math.min(z0, line[k + 1]! - hw);
      z1 = Math.max(z1, line[k + 1]! + hw);
    }
    const hw2 = hw * hw;
    for (let e = 0; e < net.edgeFrom.length; e++) {
      let near = false;
      for (let k = net.vertStart[e]!; k < net.vertStart[e + 1]! && !near; k++) {
        const x = net.vx[k]!;
        const z = net.vz[k]!;
        near = x >= x0 - 60 && x <= x1 + 60 && z >= z0 - 60 && z <= z1 + 60;
      }
      if (!near) continue;
      for (let d = 0; d < 2; d++) {
        const l = 2 * e + d;
        if (l >= L.n || !L.valid[l]) continue;
        const len = L.length[l]!;
        let s0 = Infinity;
        let s1 = -Infinity;
        for (let s = 0; s <= len; s += SAMPLE_M) {
          linkPoint(net, L, l, Math.min(s, len), 0, 0, this.pt);
          if (distToLine2(line, this.pt[0]!, this.pt[2]!) <= hw2) {
            s0 = Math.min(s0, s);
            s1 = Math.max(s1, Math.min(s + SAMPLE_M, len));
          }
        }
        if (s0 !== Infinity) this.mark(l, s0 - SAMPLE_M, s1);
      }
    }
  }

  /** Whether vehicle i is turning round (the stepper holds it; place() draws it). */
  turning(i: number): boolean {
    return this.turnT[i]! >= 0;
  }

  /** Cars standing at a closure, or queued behind one, turn round where they can. */
  tick(w: SimWorld, V: Vehicles, win: TrafficWindow, parking: Parking | null, t: number): void {
    if (!this.closedList.length && !this.anyTurning) return;
    const L = this.L;
    let turning = false;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      if (this.turnT[i]! >= 0) {
        turning = true;
        this.turnT[i] = this.turnT[i]! + w.dt;
        if (this.turnT[i]! >= this.turnDur[i]!) this.finish(w, V, i, parking);
        continue;
      }
      const l = V.link[i]!;
      // one held at the stop line before turning into a closed link takes another way
      const n = V.next[i]!;
      if (n >= 0 && this.b0[n] !== Infinity && V.v[i]! < 1 && V.prev[i]! < 0) {
        V.next[i] = -1;
        V.next2[i] = -1;
      }
      if (this.b0[l] === Infinity || V.s[i]! > this.b0[l]! || V.stopT[i]! < UTURN_WAIT_S) continue;
      // units on a call drive on to the scene; held vehicles are part of it
      const k = V.kind[i]!;
      if (V.hold[i] !== Infinity || k === KIND.police || k === KIND.tow || k === KIND.ambulance) continue;
      const r = l ^ 1;
      if (r >= L.n || !L.valid[r] || !L.lanes[r]) continue; // one-way: no way back
      const s = V.s[i]!;
      const len = V.len[i]!;
      const mid = s - len / 2;
      const rl = L.length[r]!;
      const sEnd = rl - mid + len / 2; // its front on r, its middle beside where it stood
      if (s < END_CLEAR_M + len || sEnd > rl - END_CLEAR_M || sEnd < END_CLEAR_M + len) continue;
      if (this.tUntil[l]! > t || this.tUntil[r]! > t) continue; // one turn at a time on a street
      if (this.b0[r] !== Infinity && sEnd >= this.b0[r]! - CLOSED_STOP_M && sEnd - len <= this.b1[r]!)
        continue;
      // (room from well behind where it ends, so cars coming up can stop, to a little ahead)
      if (
        !win.roomAt(
          V,
          r,
          0,
          sEnd + (ROOM_AHEAD_M - ROOM_BEHIND_M) / 2,
          len,
          (ROOM_AHEAD_M + ROOM_BEHIND_M) / 2,
        )
      )
        continue;
      this.start(w, V, i, r, sEnd, t);
      turning = true;
    }
    this.anyTurning = turning;
  }

  private anyTurning = false;

  private start(w: SimWorld, V: Vehicles, i: number, r: number, sEnd: number, t: number): void {
    const o = V.slot[i]! * 4;
    const x = w.agents.pos[o]!;
    const z = w.agents.pos[o + 2]!;
    const dur = w.window.hidden(x, z) ? 0 : UTURN_S;
    this.turnT[i] = 0;
    this.turnDur[i] = dur;
    this.x0[i] = x;
    this.z0[i] = z;
    this.h0[i] = V.heading[i]!;
    this.toLink[i] = r;
    this.toS[i] = sEnd;
    V.v[i] = 0;
    // cars on the reverse lane coming up stop short of the turn, and the next car here waits
    this.tStop[r] = sEnd - V.len[i]! - 2;
    this.tUntil[r] = t + dur + 1;
    this.tUntil[V.link[i]!] = t + dur + 1;
    this.tStop[V.link[i]!] = V.s[i]! - V.len[i]! - 2;
    this.uturns++;
  }

  /** Draws a turning car on its U (a cubic from where it stood to where it ends on the reverse lane). */
  place(w: SimWorld, V: Vehicles, i: number): void {
    const p = this.end(V, i);
    const u = this.turnDur[i]! > 0 ? Math.min(1, this.turnT[i]! / this.turnDur[i]!) : 1;
    const e = u * u * (3 - 2 * u);
    const h0 = this.h0[i]!;
    const dx = Math.cos(h0);
    const dz = Math.sin(h0);
    const k = 2.5; // the front swings this far ahead of where it stood
    const ax = this.x0[i]!;
    const az = this.z0[i]!;
    const bx = ax + dx * k;
    const bz = az + dz * k;
    const cx = p[0]! + dx * k;
    const cz = p[2]! + dz * k;
    const ex = p[0]!;
    const ez = p[2]!;
    const m = 1 - e;
    const x = m * m * m * ax + 3 * m * m * e * bx + 3 * m * e * e * cx + e * e * e * ex;
    const z = m * m * m * az + 3 * m * m * e * bz + 3 * m * e * e * cz + e * e * e * ez;
    // the tangent (derivative of the cubic)
    const tx = 3 * m * m * (bx - ax) + 6 * m * e * (cx - bx) + 3 * e * e * (ex - cx);
    const tz = 3 * m * m * (bz - az) + 6 * m * e * (cz - bz) + 3 * e * e * (ez - cz);
    const h = tx * tx + tz * tz > 1e-6 ? Math.atan2(tz, tx) : h0;
    V.heading[i] = h;
    const slot = V.slot[i]!;
    const y = Number.isNaN(p[1]!) ? 0 : p[1]!;
    w.agents.set(slot, x, y, z, h);
  }

  /** The pose where vehicle i's U-turn ends (its middle on the reverse lane 0). */
  private end(V: Vehicles, i: number): Float64Array {
    const r = this.toLink[i]!;
    linkPoint(this.net, this.L, r, this.toS[i]! - V.len[i]! / 2, this.L.offset0[r]!, 0, this.pt);
    return this.pt;
  }

  private finish(w: SimWorld, V: Vehicles, i: number, parking: Parking | null): void {
    const r = this.toLink[i]!;
    const p = this.end(V, i);
    this.turnT[i] = -1;
    const pk = V.park[i]!;
    if (pk >= 0 && parking) parking.release(pk);
    V.park[i] = -1;
    V.link[i] = r;
    V.s[i] = this.toS[i]!;
    V.lane[i] = 0;
    V.lat[i] = this.L.offset0[r]!;
    V.latIn[i] = V.lat[i]!;
    V.prev[i] = -1;
    V.next[i] = -1;
    V.next2[i] = -1;
    V.hint[i] = 0;
    V.v[i] = 1;
    V.wait[i] = 0;
    V.stopT[i] = 0;
    V.heading[i] = p[3]!;
    V.obs[i] = Infinity;
    V.added = true;
    w.agents.set(V.slot[i]!, p[0]!, Number.isNaN(p[1]!) ? 0 : p[1]!, p[2]!, p[3]!);
  }

  /** A removed vehicle's turn is dropped (the index may be reused). */
  forget(i: number): void {
    this.turnT[i] = -1;
  }
}
