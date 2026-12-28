// The police stop a vehicle (fix-up of M9 round 1, point 2; user 2026-12-28: a lorry was "stopped by the police", but no
// police ever came, and a queue stood behind it). As in the street: first a police car comes up behind it, one on
// patrol nearby or one that comes in from out of view; then it signals, and the driver looks for a place where the two
// block nobody (stop-place.ts), with the police behind; there both stand, and two officers walk up to the driver's
// door. When they are back in their car, both drive on. If no police car gets there in time, nobody is stopped.
import { KIND, KIND_LOOK, laneLength } from '../kinds';
import type { SimWorld } from '../world';
import type { Vehicles } from './vehicles';
import type { TrafficWindow } from './window';
import { carLane0 } from './lanes0';
import { linkPoint } from './links';
import type { Scenes } from './scenes';
import { SCENE_STOP, type Scene, type Unit } from './scene-types';
import { Officers } from './officers';
import { BEHIND_M, findPlace, type PlaceGround, type StopPlace } from './stop-place';

/**
 * The police car is looked for this far back along the streets (m), and comes from out of view no nearer than this. (From
 * further off it hardly ever got to one that drove on: 3 of 13. So one is stopped when a patrol happens to come up behind.)
 */
const PATROL_M = 220;
const PATROL_MIN_M = 28;
/** It has this long to catch up (s), and then this long to find a place (s); it plans anew every so many ticks. */
const CATCH_UP_S = 240;
const LEAD_S = 300;
const PLAN_TICKS = 10;
/** So near behind it signals (m of free road between the two). */
const SIGNAL_M = 28;
/** The one it leads stops only with the police car this near behind it (m); having lost it, it drives on after so long (s). */
const WITH_M = 30;
const LOST_S = 12;
/**
 * The one signalled drives at this share of its speed. The police car catches up a little faster than others drive, and
 * without its lights: the cars it pushed aside in dense traffic stood askew behind it, and nobody moved on.
 */
const LED_V0F = 0.6;
const CATCH_V0F = 1.3;
/** The check at the driver's door (s; short, to be watched; an estimate). */
const CHECK_S = [70, 130] as const;
/** The police car leaves this long after the one it stopped (s). */
const AFTER_S = 5;

/** How far a stop has come: the police come up, signal and lead it, stand with it, walk back, are done. */
export const STOP_COMES = 0;
export const STOP_LEADS = 1;
export const STOP_CHECK = 2;
export const STOP_BACK = 3;
export const STOP_DONE = 4;

interface Stop {
  sc: Scene;
  u: Unit;
  i: number;
  stage: number;
  /** Agent time the stage began. */
  t: number;
  place: StopPlace | null;
  check: number;
  /** The police car was last near behind it then (agent s). */
  lost: number;
  men: Officers;
}

export class PoliceStops {
  private readonly list: Stop[] = [];
  readonly ground: PlaceGround;
  /** Stats: stops made, given up because no police car got there, and because no place was found. */
  made = 0;
  late = 0;
  noPlace = 0;
  noPatrol = 0;
  hour = 12;
  private readonly pt = new Float64Array(6);
  private readonly far = new Map<number, number>();
  private rnd = 1;

  constructor(
    private readonly S: Scenes,
    inside: (l: number) => boolean,
  ) {
    this.ground = { net: S.net, L: S.L, parking: null, inside, barred: null, zebra: null };
  }

  /** A police car sets out after vehicle i: the scene, or null when none is near enough. */
  start(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, i: number, t: number): Scene | null {
    const p = this.patrol(w, V, win, owner, i);
    if (p < 0) {
      this.noPatrol++;
      return null;
    }
    const o = V.slot[i]! * 4;
    const u: Unit = {
      kind: KIND.police,
      post: null,
      blue: false,
      due: NaN,
      planned: true,
      route: null,
      sendAt: t,
      startS: 0,
      startSeen: false,
      travel: 0,
      fromLink: -1,
      fromS: 0,
      slot: V.slot[p]!,
      vi: p,
      arrived: NaN,
    };
    const sc = this.S.add(SCENE_STOP, V.link[i]!, V.s[i]!, w.agents.pos[o]!, w.agents.pos[o + 2]!, t);
    sc.slots.push(V.slot[i]!);
    sc.ids.push(w.agents.id[V.slot[i]!]!);
    sc.vis.push(i);
    sc.units.push(u);
    sc.stage = STOP_COMES;
    V.keep[p] = V.keep[i] = 1;
    V.v0f[p] = CATCH_V0F;
    // (its way at once: it may come in just before a junction)
    this.follow(V, win, p, i, 6);
    this.list.push({ sc, u, i, stage: STOP_COMES, t, place: null, check: 0, lost: t, men: new Officers() });
    this.S.unitsSent++;
    return sc;
  }

