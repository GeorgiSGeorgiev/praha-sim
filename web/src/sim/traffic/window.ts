// The traffic side of the LOD window (ARCHITECTURE §7.3b):
// - links under the window are found through the link grid;
// - each lane in the buffer is filled to the macro density of the hour, one vehicle per lane per
//   tick, only at points in the buffer (never in view), at the equilibrium speed for that density;
// - in view, vehicles enter only at natural sources: dead-end service roads (garages, courtyards)
//   and the network's edge, dissolving in;
// - over budget, vehicles are thinned only in the buffer; so are lanes there that hold far more cars
//   than the macro density once the window as a whole holds too many (thin.ts Balance);
// - after a jump the new view is seeded at once (the renderer has faded the agents out meanwhile).
import { NODE_BOUNDARY, type NetworkData } from '../data/network';
import { FLAG_SOURCE, JUMP_SEED_TICKS } from '../protocol';
import { ARTIC_LEN, isUnitKind, KIND, laneLength } from '../kinds';
import { Hitches } from './hitch';
import { Freight } from './freight';
import { Loops } from './loops';
import { type Chance, Mind, pickTurn, SINK } from './turns';
import type { Junctions } from './junctions';
import type { Movements } from './movements';
import { ZONE_OUTSIDE } from '../lod-window';
import type { SimWorld } from '../world';
import type { Demand } from './demand';
import { equilibriumSpeed, IDM } from './idm';
import { collectLinks, LANE_W, linkPoint, linkXZ, segLevel, type Links } from './links';
import type { Vehicles } from './vehicles';
import { nearestLink } from './query';
import { Mix } from './mix';
import { TOP_SPEED, type TwoWheel } from './two-wheel';
import { carLane0 } from './lanes0';
import { Balance, thinHidden } from './thin';
import type { Routes } from './routes';
import { Trips } from './trips';
import { markEnds, spawnVehicle } from './spawn';

export { carLane0 };

export { SINK };
/** The longest road vehicle (m): an articulated lorry straddling a node reaches this far back into the link. */
const MAX_LEN_M = ARTIC_LEN;
const SPAWN_TRIES = 3;
/** The shortest road vehicle (m, a car): trySpawn keeps a vehicle's length and more off the link's start. */
const MIN_LEN_M = 4;
/** Links shorter than this can never take a spawn (trySpawn's clearances from both ends). */
const MIN_SPAWN_LEN_M = MIN_LEN_M + IDM.s0 + 2 + MAX_LEN_M + IDM.s0 + 2;
/** No car is spawned with a transit section's middle nearer than this (m): half a T3 and half a car. */
const TRANSIT_CLEAR_M = 9.5;
/** ... and no other car's middle nearer than this (m): a car length and a little. */
const CAR_CLEAR_M = 5;
/** Seconds between source spawns on one link (in view). */
const SOURCE_EVERY_S = 12;
/** Links scanned for spawns per tick at least (a third of the window's otherwise). */
const LINKS_MIN = 400;
/** Of the vehicles appearing on a street a flood left muddy, this share are washing trucks (estimate). */
const WASH_SHARE = 0.25;
/** ... and no more than this many of them at once (estimate). */
const WASH_MAX = 8;

export class TrafficWindow {
  private readonly stamp: Uint32Array;
  private gen = 0;
  /** Links under the current window (refreshed every tick). */
  private readonly list: Int32Array;
  private listN = 0;
  /** Per link: true for a natural source (dead-end service road, edge of the network). */
  private readonly source: Uint8Array;
  private readonly lastSource: Float32Array;
  readonly pt = new Float64Array(5);
  private seed = 0;
  /** True while the view is seeded after a jump (this tick). */
  seeding = false;
  private t = 0;
  private spawned = 0;
  private thinned = 0;
  private sourced = 0;
  private turn = 0;
  private readonly balance: Balance;
  /** Vehicle kinds by hour (traffic/index.ts sets the logistics data and the hour). */
  mix = new Mix();
  /** Cycle lanes and where bicycles may ride (two-wheel.ts; null until cycling.json is loaded). */
  two: TwoWheel | null = null;
  /** Routes of vehicles driving to a scene (scenes.ts), null until the first dispatch. */
  routes: Routes | null = null;
  /** Lorry permits for the truck zones (made with the first vehicle). */
  freight: Freight | null = null;
  /** Trailers of articulated lorries (made with the first one). */
  hitches: Hitches | null = null;
  /** Per road class: how many hidden vehicles to thin this tick. */
  private readonly quota = new Int32Array(10);

