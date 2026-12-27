// Closures on the car links (M6 part 2): the world's closures (sim/closures.ts) mapped to stretches of
// links, and the cars that meet one. No car turns into a closed link while it has another way on
// (window.ts `dead`); cars already on one stop short of the closed stretch and, after a few seconds
// standing, turn round onto the reverse link where there is room (an animated U-turn, never a jump).
// Only on wide streets (mayTurn): on a narrow or one-way street there is no way back: they are waved
// through where there is room past the units, or wait (patient.ts).
import { CLOSE_CAR, REASON } from '../closures';
import { bandStretches } from '../closure-map';
import { EDGE_BRIDGE, EDGE_TRAM, EDGE_TUNNEL, type NetworkData } from '../data/network';
import type { SimWorld } from '../world';
import { isUnitKind, KIND_LOOK } from '../kinds';
import type { Ways } from './ways';
import { LANE_W, linkPoint, type Links } from './links';
import type { Junctions } from './junctions';
import type { Parking } from './parking';
import { Patient } from './patient';
import { leadIn } from './lead-in';
import { WHY_AHEAD, WHY_CAR, WHY_CLOSED, WHY_LEADER, type Vehicles } from './vehicles';
import type { TrafficWindow } from './window';
import { IDM } from './idm';

/** Cars stop this far (m) short of a closed stretch (room for the U-turn's swing). */
export const CLOSED_STOP_M = 3;
/** Slower than this (m/s), a car behind where a turning car ends is standing, not coming up. */
const STANDING_V = 0.3;
/** A car standing this long (s) at a closure, or queued behind one, turns round. */
const UTURN_WAIT_S = 4;
/**
 * Cars turn round only on a carriageway at least this wide (m; three lanes): not on narrow streets, and
 * never across tram tracks, on a bridge or in a tunnel, where Czech road rules forbid it or there is no
 * room (user 2026-12-22: "vehicles shouldn't be allowed to perform U-turns on narrow roads").
 */
const UTURN_WIDTH_M = 9;
const NO_UTURN = EDGE_BRIDGE | EDGE_TUNNEL | EDGE_TRAM;
/** A longer vehicle never turns round in the street (m). */
const UTURN_LEN_M = 6;
/** At a long closure (water, a repair) where a car cannot turn round it is waved back out after standing this long (s; estimate). */
const WAVE_BACK_S = 45;
/** At a closed street with room past what stands there the police wave a car through after this long (s; estimate). */
const WAVE_THRU_S = 8;
/** A U-turn in view takes this long (s; a three-point turn on a narrow street). */
const UTURN_S = 7;
/**
 * A car standing this long (s) right behind a unit that stands in its lane (an engine, an ambulance or
 * a police car at a scene, before or without a closure) turns round too (M6b, user 2026-12-18: "cars
 * can wait for some time and then start turning around with a U turn").
 */
