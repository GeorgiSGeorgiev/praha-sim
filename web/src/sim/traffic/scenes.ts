// Scenes (M5): a crash or a lorry pulled over, and the police car and tow truck sent to it.
// A scene holds its vehicles where they stand (Vehicles.hold). The units drive there along a route
// (routes.ts) from the edge of the sensed area on the side of their base (a police station or a tow
// pound from logistics.json); they are sent so they arrive when a unit from that base would. A scene
// nobody can see runs on its timers alone, with no unit vehicles. Crash: the lane is blocked and the
// link closed to new traffic (window.close) until the police have secured it (the cars are pushed to
// the kerb), then the tow truck loads them. Stop: the police check the lorry, then both drive on.
// All times are agent seconds; response and work times are estimates.
import { KIND, laneLength } from '../kinds';
import { FLAG_LADDER_LOWERING, FLAG_LADDER_RAISING, FLAG_SOURCE } from '../protocol';
import type { SimWorld } from '../world';
import { LANE_W, linkPoint, type Links } from './links';
import { Routes, type Router } from './routes';
import { senses } from './sense';
import type { Vehicles } from './vehicles';
import { carLane0, type TrafficWindow } from './window';
import type { NetworkData } from '../data/network';
import { REASON } from '../closures';
import { STAND_NEAR_M, standLat, standOn } from './stands';
import { ladders, planUnit, setKind, SPAWN_S_M, standIn, type UnitCtx } from './scene-units';
import { Dispatch, SERVICE } from '../emergency/dispatch';
import type { Call } from '../emergency/calls';
import { stepCall } from './call-scenes';
import {
  SCENE_CALL,
  SCENE_CRASH,
  SCENE_STOP,
  type Base,
  type Scene,
  type Site,
  type Unit,
} from './scene-types';

export { SCENE_CALL, SCENE_CRASH, SCENE_STOP, type Base, type Scene, type Site, type Unit };

/** Dispatch to departure (s), and the drive speed for timing a unit sent from the edge (estimates). */
/** A unit entering from a hidden link tries this much further back each time its spot is taken (m). */
const SEND_BACK_M = 15;
const SEEN_BACK_M = 45;
const POLICE_DISPATCH_S = 90;
const TOW_DISPATCH_S = 600;
/** Units per post (estimates): police cars per station, tow trucks per pound. */
const POLICE_UNITS = 2;
const TOW_UNITS = 2;
/** Police on site to the cars pushed to the kerb; tow on site to loaded; lorry check (estimates). */
const SECURE_S = 120;
const LOAD_S = 420;
const CHECK_S = 240;
/** Streets are not empty: a trip takes this much longer than on free roads (measured in the simulation). */
const TRAFFIC_FACTOR = 1.6;
/** Without a base in the data: a unit arrives this long after dispatch. */
const DEFAULT_ARRIVE_S = 600;
/** A unit stops this far behind the scene's point (its front). */
const STOP_BEHIND_M = 12;
/** A unit held up this close (m) to the scene works from there after STUCK_NEAR_S (s); one within ARRIVE_M counts after STUCK_FAR_S. */
const NEAR_M = 40;
const STUCK_NEAR_S = 8;
const ARRIVE_M = 120;
const STUCK_FAR_S = 60;

export class Scenes implements UnitCtx {
  readonly list: Scene[] = [];
  readonly routes: Routes;
  private nextId = 1;
  /** Police stations and tow pounds: posts the units are dispatched from by travel time. */
  set police(b: Base[]) {
    this.dispatch.setPosts(SERVICE.police, b, POLICE_UNITS);
  }
  set tow(b: Base[]) {
    this.dispatch.setPosts(SERVICE.tow, b, TOW_UNITS);
  }
  /** Counters (stats). */
  opened = 0;
  closed = 0;
  unitsSent = 0;
  unitsArrived = 0;
  /** Seconds from a scene's start to its first unit on site (last scene; NaN none). */
  lastResponse = NaN;
  readonly pt = new Float64Array(5);

  constructor(
    readonly net: NetworkData,
    readonly L: Links,
    readonly router: Router,
    capacity: number,
    readonly dispatch: Dispatch = new Dispatch(net, L),
  ) {
    this.routes = new Routes(capacity);
  }