  constructor(
    readonly net: NetworkData,
    readonly L: Links,
    private readonly demand: Demand,
    private readonly budget: number,
    private readonly J: Junctions | null = null,
    private readonly M: Movements | null = null,
  ) {
    this.balance = new Balance(L.n);
    this.stamp = new Uint32Array(L.n);
    this.list = new Int32Array(L.n);
    this.source = new Uint8Array(L.n);
    this.lastSource = new Float32Array(L.n).fill(-1e9);
    this.loops = new Loops(net, L.length);
    this.dead = new Uint8Array(L.n);
    this.shownRev = new Int32Array(L.n).fill(-1);
    this.shown = new Uint8Array(L.n);
    markEnds(net, L, J, this.source, this.dead);
  }

  /** Per link: 1 dead end, 2 closed by a scene, 4 a closed stretch, 8 leads only into those (closed.ts). */
  readonly dead: Uint8Array;
  /** What drivers remember of their way (no circling). */
  readonly loops: Loops;
  /** Per link: 1 if every lane point lies in view (shownWhole), valid for window revision shownRev. */
  private readonly shownRev: Int32Array;
  private readonly shown: Uint8Array;

  /**
   * Link l lies wholly where nothing may appear unfaded: every vertex inside the view grown by the
   * guard band (a convex region) by more than any of its lane points' offset (mitred corners reach up
   * to twice the lane offset), so no spawn try on it can find a hidden point. Lanes in view failed
   * their three tries every tick, each a polyline walk. Cached per window revision.
   */
  private shownWhole(w: SimWorld, l: number): boolean {
    const rev = w.window.rev;
    if (this.shownRev[l] === rev) return this.shown[l] === 1;
    this.shownRev[l] = rev;
    const L = this.L;
    const net = this.net;
    const o0 = L.offset0[l]!;
    const lat = Math.max(Math.abs(o0), Math.abs(o0 + (L.lanes[l]! - 1) * LANE_W));
    const inset = 2 * lat + 1;
    const e = l >> 1;
    let all = 1;
    for (let k = net.vertStart[e]!; k < net.vertStart[e + 1]! && all; k++)
      if (!w.window.shownWithin(net.vx[k]!, net.vz[k]!, inset)) all = 0;
    this.shown[l] = all;
    return all === 1;
  }

  /**
   * Next link at the end of l, weighted by flow; SINK at a sink (edge of the network, dead end).
   * `forbid`: access bits the vehicle may not enter (freight.ts); with no allowed way on it takes
   * any (Freight.forcedIn).
   */
  chooseNext(
    w: Chance,
    l: number,
    hour: number,
    forbid = 0,
    stay = false,
    from = -1,
    loops: Loops | null = null,
  ): number {
    if (!stay && this.net.nodeFlags[this.L.to[l]!]! & NODE_BOUNDARY) return SINK;
    const fb = this.net.access ? forbid : 0;
    const n = pickTurn(w, this.net, this.L, this.demand, this.dead, l, hour, fb, from, this.J, false, loops);
    if (n !== SINK || !fb) return n;
    const any = pickTurn(w, this.net, this.L, this.demand, this.dead, l, hour, 0, from, this.J, false, loops);
    if (any >= 0) this.freight!.forcedIn++;
    return any;
  }

