// Scenes (M5): a crash or a lorry pulled over, and the police car and tow truck sent to it.
// A scene holds its vehicles where they stand (Vehicles.hold). The units drive there along a route
// (routes.ts) from the edge of the sensed area on the side of their base (a police station or a tow
// pound from logistics.json); they are sent so they arrive when a unit from that base would. A scene
// nobody can see runs on its timers alone, with no unit vehicles. Crash: the lane is blocked and the
// link closed to new traffic (window.close) until the police have secured it (the cars are pushed to
// the kerb), then the tow truck loads them. Stop: the police check the lorry, then both drive on.
// All times are agent seconds; response and work times are estimates.
import { KIND, laneLength } from '../kinds';
import { FLAG_SOURCE } from '../protocol';
import type { SimWorld } from '../world';
import { LANE_W, linkPoint, type Links } from './links';
import { Routes, type Router } from './routes';
import { senses, type Vehicles } from './vehicles';
import { carLane0, type TrafficWindow } from './window';
import type { NetworkData } from '../data/network';
import { REASON } from '../closures';
import { STAND_NEAR_M, standOn } from './stands';
import { Dispatch, SERVICE } from '../emergency/dispatch';
import type { Call } from '../emergency/calls';
import { stepCall } from './call-scenes';
import { SCENE_CALL, SCENE_CRASH, SCENE_STOP, type Base, type Scene, type Unit } from './scene-types';

export { SCENE_CALL, SCENE_CRASH, SCENE_STOP, type Base, type Scene, type Unit };

/** Dispatch to departure (s), and the drive speed for timing a unit sent from the edge (estimates). */
/** A unit entering from a hidden link tries this much further back each time its spot is taken (m). */
const SEND_BACK_M = 15;
const SEEN_BACK_M = 45;
const POLICE_DISPATCH_S = 90;
const TOW_DISPATCH_S = 600;
const UNIT_SPEED = 9;
/** Units per post (estimates): police cars per station, tow trucks per pound. */
const POLICE_UNITS = 2;
const TOW_UNITS = 2;
/** Police on site to the cars pushed to the kerb; tow on site to loaded; lorry check (estimates). */
const SECURE_S = 120;
const LOAD_S = 420;
const CHECK_S = 240;
/** Without a base in the data: a unit arrives this long after dispatch. */
const DEFAULT_ARRIVE_S = 600;
/** Units start from a hidden link about this far from the scene. */
const ENTRY_MIN_M = 250;
const ENTRY_MAX_M = 700;
/** A unit stops this far behind the scene's point (its front). */
const STOP_BEHIND_M = 12;
/** A unit's vehicle appears this far along the first link of its route (longer than any unit). */
const SPAWN_S_M = 12;
/** A unit held up in the queue this close (m) to the scene is on site. */
const ARRIVE_M = 120;