  /** Frees a vehicle slot for a unit when the pool is full (set by the traffic system). */
  makeRoom: ((w: SimWorld) => boolean) | null = null;

  /** Opens a scene at vehicle i's place, holding the vehicles in `vis` there. */
  open(w: SimWorld, V: Vehicles, win: TrafficWindow, type: number, vis: number[], t: number): Scene {
    const i = vis[0]!;
    const o = V.slot[i]! * 4;
    const sc: Scene = {
      id: this.nextId++,
      type,
      l: V.link[i]!,
      s: V.s[i]!,
      x: w.agents.pos[o]!,
      z: w.agents.pos[o + 2]!,
      t0: t,
      slots: vis.map((j) => V.slot[j]!),
      ids: vis.map((j) => w.agents.id[V.slot[j]!]!),
      vis: vis.slice(),
      aside: [],
      units: [],
      secured: false,
      done: NaN,
      closure: -1,
      call: null,
    };
    for (const j of vis) V.hold[j] = V.s[j]!;
    this.units(sc, KIND.police, SERVICE.police, POLICE_DISPATCH_S, t, type === SCENE_CRASH, SECURE_S);
    if (type === SCENE_CRASH) {
      this.units(sc, KIND.tow, SERVICE.tow, TOW_DISPATCH_S, t, false, LOAD_S);
      win.close(sc.l, true);
      this.reroute(V, sc.l);
      // one lane this way: the street is shut here, and the cars queued behind turn round (closed.ts)
      if (this.L.lanes[sc.l]! - carLane0(this.net, this.L, sc.l) <= 1) {
        let rear = sc.s;
        for (const j of vis) if (V.link[j] === sc.l) rear = Math.min(rear, V.s[j]! - V.len[j]!);
        sc.closure = w.closures.addLink(REASON.crash, sc.l, rear - 1, sc.s + 1, t);
      }
    }
    this.list.push(sc);
    this.opened++;
    return sc;
  }

  /** A scene answering call c on link l at s (street point x, z): its units come (call-scenes.ts). */
  openCall(c: Call, l: number, s: number, x: number, z: number, t: number): Scene {
    const sc: Scene = {
      id: this.nextId++,
      type: SCENE_CALL,
      l,
      s,
      x,
      z,
      t0: t,
      slots: [],
      ids: [],
      vis: [],
      aside: [],
      units: [],
      secured: false,
      done: NaN,
      closure: -1,
      call: c,
    };
    this.list.push(sc);
    this.opened++;
    return sc;
  }

  /** The unit of `service` quickest to the scene by travel time (emergency/dispatch.ts). */
  units(
    sc: Scene,
    kind: number,
    service: number,
    turnout: number,
    t: number,
    blue: boolean,
    work: number,
    site?: Site,
  ): void {
    const to = site ?? sc;
    const post = this.dispatch.pick(service, to.l, to.s, t, blue, work);
    const due = t + (post ? turnout + this.dispatch.travel * TRAFFIC_FACTOR : DEFAULT_ARRIVE_S);
    sc.units.push({
      kind,
      post,
      blue,
      due,
      planned: false,
      route: null,
      sendAt: NaN,
      startS: SPAWN_S_M,
      startSeen: false,
      travel: this.dispatch.travel,
      fromLink: this.dispatch.fromLink,
      fromS: this.dispatch.fromS,
      slot: -1,
      vi: -1,
      arrived: NaN,
      ...(site ? { site } : {}),
    });
  }