  /**
   * Next link for vehicle i at the end of l: along its route (scenes.ts), on the quickest way to its goal
   * (trips.ts; not with `byFlow`: its lane does not lead there), else chooseNext.
   */
  nextOf(w: SimWorld, V: Vehicles, i: number, l: number, hour: number, byFlow = false): number {
    const R = this.routes;
    if (R) {
      const n = R.after(V.slot[i]!, l);
      if (n >= 0) return n;
    }
    const from = this.cameBy(V, i, l);
    if (!byFlow && !V.keep[i] && !isUnitKind(V.kind[i]!) && !this.atEdge(l)) {
      const slot = V.slot[i]!;
      const n = this.tripsOf(w).next(slot, w.agents.id[slot]!, l, hour, this.forbidOf(V, i), from, V, i);
      if (n >= 0) return n;
    }
    // a vehicle the window keeps (a lorry the police are after) stays in the area where it can: it
    // used to leave at the area's edge before the police came, and the case closed unseen (6 of 16
    // seeds in the M5 lorry-stop test)
    return this.chooseNext(
      this.mind.at(w.agents.id[V.slot[i]!]!, l),
      l,
      hour,
      this.forbidOf(V, i),
      V.keep[i] !== 0,
      from,
      this.loops.at(V, i, l),
    );
  }

  private readonly mind = new Mind();

  /** Where the drivers go (made with the first tick: it knows how many there can be). */
  trips: Trips | null = null;
  tripsOf(w: SimWorld): Trips {
    return (this.trips ??= new Trips(
      this.net,
      this.L,
      this.J,
      this.M,
      this.demand,
      this.dead,
      w.agents.capacity,
    ));
  }

  /** Link l ends at the edge of the network. */
  atEdge(l: number): boolean {
    return (this.net.nodeFlags[this.L.to[l]!]! & NODE_BOUNDARY) !== 0;
  }

  /** Where vehicle i will turn at the end of l, as far as can be told (profile.ts); SINK: it ends there. */
  foresee(w: SimWorld, V: Vehicles, i: number, l: number, from: number, hour: number): number {
    const n = this.routes?.after(V.slot[i]!, l) ?? -1;
    if (n >= 0) return n;
    const slot = V.slot[i]!;
    const on = this.trips?.after(slot, w.agents.id[slot]!, l) ?? -1;
    if (on >= 0) return on;
    const forced = this.freight?.forcedIn ?? 0;
    const m = this.chooseNext(
      this.mind.at(w.agents.id[V.slot[i]!]!, l),
      l,
      hour,
      this.forbidOf(V, i),
      false,
      this.M?.passing[l] ? from : -1,
    );
    if (this.freight) this.freight.forcedIn = forced;
    return m;
  }

  /** The link vehicle i enters (or entered) the junction by, when l lies inside it, else -1. */
  private cameBy(V: Vehicles, i: number, l: number): number {
    const M = this.M;
    if (!M || !M.passing[l]) return -1;
    const at = V.link[i]!;
    return M.passing[at] && V.ent[i]! >= 0 ? V.ent[i]! : at === l ? -1 : at;
  }

  /** Vehicle i follows a route on from link l (scenes.ts). */
  routed(V: Vehicles, i: number, l: number): boolean {
    return this.routes !== null && this.routes.after(V.slot[i]!, l) >= 0;
  }

  /** A link closed by a scene is taken only when there is no other way on (like a dead end). */
  close(l: number, on: boolean): void {
    this.dead[l] = on ? this.dead[l]! | 2 : this.dead[l]! & ~2;
  }

  /** A link with a closed stretch (closed.ts) is taken only when there is no other way on. */
  block(l: number, on: boolean): void {
    this.dead[l] = on ? this.dead[l]! | 4 : this.dead[l]! & ~4;
  }

  /** A link whose every way on is closed (closed.ts) is not driven into either. */
  blockWay(l: number, on: boolean): void {
    this.dead[l] = on ? this.dead[l]! | 8 : this.dead[l]! & ~8;
  }

  /** The access bits vehicle i may not enter now (freight.ts; 0 for most). */
  forbidOf(V: Vehicles, i: number): number {
    return this.freight ? this.freight.forbid(V.kind[i]!, V.slot[i]!) : 0;
  }

  /** Window revision the link list was collected for (the list only changes with the window). */
  private listRev = -1;
  private collect(w: SimWorld): void {
    if (w.window.rev === this.listRev) return;
    this.listRev = w.window.rev;
    this.listN = collectLinks(this.L, w.window.bbox, this.stamp, ++this.gen, this.list);
  }