export class Scenes {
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
  private readonly pt = new Float64Array(5);

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
    private readonly router: Router,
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
  ): void {
    const post = this.dispatch.pick(service, sc.l, sc.s, t, blue, work);
    const due = t + (post ? turnout + this.dispatch.travel : DEFAULT_ARRIVE_S);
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
        V.next2[i] = -1;
      } else if (V.next2[i] === l) V.next2[i] = -1;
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
      return stepCall(w, this.net, this.L, sc, t);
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
        const at =
          sc.type === SCENE_CALL
            ? standOn(this.L, sc, u, l, V.len[u.vi]!)
            : l === sc.l
              ? sc.s - STOP_BEHIND_M
              : NaN;
        if (V.s[u.vi]! >= at - STAND_NEAR_M) V.hold[u.vi] = Math.max(V.s[u.vi]!, at);
      }
      if (Number.isNaN(u.arrived)) {
        const o = u.slot * 4;
        const d = Math.hypot(w.agents.pos[o]! - sc.x, w.agents.pos[o + 2]! - sc.z);
        if (V.hold[u.vi] !== Infinity || (d < ARRIVE_M && V.v[u.vi]! < 0.5)) {
          V.blue[u.vi] = 0; // on site: nothing needs to make way any more
          // a ladder truck at a fire raises its ladder (drawn as another kind; the same size)
          if (u.kind === KIND.ladder && sc.type === SCENE_CALL) this.setKind(w, V, u.vi, KIND.ladderUp);
          this.arrive(sc, u, t);
        }
      }
      return;
    }
    if (!Number.isNaN(u.arrived)) {
      // on site but not drawn (it arrived unseen, or the window dropped it): it fades in at its stand
      // once the scene can be seen; the engines at a fire spray only from a drawn unit
      if (seen && sc.type === SCENE_CALL && w.tick % 10 === 0) {
        this.standIn(w, V, win, owner, sc, u);
        if (u.vi >= 0 && u.kind === KIND.ladder) this.setKind(w, V, u.vi, KIND.ladderUp);
      }
      return;
    }
    if (!u.planned && seen) this.plan(w, sc, u, t);
    if (u.route && seen && t >= u.sendAt && t < u.due + 60) {
      if (this.send(w, V, win, owner, u)) return;
    }
    if (t >= u.due && (!u.route || !seen || t >= u.due + 60)) {
      // due without a vehicle (lost on the way, or never sent): where the scene can be seen it fades in
      // at its stand, so a fire is never fought by engines nobody sees (M6b Part 4b: no jets, no ladder)
      if (seen && sc.type === SCENE_CALL) this.standIn(w, V, win, owner, sc, u);
      this.arrive(sc, u, t);
      if (u.vi >= 0 && u.kind === KIND.ladder) this.setKind(w, V, u.vi, KIND.ladderUp);
    }
  }

  /** Spawns unit u standing at its stand on the scene's link (fading in); nothing when there is no room. */
  private standIn(w: SimWorld, V: Vehicles, win: TrafficWindow, owner: number, sc: Scene, u: Unit): void {
    const l = sc.l;
    if (l < 0) return;
    const len = laneLength(u.kind);
    const at = standOn(this.L, sc, u, l, len);
    if (Number.isNaN(at)) return;
    const lane = carLane0(this.net, this.L, l);
    if (!win.roomAt(V, l, lane, at, len, len)) return;
    // not onto a tram standing or passing there (it dissolved again at once: insideTransit)
    linkPoint(this.net, this.L, l, at - len, 0, 0, this.pt);
    const h = this.pt[3]!;
    if (w.obstacles.ahead(this.pt[0]!, this.pt[2]!, h, len + 6, 1.6, 2, -2, -1, -1, -1) < len + 6) return;
    let vi = win.spawnAt(w, V, owner, u.kind, l, lane, at, 0, FLAG_SOURCE);
    if (vi < 0 && this.makeRoom?.(w)) vi = win.spawnAt(w, V, owner, u.kind, l, lane, at, 0, FLAG_SOURCE);
    if (vi < 0) return;
    u.vi = vi;
    u.slot = V.slot[vi]!;
    V.hold[vi] = V.s[vi]!;
    V.v[vi] = 0;
    V.blue[vi] = 0;
    V.keep[vi] = 1;
  }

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
      if (s - SEND_BACK_M < len || (u.startSeen && s0 - s + SEND_BACK_M > SEEN_BACK_M)) return false;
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

  /** Plans the unit's way in: a hidden link towards its base, routed to the scene, and when to send it. */
  private plan(w: SimWorld, sc: Scene, u: Unit, t: number): void {
    u.planned = true;
    const L = this.L;
    // (its own post: it used to be the first police station or tow pound of the list, whichever came)
    const base = u.post;
    const bx = base ? base.x : sc.x;
    const bz = base ? base.z : sc.z + 1;
    // a post on the sensed streets: the unit leaves from its door when its turnout is over
    if (base && this.dispatch.onNetwork(base) && senses(w, base.x, base.z) && !w.window.farOutside(bx, bz)) {
      const a = u.fromLink;
      u.route = a < 0 ? null : a === sc.l ? Int32Array.of(sc.l) : this.router.path(a, sc.l);
      if (u.route) {
        u.startS = u.fromS;
        u.startSeen = !w.window.hidden(bx, bz);
        u.sendAt = Math.max(t, u.due - u.travel);
        return;
      }
    }
    let best = -1;
    let bestD = Infinity;
    for (let l = 0; l < L.n; l++) {
      if (!L.valid[l] || L.cls[l]! > 7 || L.length[l]! < SPAWN_S_M + 5) continue;
      // where its vehicle would appear: never in view
      linkPoint(this.net, L, l, SPAWN_S_M, L.offset0[l]!, 0, this.pt);
      const x = this.pt[0]!;
      const z = this.pt[2]!;
      const d = Math.hypot(x - sc.x, z - sc.z);
      if (d < ENTRY_MIN_M || d > ENTRY_MAX_M || !w.window.hidden(x, z)) continue;
      // heading towards the scene (one leading away drove out of the area and round the block)
      const tn = L.to[l]!;
      if (Math.hypot(this.net.nodeX[tn]! - sc.x, this.net.nodeZ[tn]! - sc.z) > d) continue;
      const db = Math.hypot(x - bx, z - bz);
      if (db < bestD) {
        bestD = db;
        best = l;
      }
    }
    u.route = best >= 0 ? this.router.path(best, sc.l) : null;
    if (!u.route) return;
    let len = 0;
    for (let k = 0; k < u.route.length - 1; k++) len += L.length[u.route[k]!]!;
    // sent so it arrives when a unit from the base would (now, when that time has passed)
    u.sendAt = Math.max(t, u.due - len / UNIT_SPEED);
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
      V.v0f[u.vi] = 1;
      V.blue[u.vi] = 0;
      V.keep[u.vi] = 0;
      if (V.kind[u.vi] === KIND.ladderUp) this.setKind(w, V, u.vi, KIND.ladder);
      this.routes.set(u.slot, null);
    }
    // a call answered: it leaves the list
    if (sc.call) {
      const k = w.calls.list.indexOf(sc.call);
      if (k >= 0) w.calls.list.splice(k, 1);
    }
    this.closed++;
  }

  private setKind(w: SimWorld, V: Vehicles, i: number, kind: number): void {
    V.kind[i] = kind;
    w.agents.kind[V.slot[i]!] = kind;
  }

  private lift(w: SimWorld, sc: Scene): void {
    if (sc.closure >= 0) w.closures.remove(sc.closure);
    sc.closure = -1;
  }

  /** Rows for tools: [id, type, x, z, t0, secured, police arrived, tow arrived]. */
  rows(): number[][] {
    return this.list.map((s) => [
      s.id,
      s.type,
      s.x,
      s.z,
      s.t0,
      s.secured ? 1 : 0,
      s.units[0]?.arrived ?? NaN,
      s.units[1]?.arrived ?? NaN,
    ]);
  }
}