  /** Vehicles about to turn into the closed link l choose again (they go round). */
  private reroute(V: Vehicles, l: number): void {
    const L = this.L;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const toEnd = L.length[V.link[i]!]! - V.s[i]!;
      if (V.next[i] === l && toEnd > 25) {
        V.next[i] = -1;
        V.next2[i] = V.next3[i] = -1;
      } else if (V.next2[i] === l) V.next2[i] = V.next3[i] = -1;
    }
  }

  tick(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, t: number): void {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const sc = this.list[k]!;
      if (this.step(w, V, win, owner, sc, t)) {
        this.finish(w, V, win, sc);
        this.list.splice(k, 1);
      }
    }
  }

  /** One scene's tick; true when it is over. */
  private step(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, sc: Scene, t: number): boolean {
    // the camera went far away: a crash ends unseen (a stopped lorry is kept by enforcement.ts and
    // its stop runs on, on the timers)
    if (sc.type === SCENE_CRASH && w.window.farOutside(sc.x, sc.z)) return true;
    if (sc.type === SCENE_CALL) {
      for (const u of sc.units) this.unit(w, V, win, owner, sc, u, t, senses(w, sc.x, sc.z));
      const over = stepCall(w, this.net, this.L, sc, t, senses(w, sc.x, sc.z));
      // the call is over: a raised ladder comes down before its truck leaves (user 2026-12-18:
      // "ladder raised and lowered")
      if (over && sc.lowerAt === undefined) sc.lowerAt = t;
      return ladders(w, V, sc, t) && over;
    }
    for (let k = sc.vis.length - 1; k >= 0; k--) {
      const i = sc.vis[k]!;
      // (by agent id too: a vehicle index and slot freed and taken again by a new car in the same
      // tick looked like the held car, and the scene later pushed that one to the kerb)
      if (!V.alive[i] || V.slot[i] !== sc.slots[k] || w.agents.id[sc.slots[k]!] !== sc.ids[k]) {
        sc.vis.splice(k, 1);
        sc.slots.splice(k, 1);
        sc.ids.splice(k, 1);
      }
    }
    const seen = senses(w, sc.x, sc.z);
    for (const u of sc.units) this.unit(w, V, win, owner, sc, u, t, seen);
    const police = sc.units[0]!;
    if (sc.type === SCENE_STOP) {
      // the lorry is checked, or it was lost before the police came
      if (police.arrived + CHECK_S <= t || (sc.vis.length === 0 && Number.isNaN(police.arrived))) {
        sc.done = t;
        return true;
      }
      return false;
    }
    if (!sc.secured && police.arrived + SECURE_S <= t) this.secure(w, V, win, sc);
    const tow = sc.units[1]!;
    if (sc.secured && tow.arrived + LOAD_S <= t) {
      sc.done = t;
      return true;
    }
    return false;
  }

  private unit(
    w: SimWorld,
    V: Vehicles,
    win: TrafficWindow,
    owner: number,
    sc: Scene,
    u: Unit,
    t: number,
    seen: boolean,
  ): void {
    const to = u.site ?? sc;
    if (u.vi >= 0) {
      if (!V.alive[u.vi] || V.slot[u.vi] !== u.slot) {
        // its vehicle was lost on the way (removed by the window): it gets there on its timer
        u.vi = -1;
        u.route = null;
        if (Number.isNaN(u.arrived)) u.due = Math.max(u.due, t + 60);
        return;
      }
      // at a call it stops at its own stand, from either side (stands.ts); at a crash behind the wreck,
      // once it gets onto the scene's link (a queue may keep it back)
      if (V.hold[u.vi] === Infinity) {
        const l = V.link[u.vi]!;
        const call = sc.type === SCENE_CALL;
        const at = call ? standOn(this.L, to, u, l, V.len[u.vi]!) : l === sc.l ? sc.s - STOP_BEHIND_M : NaN;
        if (V.s[u.vi]! >= at - STAND_NEAR_M) {
          V.hold[u.vi] = Math.max(V.s[u.vi]!, at);
          if (call) V.standLat[u.vi] = standLat(this.L, to, l);
        }
      }
      this.reached(w, V, sc, to, u, t);
      return;
    }
    if (!Number.isNaN(u.arrived)) {
      // on site but not drawn (it arrived unseen, or the window dropped it): it fades in at its stand
      // once the scene can be seen; the engines at a fire spray only from a drawn unit
      if (seen && sc.type === SCENE_CALL && w.tick % 10 === 0) {
        standIn(this, w, V, win, owner, to, u);
        if (u.vi >= 0 && u.kind === KIND.ladder) {
          setKind(w, V, u.vi, KIND.ladderUp);
          u.raiseT = t;
        }
      }
      return;
    }
    if (!u.planned && seen) planUnit(this, w, to, u, t);
    if (u.route && seen && t >= u.sendAt && t < u.due + 60) {
      if (this.send(w, V, win, owner, u)) return;
    }
    if (t >= u.due && (!u.route || !seen || t >= u.due + 60)) {
      // due without a vehicle (lost on the way, or never sent): where the scene can be seen it fades in
      // at its stand, so a fire is never fought by engines nobody sees (M6b Part 4b: no jets, no ladder)
      if (seen && sc.type === SCENE_CALL) standIn(this, w, V, win, owner, to, u);
      this.arrive(sc, u, t);
      if (u.vi >= 0 && u.kind === KIND.ladder) {
        setKind(w, V, u.vi, KIND.ladderUp);
        u.raiseT = t;
      }
    }
  }

  /**
   * Unit u's vehicle is on site once it stands at its stand; one that cannot get there (a queue, another
   * unit) stays where it stands when that is near enough to work from, and counts as there after a while
   * when it is stuck further off: its crew walks. (It used to count from anywhere within 120 m, user
   * 2026-12-22: "the UI says 5 units arrived, but I see 2 police cars and 1 fire engine only".)
   */
  private reached(w: SimWorld, V: Vehicles, sc: Scene, to: Site, u: Unit, t: number): void {
    const i = u.vi;
    const raise = u.kind === KIND.ladder && sc.type === SCENE_CALL && V.kind[i] === KIND.ladder;
    if (!Number.isNaN(u.arrived) && !raise) return;
    if (V.v[i]! > 0.3) return;
    const o = u.slot * 4;
    const d = Math.hypot(w.agents.pos[o]! - to.x, w.agents.pos[o + 2]! - to.z);
    const stopped = V.stopT[i]!;
    const there = V.hold[i]! - V.s[i]! < 2 || (d < NEAR_M && stopped > STUCK_NEAR_S);
    if (there) {
      if (V.hold[i] === Infinity) V.hold[i] = V.s[i]!;
      V.blue[i] = 0; // on site: nothing needs to make way any more
      // a ladder truck at a fire raises its ladder (drawn as another kind; the same size)
      if (raise) {
        setKind(w, V, i, KIND.ladderUp);
        u.raiseT = t;
      }
    } else if (!(d < ARRIVE_M && stopped > STUCK_FAR_S)) return;
    if (Number.isNaN(u.arrived)) this.arrive(sc, u, t);
  }

  /** Ordinary cars standing where a unit sets off, out of view, are taken away (silently: nobody sees it). */
  private clearStart(w: SimWorld, V: Vehicles, l: number, lane: number, s: number, len: number): void {
    const key = this.L.laneBase[l]! + lane;
    for (let q = V.laneStart[key]!; q < V.laneStart[key + 1]!; q++) {
      const j = V.order[q]!;
      if (!V.alive[j] || V.keep[j] || V.link[j] !== l) continue;
      if (Math.abs(V.s[j]! - s) > len + 10) continue; // (roomAt's need)
      const o = V.slot[j]! * 4;
      if (w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!)) this.drop?.(j, false);
    }
  }

  /** Removes a vehicle (set by the traffic system). */
  drop: ((i: number, fade: boolean) => void) | null = null;

  /** Spawns the unit's vehicle at the start of its route; false when the lane has no room yet. */
  private send(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, u: Unit): boolean {
    const l = u.route![0]!;
    const L = this.L;
    const lane = carLane0(this.net, L, l);
    const len = laneLength(u.kind);
    let s = Math.min(Math.max(u.startS, len), L.length[l]!);
    // further back along its first link when that spot is queued (a station door by a junction: the
    // cars waiting there kept a police car in until it was due, and it arrived unseen); out of a
    // door it fades in at most SEEN_BACK_M from it
    const s0 = s;
    while (!win.roomAt(V, l, lane, s, len, 8)) {
      if (s - SEND_BACK_M < len || (u.startSeen && s0 - s + SEND_BACK_M > SEEN_BACK_M)) {
        if (u.blue && !u.startSeen) this.clearStart(w, V, l, lane, s0, len);
        return false;
      }
      s -= SEND_BACK_M;
    }
    // out of its station's door (fading in where it can be seen), or in from a hidden link
    let vi = win.spawnAt(w, V, owner, u.kind, l, lane, s, u.startSeen ? 0 : 6, u.startSeen ? FLAG_SOURCE : 0);
    // a full pool never keeps a unit in: an ordinary car out of view makes room (traffic/index.ts)
    const vj =
      vi < 0 && this.makeRoom?.(w)
        ? win.spawnAt(w, V, owner, u.kind, l, lane, s, u.startSeen ? 0 : 6, u.startSeen ? FLAG_SOURCE : 0)
        : vi;
    if (vj < 0) return false;
    vi = vj;
    u.vi = vi;
    u.slot = V.slot[vi]!;
    V.v0f[vi] = 1.2;
    V.blue[vi] = u.blue ? 1 : 0;
    V.keep[vi] = 1; // on a call: the window never drops it at its edge (cleared when it drives on)
    this.routes.set(u.slot, u.route);
    win.routes = this.routes;
    this.unitsSent++;
    return true;
  }

  private arrive(sc: Scene, u: Unit, t: number): void {
    u.arrived = t;
    this.unitsArrived++;
    if (Number.isNaN(sc.units[0]!.arrived) || u === sc.units[0]) this.lastResponse = t - sc.t0;
  }

  /** The police have secured a crash: its cars go to the kerb and the lane opens again. */
  private secure(w: SimWorld, V: Vehicles, win: TrafficWindow, sc: Scene): void {
    sc.secured = true;
    win.close(sc.l, false);
    this.lift(w, sc);
    const L = this.L;
    const kerb = L.offset0[sc.l]! + (L.lanes[sc.l]! - 1) * LANE_W + LANE_W / 2 + 1.1;
    for (let k = 0; k < sc.vis.length; k++) {
      const i = sc.vis[k]!;
      const slot = sc.slots[k]!;
      linkPoint(this.net, L, sc.l, Math.max(0, V.s[i]! - V.len[i]! / 2), kerb, 0, this.pt);
      const o = slot * 4;
      const y = Number.isNaN(this.pt[1]!) ? w.agents.pos[o + 1]! : this.pt[1]!;
      w.agents.set(slot, this.pt[0]!, y, this.pt[2]!, this.pt[3]!);
      V.remove(i);
      sc.aside.push(slot);
    }
    sc.vis.length = 0;
    sc.slots.length = 0;
    sc.ids.length = 0;
  }

  /** The scene is over: units and held vehicles drive on, cars at the kerb are loaded (fade). */
  private finish(w: SimWorld, V: Vehicles, win: TrafficWindow, sc: Scene): void {
    if (!sc.secured && sc.type === SCENE_CRASH) win.close(sc.l, false);
    this.lift(w, sc);
    for (const i of sc.vis) if (V.alive[i]) V.hold[i] = Infinity;
    // (a stopped lorry's keep mark is cleared by enforcement.ts)
    for (const slot of sc.aside) w.agents.despawn(slot, !w.window.hidden(sc.x, sc.z));
    for (const u of sc.units) {
      if (u.vi < 0 || !V.alive[u.vi] || V.slot[u.vi] !== u.slot) continue;
      V.hold[u.vi] = Infinity;
      V.standLat[u.vi] = NaN;
      V.v0f[u.vi] = 1;
      V.blue[u.vi] = 0;
      V.keep[u.vi] = 0;
      if (V.kind[u.vi] === KIND.ladderUp) {
        setKind(w, V, u.vi, KIND.ladder);
        w.agents.flags[u.slot] = w.agents.flags[u.slot]! & ~(FLAG_LADDER_RAISING | FLAG_LADDER_LOWERING);
      }
      this.routes.set(u.slot, null);
    }
    // a call answered: it leaves the list
    if (sc.call) {
      const k = w.calls.list.indexOf(sc.call);
      if (k >= 0) w.calls.list.splice(k, 1);
    }
    this.closed++;
  }

  private lift(w: SimWorld, sc: Scene): void {
    if (sc.closure >= 0) w.closures.remove(sc.closure);
    sc.closure = -1;
    for (const s of sc.sides ?? []) {
      if ((s.closure ?? -1) >= 0) w.closures.remove(s.closure!);
      s.closure = -1;
    }
  }
}