  /** Per link: density at `densHour` (it changes only when the traffic hour is refreshed). */
  private densHour = NaN;
  private densStamp = new Uint32Array(0);
  private densGen = 0;
  private densVal = new Float32Array(0);
  private density(l: number, hour: number): number {
    if (hour !== this.densHour) {
      this.densHour = hour;
      this.densGen++;
    }
    if (this.densStamp.length !== this.L.n) {
      // (at the start, and when the region grows)
      this.densStamp = new Uint32Array(this.L.n);
      this.densVal = new Float32Array(this.L.n);
    }
    if (this.densStamp[l] !== this.densGen) {
      this.densStamp[l] = this.densGen;
      this.densVal[l] = this.demand.density(l, hour);
    }
    return this.densVal[l]!;
  }

  update(w: SimWorld, V: Vehicles, owner: number, hour: number): void {
    if (!w.window.ready) return;
    this.t += w.dt;
    if (w.jumped) this.seed = JUMP_SEED_TICKS;
    this.collect(w);
    const seeding = (this.seeding = this.seed > 0);
    if (seeding) this.seed--;
    const B = this.balance;
    if (seeding) B.reset();
    V.sort(this.L);
    const L = this.L;
    // a fifth of the window's links a tick, from where the last tick stopped (every link is seen
    // within 5 ticks; scanning all ~10k each tick cost ~1 ms at the budget, M5 part 1); seeding scans all
    const n = this.listN;
    const k0 = n ? this.turn % n : 0;
    const scan = seeding ? n : Math.min(n, Math.max(LINKS_MIN, Math.ceil(n / 5)));
    let j = 0;
    for (; j < scan && V.live < this.budget; j++) {
      const k = k0 + j < n ? k0 + j : k0 + j - n;
      const l = this.list[k]!;
      if (k === 0) B.lap();
      if (!seeding) B.count(w, this.net, L, l, this.density(l, hour));
      const len = L.length[l]!;
      // too short for any vehicle clear of both ends (trySpawn): its tries could only fail
      if (len < MIN_SPAWN_LEN_M) continue;
      if (!seeding && this.shownWhole(w, l)) continue;
      const dens = this.density(l, hour);
      // a link closed by a scene (scenes.ts) gets no new vehicles
      if (this.dead[l]! & 14) continue; // (no spawns on links closed by a scene or a closure)
      for (let lane = carLane0(this.net, L, l); lane < L.lanes[l]!; lane++) {
        const key = L.laneBase[l]! + lane;
        const count = V.laneEnd[key]! - V.laneStart[key]!;
        // stochastic rounding with a fixed per-lane fraction: short streets get a car only sometimes
        const target = Math.floor(dens * len + this.frac(key));
        if (count >= target) {
          if (!seeding && B.crowded(V.live, count, dens * len)) this.thinned += B.relieve(w, V, key);
          continue;
        }
        if (!seeding && B.full(V.live)) continue;
        this.trySpawn(w, V, owner, l, lane, dens, seeding);
      }
      if (this.source[l] && !seeding) this.trySource(w, V, owner, l, hour);
    }
    this.turn = n ? (k0 + j) % n : 0;
    if (V.live > this.budget) this.thin(w, V);
  }

  linkLength(l: number): number {
    return this.L.length[l]!;
  }

  /** Links under the current window (valid until the next update). */
  get links(): Int32Array {
    return this.list;
  }

  get linkCount(): number {
    return this.listN;
  }

  /** Fixed fraction in [0, 1) per lane key. */
  private frac(key: number): number {
    return (Math.imul(key + 1, 2654435761) >>> 8) / 16777216;
  }

  /** A kind for a vehicle appearing on link l: lorries as often as the macro heavy class has them there. */
  private pickKind(w: SimWorld, l: number): number {
    const F = w.flood;
    if (F.washers < WASH_MAX && F.muddy(l >> 1, w.time) && w.rng.next() < WASH_SHARE) {
      F.washers++;
      return KIND.washer;
    }
    const T = this.two;
    return this.mix.pick(
      w.rng.next(),
      this.demand.heavyShare(l),
      T !== null && T.rideable(l),
      T !== null && T.lane[l] === 1,
    );
  }