  tick(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, t: number): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const c = this.list[k]!;
      if (this.step(w, V, win, owner, c, t)) continue;
      this.end(w, V, c, t);
      this.list.splice(k, 1);
    }
  }

  /** One stop's tick; false when it is over. */
  private step(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, c: Stop, t: number): boolean {
    const { sc, u, i } = c;
    const p = u.vi;
    const A = w.agents;
    const here = V.alive[i] === 1 && V.slot[i] === sc.slots[0] && A.id[sc.slots[0]!] === sc.ids[0];
    const police = p >= 0 && V.alive[p] === 1 && V.slot[p] === u.slot;
    if (!here || !police) return false;
    const o = V.slot[i]! * 4;
    sc.l = V.link[i]!;
    sc.s = V.s[i]!;
    sc.x = A.pos[o]!;
    sc.z = A.pos[o + 2]!;
    if (c.stage === STOP_COMES) {
      if (t > c.t + CATCH_UP_S) {
        this.late++;
        return false;
      }
      const d = this.behind(V, p, i);
      if (d < SIGNAL_M && this.next(V, p, i)) {
        this.go(c, STOP_LEADS, t);
        V.v0f[p] = 1;
        V.v0f[i] = LED_V0F;
      } else if ((w.tick + p) % PLAN_TICKS === 0) this.follow(V, win, p, i);
      return true;
    }
    if (c.stage === STOP_LEADS) {
      if (t > c.t + LEAD_S) {
        this.noPlace++;
        return false;
      }
      if (!c.place) {
        if ((w.tick + p) % PLAN_TICKS === 0) this.lead(w, V, win, c);
        if ((w.tick + p) % PLAN_TICKS === 0 && !c.place) this.follow(V, win, p, i);
        return true;
      }
      const q = c.place;
      const kerb = this.S.L.lanes[q.l]! - 1;
      // (never without the police: held up at a light behind it they come after, and it goes on to another place)
      const near = this.behind(V, p, i) < WITH_M;
      if (near) c.lost = t;
      else if (V.link[i] === q.l && V.hold[i] !== Infinity ? t > c.lost + LOST_S : t > c.lost + 60) {
        this.free(V, i, c);
        this.free(V, p, c);
        c.place = null;
        c.lost = t;
        this.go(c, STOP_COMES, t);
        return true;
      }
      for (const j of [i, p]) {
        if (V.link[j] !== q.l || (j === i && !near && V.hold[i] === Infinity)) continue;
        const s = j === i ? q.s : q.s - V.len[i]! - BEHIND_M;
        // (into the kerb lane first, then across to the kerb over the last metres)
        if (V.lane[j] !== kerb && win.roomAt(V, q.l, V.lane[j]! + 1, V.s[j]!, V.len[j]!, V.len[j]! + 3))
          V.lane[j] = V.lane[j]! + 1;
        // (it did not get to the kerb in time: never in the middle of the road, on to another place)
        if (V.lane[j] !== kerb) {
          if (j === i && s - V.s[j]! < 4) {
            this.free(V, i, c);
            this.free(V, p, c);
            V.v0f[i] = LED_V0F;
            c.place = null;
            return true;
          }
          continue;
        }
        if (V.hold[j] === Infinity) V.hold[j] = Math.max(s, V.s[j]!);
        if (V.hold[j]! - V.s[j]! < 28) V.standLat[j] = q.lat;
      }
      // both stand, one behind the other: only now it is "stopped by the police"
      const stand = (j: number): boolean =>
        V.link[j] === q.l && V.v[j]! < 0.2 && V.hold[j] !== Infinity && V.hold[j]! - V.s[j]! < 3;
      if (stand(i) && (stand(p) || (V.v[p]! < 0.2 && this.behind(V, p, i) < 16))) {
        if (V.hold[p] === Infinity) V.hold[p] = V.s[p]!;
        this.go(c, STOP_CHECK, t);
        c.check = CHECK_S[0] + this.random() * (CHECK_S[1] - CHECK_S[0]);
        u.arrived = t;
        sc.secured = true;
        this.S.unitsArrived++;
        this.S.lastResponse = t - sc.t0;
        this.made++;
        c.men.stepOut(w, V, owner, i, p);
      }
      return true;
    }
    c.men.walk(w, V, i, p, c.stage === STOP_BACK, t - c.t);
    if (c.stage === STOP_CHECK && t > c.t + c.check) this.go(c, STOP_BACK, t);
    else if (c.stage === STOP_BACK && c.men.list.length === 0) {
      this.free(V, i, c);
      this.go(c, STOP_DONE, t);
    }
    return c.stage !== STOP_DONE || t < c.t + AFTER_S;
  }

  private go(c: Stop, stage: number, t: number): void {
    c.stage = c.sc.stage = stage;
    c.t = t;
  }

  /** The place for the check is chosen, and both drive there. */
  private lead(w: SimWorld, V: Vehicles, win: TrafficWindow, c: Stop): void {
    const { i, u } = c;
    const p = u.vi;
    const len = V.len[i]!;
    const q = findPlace(this.ground, w, V, win, i, len, KIND_LOOK[V.kind[i]!]!.width, this.hour);
    if (!q) return;
    c.place = q;
    c.lost = c.t;
    const P = this.ground.parking;
    if (P) for (let k = q.k0; k < q.k1; k++) P.reserve(k, KIND.car);
    this.S.routes.set(V.slot[i]!, Int32Array.from(q.way));
    const at = q.way.indexOf(V.link[p]!);
    const from = at >= 0 ? null : this.S.router.path(V.link[p]!, V.link[i]!);
    this.S.routes.set(
      V.slot[p]!,
      Int32Array.from(at >= 0 ? q.way.slice(at) : [...(from ?? [V.link[p]!]).slice(0, -1), ...q.way]),
    );
    win.routes = this.S.routes;
    // (the same way behind each other: what the police car had chosen before no longer counts)
    if (V.s[p]! < this.S.L.length[V.link[p]!]! - 12) V.next[p] = V.next2[p] = V.next3[p] = -1;
  }

  /** The police car's way to the one it is after. */
  private follow(V: Vehicles, win: TrafficWindow, p: number, i: number, late = 20): void {
    const { routes, router } = this.S;
    const [l, to] = [V.link[p]!, V.link[i]!];
    if (l === to && V.s[p]! < V.s[i]!) {
      // (the same way on as the one before it)
      if (V.next[p] !== V.next[i] && V.next[i]! >= 0) {
        V.next[p] = V.next[i]!;
        V.next2[p] = V.next3[p] = -1;
      }
      return;
    }
    if (routes.goal(V.slot[p]!) === to && routes.after(V.slot[p]!, l) >= 0) return;
    const way = router.path(l, to);
    if (!way) return;
    routes.set(V.slot[p]!, way);
    win.routes = routes;
    if (this.S.L.length[l]! - V.s[p]! > late) V.next[p] = V.next2[p] = V.next3[p] = -1;
  }

  /** Metres of road between police car p and the rear of vehicle i ahead of it; Infinity: it is not near behind it. */
  private behind(V: Vehicles, p: number, i: number): number {
    const L = this.S.L;
    const [a, b] = [V.link[p]!, V.link[i]!];
    const rear = V.s[i]! - V.len[i]!;
    if (a === b) return V.s[p]! <= V.s[i]! ? rear - V.s[p]! : Infinity;
    let d = L.length[a]! - V.s[p]!;
    for (const n of [V.next[p]!, V.next2[p]!, V.next3[p]!]) {
      if (n < 0) return Infinity;
      if (n === b) return d + rear;
      d += L.length[n]!;
    }
    return Infinity;
  }

  /** Nobody between the police car and vehicle i in its lane. */
  private next(V: Vehicles, p: number, i: number): boolean {
    for (let j = 0; j < V.n; j++) {
      if (!V.alive[j] || j === p || j === i || V.link[j] !== V.link[i] || V.lane[j] !== V.lane[i]) continue;
      if (V.s[j]! < V.s[i]! && (V.link[p] !== V.link[i] || V.s[j]! > V.s[p]!)) return false;
    }
    if (V.link[p] === V.link[i]) return true;
    for (let j = 0; j < V.n; j++)
      if (V.alive[j] && j !== p && V.link[j] === V.link[p] && V.lane[j] === V.lane[p] && V.s[j]! > V.s[p]!)
        return false;
    return true;
  }

  /**
   * The police car for vehicle i: the nearest one out on the streets behind it, else one that drives in from the
   * nearest place behind it that nobody sees. Its index, or -1.
   */
  private patrol(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, i: number): number {
    const { L } = this.S;
    const far = this.far;
    far.clear();
    // backwards along the streets from where it is, the nearest first
    // (each with the metres from its end to the vehicle: less than none on its own link)
    const open: [number, number][] = [[V.link[i]!, V.s[i]! - L.length[V.link[i]!]!]];
    const cars = new Map<number, number>();
    for (let j = 0; j < V.n; j++)
      if (V.alive[j] && V.kind[j] === KIND.police && !V.keep[j] && V.hold[j] === Infinity)
        cars.set(V.link[j]!, j);
    if (V.added) V.sort(L);
    for (let q = 0; open.length && q < 1500; q++) {
      let m = 0;
      for (let k = 1; k < open.length; k++) if (open[k]![1] < open[m]![1]) m = k;
      const [l, d] = open[m]!;
      open[m] = open[open.length - 1]!;
      open.pop();
      if (far.has(l)) continue;
      far.set(l, d);
      const j = cars.get(l) ?? -1;
      if (j >= 0 && (l !== V.link[i] || V.s[j]! < V.s[i]!)) return j;
      const at = this.enter(w, V, win, owner, l, d);
      if (at >= 0) return at;
      const end = d + L.length[l]!;
      if (end > PATROL_M) continue;
      const node = L.from[l]!;
      for (let k = L.inStart[node]!; k < L.inStart[node + 1]!; k++) {
        const n = L.inList[k]!;
        if (n === (l ^ 1) || !L.valid[n] || far.has(n) || win.dead[n]! & 14 || L.cls[n]! > 7) continue;
        open.push([n, end]);
      }
    }
    return -1;
  }

  /** A police car drives in on link l (its end is d m before the one it is after) where nobody sees it: its index or -1. */
  private enter(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, l: number, d: number): number {
    const { L, net } = this.S;
    if (this.ground.inside(l) || L.round[l]! >= 0) return -1;
    const len = laneLength(KIND.police);
    const lane = carLane0(net, L, l);
    for (let s = Math.min(L.length[l]! - 14, L.length[l]! + d - PATROL_MIN_M); s > len + 6; s -= 15) {
      if (d + L.length[l]! - s > PATROL_M) break;
      linkPoint(net, L, l, s, L.offset0[l]!, 0, this.pt);
      // (out of view, also beyond the window: a wanted lorry is followed there too)
      if (w.window.shown(this.pt[0]!, this.pt[2]!) || !win.roomAt(V, l, lane, s, len, 14)) continue;
      if (win.transitNear(w, l, this.pt)) continue;
      const v = Math.min(8, L.speed[l]!);
      let j = win.spawnAt(w, V, owner, KIND.police, l, lane, s, v, 0);
      if (j < 0 && this.S.makeRoom?.(w)) j = win.spawnAt(w, V, owner, KIND.police, l, lane, s, v, 0);
      return j;
    }
    return -1;
  }

  /** Vehicle j drives on as it was. */
  private free(V: Vehicles, j: number, c: Stop): void {
    if (!V.alive[j]) return;
    V.hold[j] = Infinity;
    V.standLat[j] = NaN;
    V.sidestep[j] = 1;
    V.v0f[j] = 1;
    this.S.routes.set(V.slot[j]!, null);
    const P = this.ground.parking;
    const q = c.place;
    if (P && q && j === c.i) for (let k = q.k0; k < q.k1; k++) P.release(k);
  }

  private end(w: SimWorld, V: Vehicles, c: Stop, t: number): void {
    const { sc, u, i } = c;
    if (V.alive[i] && V.slot[i] === sc.slots[0] && c.stage !== STOP_DONE) this.free(V, i, c);
    const P = this.ground.parking;
    if (P && c.place && c.stage !== STOP_DONE) for (let k = c.place.k0; k < c.place.k1; k++) P.release(k);
    c.men.end(w);
    if (u.vi >= 0 && V.alive[u.vi] && V.slot[u.vi] === u.slot) {
      this.free(V, u.vi, c);
      V.blue[u.vi] = 0;
      V.keep[u.vi] = 0;
    }
    u.gone = true;
    sc.done = t;
  }

  private random(): number {
    this.rnd = (this.rnd * 1103515245 + 12345) & 0x7fffffff;
    return this.rnd / 0x7fffffff;
  }
}