const BEHIND_UNIT_S = 30;
/** A car whose next link is closed from its start stops this far before its own link's end (m). */
export const NEXT_BACK_M = 16;
/** Room needed on the reverse lane behind and ahead of where the car ends (m). */
const ROOM_BEHIND_M = 45;
const ROOM_AHEAD_M = 6;
/** Turns start only this far (m) from either end of the link (never inside a junction). */
const END_CLEAR_M = 12;
export class ClosedLinks {
  /** Per link: the closed stretch [b0, b1] (m along it); b0 Infinity: open. */
  readonly b0: Float32Array;
  readonly b1: Float32Array;
  /** Per link: a temporary stop point (a car turning round across it) and until when (agent s). */
  private readonly tStop: Float32Array;
  private readonly tUntil: Float32Array;
  private readonly closedList: number[] = [];
  /** Links whose every way on is closed (window.ts `dead` bit 8), and what closed a link: 0 a fire or a crash, 1 the police, 2 something long (water, a repair, a march). */
  private readonly backList: number[] = [];
  private readonly long: Uint8Array;
  /** Per link, 1: its closed stretch must be free of parked cars (a dig, a race, a rally; parked-flood.ts). */
  readonly bare: Uint8Array;
  /** Bumped with every remap. */
  maps = 0;
  /** Cars held up at a closure or behind a unit (patient.ts). */
  readonly patient: Patient;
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
  /** ... and gone unseen from a street that must be clear. */
  gone = 0;
  wavedBack = 0;
  closedLinks = 0;

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    capacity: number,
    private readonly J: Junctions | null = null,
  ) {
    this.long = new Uint8Array(L.n);
    this.bare = new Uint8Array(L.n);
    this.patient = new Patient(capacity);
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
  stopAt(l: number, s: number, t: number, i = -1, pushed = false): number {
    let at = Infinity;
    const b0 = pushed && this.passable(l) ? Infinity : this.b0[l]!;
    if (i >= 0 && this.patient.thru[i] === l) return at;
    if (b0 !== Infinity && s <= b0 - CLOSED_STOP_M + 0.5) at = b0 - CLOSED_STOP_M;
    if (this.tUntil[l]! > t && s <= this.tStop[l]! + 0.5) at = Math.min(at, this.tStop[l]!);
    return at;
  }

  /**
   * A stretch closed round a fire or a crash only: a car with a unit right behind it drives on through
   * rather than stand in its way (the second engine stood behind the cars the closure of the first one's
   * scene had stopped, 90 m from the fire; user 2026-12-22).
   */
  passable(l: number): boolean {
    return this.long[l] === 0 && this.bare[l] === 0;
  }

  /** Vehicles on link l that have not reached `at` stop there until agent time `until` (a unit comes on their side). */
  holdAt(l: number, at: number, until: number): void {
    if (this.tUntil[l]! > until) return;
    this.tStop[l] = Math.max(at, 0);
    this.tUntil[l] = until;
  }

  /**
   * Link n is closed from its start (a flooded street, a closed scene's street): a car whose next link
   * it is stops NEXT_BACK_M before its own link's end, with room to turn round there (M6b: cars
   * drove on into flooded streets when that was their only way on).
   */
  closedAtStart(n: number): boolean {
    return this.b0[n]! <= CLOSED_STOP_M + 1;
  }

  /**
   * At s on link l a car was caught inside a stretch that must be cleared (a dig, a race, a rally): it
   * drives on out of it, also where the next link is closed too (a car stood in the pit, 2026-12-22).
   */
  caughtIn(l: number, s: number): boolean {
    return this.bare[l] === 1 && s > this.b0[l]! - CLOSED_STOP_M + 0.5;
  }

  /** Maps the world's closures to link stretches when they changed; cars about to turn in choose again. */
  sync(w: SimWorld, V: Vehicles, win: TrafficWindow): void {
    const C = w.closures;
    if (C.rev === this.rev) return;
    this.rev = C.rev;
    this.maps++;
    const L = this.L;
    for (const l of this.closedList) {
      this.b0[l] = Infinity;
      this.b1[l] = -Infinity;
      win.block(l, false);
      this.long[l] = this.bare[l] = 0;
    }
    for (const l of this.backList) win.blockWay(l, false);
    this.closedList.length = this.backList.length = 0;
    for (const c of C.list) {
      if (!(c.modes & CLOSE_CAR)) continue;
      this.sort =
        c.reason === REASON.fire || c.reason === REASON.crash ? 0 : c.reason === REASON.police ? 1 : 2;
      this.clears =
        c.reason === REASON.waterMain || c.reason === REASON.marathon || c.reason === REASON.demonstration;
      if (c.link >= 0) this.mark(c.link, c.s0, c.s1);
      else bandStretches(this.net, this.L, c.line, c.hw, this.pt, this.markB, c.level);
    }
    for (const l of this.closedList) win.block(l, true);
    leadIn(this.net, this.L, this.J, win, this.closedList, this.backList);
    this.closedLinks = this.closedList.length;
    // vehicles about to turn into a closed link choose again (unless already driving into the junction)
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || isUnitKind(V.kind[i]!)) continue;
      const toEnd = L.length[V.link[i]!]! - V.s[i]!;
      const n = V.next[i]!;
      // (also a car standing at the stop line: it can still take another way)
      if (n >= 0 && (this.b0[n] !== Infinity || win.dead[n]! & 8) && (toEnd > 25 || V.v[i]! < 1)) {
        V.next[i] = -1;
        V.next2[i] = V.next3[i] = -1;
      } else if (V.next2[i]! >= 0 && this.b0[V.next2[i]!] !== Infinity) V.next2[i] = V.next3[i] = -1;
    }
  }

  private sort = 0;
  private clears = false;
  private readonly markB = (l: number, s0: number, s1: number): void => this.mark(l, s0, s1);

  private mark(l: number, s0: number, s1: number): void {
    if (this.b0[l] === Infinity) this.closedList.push(l);
    if (this.clears) this.bare[l] = 1;
    this.long[l] = Math.max(this.long[l]!, this.sort);
    this.b0[l] = Math.min(this.b0[l]!, Math.max(0, s0));
    this.b1[l] = Math.max(this.b1[l]!, Math.min(this.L.length[l]!, s1));
  }

  /** Whether vehicle i is turning round (the stepper holds it; place() draws it). */
  turning(i: number): boolean {
    return this.turnT[i]! >= 0;
  }

  /** A vehicle `len` m long may turn round on link l: two-way, wide enough, no tracks, bridge or tunnel. */
  mayTurn(l: number, len: number): boolean {
    const L = this.L;
    const r = l ^ 1;
    if (!L.valid[r] || !L.lanes[r] || len > UTURN_LEN_M || this.net.edgeFlags[l >> 1]! & NO_UTURN)
      return false;
    return (L.lanes[l]! + L.lanes[r]!) * LANE_W >= UTURN_WIDTH_M;
  }

  /** Cars standing at a closure, or queued behind one, turn round where they can. */
  tick(
    w: SimWorld,
    V: Vehicles,
    win: TrafficWindow,
    parking: Parking | null,
    t: number,
    remove: (i: number, fade: boolean) => void,
  ): void {
    this.patient.tick(w, V, remove);
    // (cars behind a standing unit are looked for every 10th tick even with nothing closed)
    if (!this.closedList.length && !this.anyTurning && w.tick % 10 !== 0) return;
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
      // a street given to a march, a race or a film was shut long before: who is in it and nobody sees is gone
      if (
        this.bare[l] &&
        (w.tick + i) % 10 === 0 &&
        V.s[i]! > this.b0[l]! &&
        V.s[i]! - V.len[i]! < this.b1[l]! &&
        !V.keep[i] &&
        !isUnitKind(V.kind[i]!) &&
        w.window.hidden(w.agents.pos[V.slot[i]! * 4]!, w.agents.pos[V.slot[i]! * 4 + 2]!)
      ) {
        remove(i, false);
        this.gone++;
        continue;
      }
      // one held at the stop line before turning into a closed link takes another way
      const n = V.next[i]!;
      // (once, as it comes to a stand: with no other way on it keeps the closed one and turns round)
      if (
        n >= 0 &&
        this.b0[n] !== Infinity &&
        V.v[i]! < 1 &&
        V.stopT[i]! < 1 &&
        V.prev[i]! < 0 &&
        !isUnitKind(V.kind[i]!)
      ) {
        V.next[i] = -1;
        V.next2[i] = V.next3[i] = -1;
      }
      const atClosure =
        V.stopT[i]! >= UTURN_WAIT_S &&
        ((this.b0[l] !== Infinity && V.s[i]! <= this.b0[l]!) ||
          (V.why[i] === WHY_CLOSED && n >= 0 && this.closedAtStart(n)));
      if (!atClosure && !(V.stopT[i]! >= BEHIND_UNIT_S && this.behindUnit(w, V, i))) continue;
      // units on a call drive on to the scene; held vehicles are part of it
      const k = V.kind[i]!;
      if (V.hold[i] !== Infinity || isUnitKind(k)) continue;
      const r = l ^ 1;
      if (r >= L.n || !this.mayTurn(l, V.len[i]!)) {
        // one-way or narrow: no way back to turn into. With a second lane it is waved through, round the
        // units; else it waits for the street to open (patient.ts). Only at a long closure (water, a repair) it still leaves
        // by itself (drawn as a fade: the network has no reverse lane to back out on)
        const at = this.b0[l] !== Infinity ? l : n;
        if (at >= 0 && this.long[at] === 2) {
          if (V.stopT[i]! >= WAVE_BACK_S) {
            remove(i, true);
            this.wavedBack++;
          }
        } else if (
          atClosure &&
          at >= 0 &&
          !this.long[at] &&
          V.stopT[i]! >= WAVE_THRU_S &&
          this.patient.thru[i] !== at
        ) {
          if ((w.tick + i) % 5 === 0 && this.roomThrough(w, V, i, at)) {
            this.patient.thru[i] = at;
            this.patient.waved++;
          }
        }
        continue;
      }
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
      if (!this.roomToTurn(V, r, sEnd, len)) continue;
      this.start(w, V, i, r, sEnd, t);
      turning = true;
    }
    this.anyTurning = turning;
  }

  /**
   * Room on lane 0 of link r for a car turning in with its front at sEnd: nothing from its rear to
   * ROOM_AHEAD_M ahead, and nothing coming up from ROOM_BEHIND_M behind. A car standing back there is
   * not coming: both ways closed, the cars stopped on either side needed that room on the other side,
   * where the others stood, and nobody ever turned round (M6b, 2026-12-21).
   */
  private roomToTurn(V: Vehicles, r: number, sEnd: number, len: number): boolean {
    const key = this.L.laneBase[r]!;
    for (let q = V.laneStart[key]!; q < V.laneEnd[key]!; q++) {
      const j = V.order[q]!;
      const front = V.s[j]!;
      const rear = front - V.len[j]!;
      if (rear > sEnd + ROOM_AHEAD_M || front < sEnd - ROOM_BEHIND_M) continue;
      if (front < sEnd - len - IDM.s0 && V.v[j]! < STANDING_V) continue; // standing well behind
      return false;
    }
    return true;
  }

  /** The lines past what stands in a street (ways.ts), once made. */
  ways: Ways | null = null;

  /** Vehicle i can drive through the closed stretch of link `at`, and nobody comes through towards it. */
  private roomThrough(w: SimWorld, V: Vehicles, i: number, at: number): boolean {
    if (!this.ways) return false;
    for (let j = 0; j < V.n; j++) if (V.alive[j] && this.patient.thru[j] === (at ^ 1)) return false;
    const len = V.len[i]!;
    const s0 = Math.max(this.b0[at]! + len / 2, 0);
    const s1 = Math.min(this.b1[at]!, this.L.length[at]!) - len / 2;
    return this.ways.room(w, at, s0, s1, len, KIND_LOOK[V.kind[i]!]!.width / 2, V.slot[i]!);
  }

  private anyTurning = false;
  /** Cars that turned round behind a standing unit (stats). */
  behindUnits = 0;

  /** Vehicle i stands right behind a unit standing in its lane (whySlot: what holds it). */
  private behindUnit(w: SimWorld, V: Vehicles, i: number): boolean {
    const why = V.why[i]!;
    if (why !== WHY_LEADER && why !== WHY_CAR && why !== WHY_AHEAD) return false;
    const u = V.whySlot[i]!;
    if (u < 0 || !isUnitKind(w.agents.kind[u]!)) return false;
    for (let j = 0; j < V.n; j++)
      if (V.alive[j] && V.slot[j] === u) {
        if (V.stopT[j]! < BEHIND_UNIT_S) return false;
        this.behindUnits++;
        return true;
      }
    return false;
  }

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
    V.back[i] = 0;
    V.link[i] = r;
    V.s[i] = this.toS[i]!;
    V.lane[i] = 0;
    V.lat[i] = this.L.offset0[r]!;
    V.latIn[i] = V.lat[i]!;
    V.prev[i] = V.ent[i] = -1;
    V.next[i] = -1;
    V.next2[i] = V.next3[i] = -1;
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
    this.patient.forget(i);
  }
}