  /** One vehicle on (l, lane) at a random point in the buffer with room in front and behind; false if none. */
  private trySpawn(
    w: SimWorld,
    V: Vehicles,
    owner: number,
    l: number,
    lane: number,
    dens: number,
    seeding: boolean,
  ): boolean {
    const L = this.L;
    const len = L.length[l]!;
    const spacing = 1 / Math.max(dens, 1e-4);
    for (let t = 0; t < SPAWN_TRIES; t++) {
      const s = w.rng.next() * len;
      // never within a car's room of either end: a vehicle just past the node still has its body on
      // this link (its front on the next one), and roomAt sees only this link (a car was spawned at
      // 11 m/s 1.8 m behind one standing there, user 2026-12-09). Tested first with the shortest
      // vehicle: it is cheap and fails often on short links
      if (s < MIN_LEN_M + IDM.s0 + 2 || len - s < MAX_LEN_M + IDM.s0 + 2) continue;
      // where the lane line is (x, z only: no corner curve, heading or height for the zone test)
      linkXZ(this.net, L, l, s, L.offset0[l]! + lane * LANE_W, this.pt);
      if (
        seeding
          ? w.window.zone(this.pt[0]!, this.pt[2]!) === ZONE_OUTSIDE
          : !w.window.hidden(this.pt[0]!, this.pt[2]!)
      )
        continue;
      const kind = this.pickKind(w, l);
      const vlen = laneLength(kind);
      const room = Math.min(spacing, 30);
      if (s < vlen + IDM.s0 + 2) continue;
      if (!this.roomAt(V, l, lane, s, vlen, room)) continue;
      linkPoint(this.net, L, l, s, L.offset0[l]! + lane * LANE_W, 0, this.pt);
      if (this.transitNear(w, l, this.pt)) continue;
      // no faster than it could stop for a standing vehicle just past the link's end
      const v = Math.min(
        equilibriumSpeed(spacing, vlen, L.speed[l]! * IDM.speed),
        Math.sqrt(2 * IDM.b * (len - s - IDM.s0)),
        TOP_SPEED[kind]!,
      );
      // every seeding spawn dissolves in: the window the sim seeds by can lag the camera after a fly-to, and an
      // unfaded spawn there popped in once its first frame was drawn on the ground (e2e pan test, 2026-12-09)
      const flags = seeding ? FLAG_SOURCE : 0;
      this.spawnAt(w, V, owner, kind, l, lane, s, v, flags);
      this.spawned++;
      return true;
    }
    return false;
  }

  /** A vehicle leaves a garage, courtyard or the network edge out of view (rate-limited). */
  private trySource(w: SimWorld, V: Vehicles, owner: number, l: number, hour: number): void {
    const L = this.L;
    if (this.t - this.lastSource[l]! < SOURCE_EVERY_S || this.dead[l]! & 14) return;
    const a = L.from[l]!;
    // only out of view: a car dissolving in on a street in view was one "popping out of nowhere"
    // (user 2026-12-10); a dead end or the network's edge is a garage or the rest of the city
    if (!w.window.hidden(this.net.nodeX[a]!, this.net.nodeZ[a]!)) return;
    // rate follows the hour's demand on the road it feeds into
    if (w.rng.next() > Math.min(1, this.density(l, hour) * 400)) return;
    this.lastSource[l] = this.t;
    const kind = this.pickKind(w, l);
    const kerb = L.lanes[l]! - 1;
    linkPoint(this.net, L, l, laneLength(kind), L.offset0[l]! + kerb * LANE_W, 0, this.pt);
    if (!w.window.hidden(this.pt[0]!, this.pt[2]!)) return;
    if (!this.roomAt(V, l, kerb, 0, laneLength(kind), 8) || this.transitNear(w, l, this.pt)) return;
    this.spawnAt(w, V, owner, kind, l, kerb, laneLength(kind), 2, FLAG_SOURCE);
    this.sourced++;
  }

  /**
   * A tram, bus or train body near the point in `pt` (on link l's level), or another car's middle
   * within CAR_CLEAR_M: cars were spawned inside trams standing out of view and then rode along
   * inside them, and a car leaving the kerb on the inside of a bend was put on top of the car ahead
   * (roomAt measures along the link's centre line, user 2026-12-09).
   */
  transitNear(w: SimWorld, l: number, pt: Float64Array): boolean {
    const lvl = segLevel(this.net, l, pt[4]!);
    if (w.obstacles.vehicleNear(pt[0]!, pt[2]!, TRANSIT_CLEAR_M, lvl, true)) return true;
    return w.obstacles.vehicleNear(pt[0]!, pt[2]!, CAR_CLEAR_M, lvl, false);
  }

  /** No vehicle within `room` metres of s on this lane (lane arrays sorted by s this tick). */
  roomAt(V: Vehicles, l: number, lane: number, s: number, vlen: number, room: number): boolean {
    const key = this.L.laneBase[l]! + lane;
    const need = Math.max(room, vlen + IDM.s0 + 2);
    for (let r = V.laneStart[key]!; r < V.laneEnd[key]!; r++) {
      const j = V.order[r]!;
      if (V.alive[j] && Math.abs(V.s[j]! - s) < need) return false;
    }
    return true;
  }

  /**
   * Editor: a vehicle of `kind` on the drivable link nearest (x, z) (within 40 m), at the nearest point,
   * in the first car lane of the link's direction whose start lies nearer. False when nothing is near
   * or the lane has no room there (-1; else its index in V).
   */
  spawnNear(w: SimWorld, V: Vehicles, owner: number, kind: number, x: number, z: number): number {
    const net = this.net;
    const L = this.L;
    if (!nearestLink(net, L, x, z, 40, this.pt)) return -1;
    const bl = this.pt[0]!;
    const bs = this.pt[1]!;
    const len = laneLength(kind);
    const s = Math.min(Math.max(bs, len), L.length[bl]!);
    const lane = carLane0(net, L, bl);
    if (V.live >= V.cap || !this.roomAt(V, bl, lane, s, len, len + 2)) return -1;
    // never inside a tram or bus: it would dissolve at once (place.ts)
    linkPoint(net, L, bl, s, L.offset0[bl]! + lane * LANE_W, 0, this.pt);
    const lvl = segLevel(net, bl, this.pt[4]!);
    if (w.obstacles.vehicleNear(this.pt[0]!, this.pt[2]!, TRANSIT_CLEAR_M, lvl, true)) return -1;
    return this.spawnAt(w, V, owner, kind, bl, lane, s, 0, 0);
  }

  /** A vehicle of `kind` on link l, lane, at s and speed v: its index in V, or -1. */
  spawnAt(
    w: SimWorld,
    V: Vehicles,
    owner: number,
    kind: number,
    l: number,
    lane: number,
    s: number,
    v: number,
    flags: number,
  ): number {
    return spawnVehicle(this, w, V, owner, kind, l, lane, s, v, flags);
  }

  /** Over budget: remove vehicles hidden in the buffer (thin.ts). */
  private thin(w: SimWorld, V: Vehicles): void {
    this.thinned += thinHidden(w, V, this.L, this.quota, this.budget);
  }

  stats(): Record<string, number> {
    const f = this.freight;
    return {
      windowLinks: this.listN,
      spawned: this.spawned,
      sourced: this.sourced,
      thinned: this.thinned,
      lorriesBarred: f?.admitted ?? 0,
      lorryPermits: f?.permits ?? 0,
      lorriesForcedIn: f?.forcedIn ?? 0,
      trailers: this.hitches?.attached ?? 0,
      tripGoals: this.trips?.goals ?? 0,
      tripWays: this.trips?.found ?? 0,
      tripWaysFailed: this.trips?.failed ?? 0,
      streetsDriven: this.loops.driven,
      streetsDrivenAgain: this.loops.again,
    };
  }
}
