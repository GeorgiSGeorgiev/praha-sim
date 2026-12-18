// Micro traffic (ARCHITECTURE §7.3): cars near the camera on the real OSM graph. Intelligent Driver
// Model car-following per lane, fixed-time signals, priority to the bigger road at unsignalled
// junctions, turn choice weighted by the macro flows. The LOD window (window.ts) decides where
// vehicles may appear and disappear. Kerb parking (parking.ts) is a source and sink in view: cars pull
// out of and into spaces keeping their agent id.
import { fetchBinary } from '../../data/decode';
import { pragueParts } from '../../core/clock';
import { BAN, Freight } from './freight';
import { Mix } from './mix';
import { Response } from './response';
import { ReplacementBuses } from './replace';
import { Corridor } from './corridor';
import { fetchLogistics, type LogisticsData } from '../data/logistics';
import { laneLength } from '../kinds';
import type { MainToSim } from '../protocol';
import { decodeMacro } from '../data/macro';
import { decodeNetwork, type NetworkData } from '../data/network';
import { editNetwork, roadOnly } from '../data/edit-network';
import type { LineEdit } from '../../edits/lines';
import type { SimSystem, SimWorld } from '../world';
import { Demand } from './demand';
import { buildLinks, LANE_W, linkPoint, type Links } from './links';
import { breakDeadlocks } from './deadlock';
import { Junctions } from './junctions';
import { TurnPath } from './path';
import { Parking } from './parking';
import { Signals } from './signals';
import { senseAhead, Vehicles, collisions } from './vehicles';
import { TrafficWindow } from './window';
import { ClosedLinks } from './closed';
import { placeVehicles, type PlaceCtx } from './place';
import { Stepper, type StepCtx } from './stepper';
import { trafficRows } from './query';
import type { EntryCtx } from './entry';

const SUBSTEP_S = 0.25;
/** The longest IDM step (s) a far, unseen car takes (stepper.ts, place.ts: they step less often). */
const FAR_STEP_MAX_S = 0.46;

export class TrafficSystem implements SimSystem {
  readonly name = 'traffic';
  net: NetworkData | null = null;
  /** The published network; `net` is it with the editor's road edits applied. */
  private base: NetworkData | null = null;
  private roadEdits: readonly LineEdit[] = [];
  links: Links | null = null;
  veh: Vehicles | null = null;
  demand: Demand | null = null;
  parking: Parking | null = null;
  private signals: Signals | null = null;
  private junctions: Junctions | null = null;
  private path: TurnPath | null = null;
  private window: TrafficWindow | null = null;
  private owner = 0;
  /** The world during parkingTick (for the launch callback, which must not be a per-tick closure). */
  private world: SimWorld | null = null;
  private hour = 8;
  /** logistics.json (vehicle mix and delivery hours), null until loaded. */
  logistics: LogisticsData | null = null;
  /** Accidents, lorry stops and the units sent to them (made with the first tick on a network). */
  response: Response | null = null;
  private makeResponse(w: SimWorld): Response {
    const r = new Response(this.net!, this.links!, w.agents.capacity);
    r.setData(this.logistics);
    return r;
  }
  private hourTick = -1000;
  private readonly pt = new Float64Array(5);
  private stepper: Stepper | null = null;
  /** Closed link stretches and cars turning round at them (closed.ts). */
  closed: ClosedLinks | null = null;
  /** Replacement buses for trams and buses stopped by a closure (replace.ts). */
  private replace: ReplacementBuses | null = null;
  /** Vehicles making way for blue lights (corridor.ts). */
  private corridor: Corridor | null = null;
  private sctx: StepCtx | null = null;
  private counters = {
    insideTransit: 0,
    insideFar: 0,
    insideNew: 0,
    insideByTransit: 0,
    insideByCarSensed: 0,
    insideByCarStale: 0,
    farPlaced: 0,
    despawnSink: 0,
    despawnOutside: 0,
    stuck: 0,
    stuckVisible: 0,
    deadlocks: 0,
    spawnedByEditor: 0,
    rebuilds: 0,
  };
  /** remove() bound once (the deadlock check calls it; no closure per tick). */
  private w: SimWorld | null = null;
  private readonly removeFn = (i: number, fade: boolean): void => {
    if (this.w) this.remove(this.w, i, fade);
  };

  /** Barred lorries (query 'lorries'): [slot, kind, link, access bits, permit, keep, hold]. */
  lorries(): unknown {
    const V = this.veh;
    const F = this.window?.freight;
    if (!V || !F) return null;
    const out: number[][] = [];
    for (let i = 0; i < V.n; i++)
      if (V.alive[i] && BAN[V.kind[i]!])
        out.push([
          V.slot[i]!,
          V.kind[i]!,
          V.link[i]!,
          this.net?.access?.[V.link[i]! >> 1] ?? -1,
          F.permit[V.slot[i]!]!,
          V.keep[i]!,
          V.hold[i]!,
        ]);
    return out;
  }

  /** Open scenes (query 'scenes'): scenes.ts rows. */
  scenes(): unknown {
    return this.response?.scenes.rows() ?? null;
  }

  query(w: SimWorld): unknown {
    return this.veh && this.links && this.junctions
      ? trafficRows(w, this.veh, this.links, this.junctions)
      : null;
  }

  /** Tools (query 'link:<id>'): a link's edge, ends, class and the links leaving its end node. */
  linkInfo(l: number): unknown {
    const L = this.links;
    const net = this.net;
    if (!L || !net || l < 0 || l >= L.n) return null;
    const end = (m: number) => ({
      link: m,
      edge: m >> 1,
      valid: L.valid[m],
      cls: L.cls[m],
      lanes: L.lanes[m],
      offset0: L.offset0[m],
      len: Math.round(L.length[m]! * 10) / 10,
      from: [Math.round(net.nodeX[L.from[m]!]!), Math.round(net.nodeZ[L.from[m]!]!)],
      to: [Math.round(net.nodeX[L.to[m]!]!), Math.round(net.nodeZ[L.to[m]!]!)],
      toFlags: net.nodeFlags[L.to[m]!],
    });
    const b = L.to[l]!;
    const out = [];
    for (let k = L.outStart[b]!; k < L.outStart[b + 1]!; k++) out.push(end(L.outList[k]!));
    const into = [];
    for (let k = L.inStart[b]!; k < L.inStart[b + 1]!; k++) into.push(end(L.inList[k]!));
    // its line over the first and last 16 m: [s, x, z, heading]
    const pts: number[][] = [];
    const pt = new Float64Array(5);
    const len = L.length[l]!;
    for (const s of [0, 2, 4, 6, 8, 12, 16, len - 16, len - 12, len - 8, len - 6, len - 4, len - 2, len]) {
      if (s < 0 || s > len) continue;
      linkPoint(net, L, l, s, 0, 0, pt);
      pts.push([s, pt[0]!, pt[2]!, pt[3]!].map((v) => Math.round(v * 100) / 100));
    }
    return { ...end(l), out, into, edgeFlags: net.edgeFlags[l >> 1], pts };
  }

  /**
   * Tools (query 'links-near:x,z,r'): links with an end node within r m, valid or not, as
   * [link, valid, node, from, to, edge flags, access, lanes].
   */
  linksNear(x: number, z: number, r: number): unknown {
    const L = this.links;
    const net = this.net;
    if (!L || !net) return null;
    const out: number[][] = [];
    for (let l = 0; l < L.n; l++) {
      for (const nd of [net.edgeFrom[l >> 1]!, net.edgeTo[l >> 1]!])
        if (Math.hypot(net.nodeX[nd]! - x, net.nodeZ[nd]! - z) < r) {
          out.push([
            l,
            L.valid[l]!,
            nd,
            L.from[l]!,
            L.to[l]!,
            net.edgeFlags[l >> 1]!,
            net.access?.[l >> 1] ?? -1,
            L.lanes[l]!,
          ]);
          break;
        }
    }
    return out;
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t === 'accident' && this.veh && this.window && this.stepper) {
      this.response ??= this.makeResponse(w);
      this.response.crashNear(w, this.veh, this.window, this.stepper.t, cmd.x, cmd.z);
    } else if (cmd.t === 'spawn' && this.veh && this.window) {
      const i = this.window.spawnNear(w, this.veh, this.owner, cmd.kind, cmd.x, cmd.z);
      if (i >= 0) {
        this.counters.spawnedByEditor++;
        // tests: a lorry with no permit (a truck-zone violation if it stands in a zone)
        if (cmd.violate) this.window.freight!.permit[this.veh.slot[i]!] = 0;
      }
    } else if (cmd.t === 'edits') {
      const prev = JSON.stringify(roadOnly(this.roadEdits));
      this.roadEdits = cmd.lines;
      // tracks drawn or cut leave the car network as it is
      if (this.base && JSON.stringify(roadOnly(cmd.lines)) !== prev) this.rebuild(w);
    }
  }

  /** The road edits changed: every car is removed and the network, junctions and signals are rebuilt. */
  private rebuild(w: SimWorld): void {
    const V = this.veh;
    if (V) for (let i = 0; i < V.n; i++) if (V.alive[i]) this.remove(w, i, true);
    this.parking?.clear(w);
    const macro = this.demand?.macro ?? null;
    this.setNetwork(editNetwork(this.base!, this.roadEdits), w.budget.vehicles, w.budget.parked ?? 0);
    this.demand!.macro = macro;
    w.signals = null;
    w.netRev++;
    this.counters.rebuilds++;
  }

  async init(w: SimWorld, owner: number): Promise<void> {
    this.owner = owner;
    if (!w.data.network) return;
    try {
      this.base = decodeNetwork(await fetchBinary(w.data.network));
      this.setNetwork(editNetwork(this.base, this.roadEdits), w.budget.vehicles, w.budget.parked ?? 0);
    } catch (err) {
      console.warn('network data not loaded', err);
    }
    if (w.data.macro && this.base) {
      try {
        this.demand!.macro = decodeMacro(await fetchBinary(w.data.macro), 2 * this.base.edgeFrom.length);
      } catch (err) {
        console.warn('macro flows not loaded (class profile used)', err);
      }
    }
    if (w.data.logistics) {
      try {
        this.logistics = await fetchLogistics(w.data.logistics);
        if (this.window) this.window.mix = new Mix(this.logistics);
        this.response?.setData(this.logistics);
        this.hourTick = -1000;
      } catch (err) {
        console.warn('logistics data not loaded (default mix)', err);
      }
    }
  }

  setNetwork(net: NetworkData, budget: number, parked = 0): void {
    const links = buildLinks(net);
    this.net = net;
    this.links = links;
    this.veh = new Vehicles(budget, links.laneKeys);
    this.demand = new Demand(links);
    if (net.origin) {
      // edited network: split road pieces keep their road's macro flows
      const src = new Int32Array(links.n);
      for (let l = 0; l < links.n; l++) {
        const o = net.origin[l >> 1]!;
        src[l] = o >= 0 ? 2 * o + (l & 1) : -1;
      }
      this.demand.src = src;
    }
    this.junctions = new Junctions(net, links);
    this.signals = new Signals(net, links, this.junctions);
    this.path = new TurnPath(net, links, this.junctions);
    this.window = new TrafficWindow(net, links, this.demand, budget);
    this.window.mix = new Mix(this.logistics);
    this.response = null;
    this.parking = parked > 0 ? new Parking(net, links, parked, null) : null;
    // agent time carries over a rebuild (the signal cycles go on)
    const t = this.stepper?.t ?? 0;
    this.stepper = new Stepper(net, links);
    this.stepper.t = t;
    this.closed = new ClosedLinks(net, links, this.veh.cap);
    this.replace = new ReplacementBuses(net, links);
    this.corridor = new Corridor(net, links);
    this.sctx = null;
  }

  tick(w: SimWorld, dt: number): void {
    const net = this.net;
    const L = this.links;
    const V = this.veh;
    if (!net || !L || !V || !this.window) return;
    if (w.tick - this.hourTick >= 50) {
      const pp = pragueParts(w.time);
      this.hour = pp.hours;
      this.window.freight ??= new Freight(w.agents.capacity);
      this.window.freight.setTime(pp.year, pp.month, pp.day, pp.hours);
      this.window.mix.setTime(pp.year, pp.month, pp.day, pp.hours);
      this.hourTick = w.tick;
    }
    let t0 = performance.now();
    this.w = w;
    if (dt > 0) {
      senseAhead(w, this.veh!);
      this.counters.deadlocks += breakDeadlocks(w, this.veh!, this.removeFn);
    }
    t0 = this.lap(0, t0);
    if (dt > 0) {
      const steps = Math.max(1, Math.ceil(dt / SUBSTEP_S));
      const h = dt / steps;
      // far cars step every farRate-th tick: as rarely as keeps their IDM step ≤ FAR_STEP_MAX_S
      V.farRate = h * 4 <= FAR_STEP_MAX_S ? 4 : h * 2 <= FAR_STEP_MAX_S ? 2 : 1;
      const c = this.stepCtx();
      this.closed!.sync(w, V, this.window);
      this.corridor!.tick(w, V, this.response?.scenes.routes ?? null);
      for (let k = 0; k < steps; k++) this.stepper!.step(c, w, h);
      this.closed!.tick(w, V, this.window, this.parking, this.stepper!.t, this.removeFn);
      this.signals!.t = this.stepper!.t;
      w.signals = this.signals;
    }
    t0 = this.lap(1, t0);
    this.place(w);
    t0 = this.lap(2, t0);
    this.window.update(w, V, this.owner, this.hour);
    t0 = this.lap(3, t0);
    if (this.parking) this.parkingTick(w, dt);
    this.response ??= this.makeResponse(w);
    this.response.router.shut = this.window.dead;
    this.response.tick(w, V, this.window, this.owner, this.stepper!.t, dt);
    const R = this.response;
    this.replace!.tick(w, V, this.window, this.owner, R.router, R.scenes.routes, this.closed!, this.removeFn);
    this.lap(4, t0);
  }

  /** Smoothed ms per tick phase (sense, step, place, window, parking), for profiling in stats. */
  private readonly prof = new Float64Array(5);
  private lap(k: number, t0: number): number {
    const t = performance.now();
    this.prof[k] = this.prof[k]! * 0.9 + (t - t0) * 0.1;
    return t;
  }

  /** Releases reservations of removed cars, fills and drops parked cars, and lets cars pull out. */
  private parkingTick(w: SimWorld, dt: number): void {
    const P = this.parking!;
    const V = this.veh!;
    const win = this.window!;
    this.world = w;
    P.t = this.stepper!.t;
    for (let k = 0; k < V.cancelledN; k++) P.release(V.cancelled[k]!);
    V.cancelledN = 0;
    if (!w.window.ready) return;
    if (win.seeding || w.tick % 5 === 0) {
      P.fill(w, this.owner, win.links, win.linkCount, this.hour, win.seeding);
      P.drop(w);
    }
    if (dt > 0) {
      // the window sorted after this tick's moves; only its spawns since need a new order
      if (V.added) V.sort(this.links!);
      P.depart(w, this.hour, dt, this.launch);
    }
  }

  /** A parked car in space k on link l pulls out into the kerb lane (same agent), if there is room. */
  private readonly launch = (k: number, l: number, slot: number): boolean => {
    const L = this.links!;
    const V = this.veh!;
    const P = this.parking!;
    const kind = P.spKind[k]!;
    const len = laneLength(kind);
    const lane = L.lanes[l]! - 1;
    const s = P.spS[k]! + len / 2;
    if (V.live >= V.cap || !this.window!.roomAt(V, l, lane, s, len, 10)) return false;
    linkPoint(this.net!, L, l, s, L.offset0[l]! + lane * LANE_W, 0, this.pt);
    if (this.window!.transitNear(this.world!, l, this.pt)) return false;
    const i = V.add();
    V.slot[i] = slot;
    V.kind[i] = kind;
    V.link[i] = l;
    V.lane[i] = lane;
    V.s[i] = s;
    V.v[i] = 0;
    V.len[i] = len;
    const w = this.world!;
    V.v0f[i] = 0.85 + w.rng.next() * 0.3;
    V.lat[i] = P.kerbLat(l);
    V.heading[i] = w.agents.pos[slot * 4 + 3]!;
    return true;
  };

  remove(w: SimWorld, i: number, fade: boolean): void {
    const V = this.veh!;
    const slot = V.slot[i]!;
    if (slot >= 0) {
      w.agents.despawn(slot, fade);
      // a route left on the slot would steer the next vehicle given it
      this.response?.scenes.routes.set(slot, null);
    }
    this.closed?.forget(i);
    V.remove(i);
  }

  /** Agent positions from link, lane and s; vehicles left outside the window are dropped. */
  private place(w: SimWorld): void {
    placeVehicles(this.placeCtx(), w);
  }

  private ctx: PlaceCtx | null = null;
  private ectxV: EntryCtx | null = null;
  private ectx(): EntryCtx {
    if (!this.ectxV || this.ectxV.net !== this.net || this.ectxV.V !== this.veh)
      this.ectxV = {
        net: this.net!,
        L: this.links!,
        V: this.veh!,
        J: this.junctions!,
        win: this.window!,
        hour: 8,
      };
    this.ectxV.hour = this.hour;
    return this.ectxV;
  }

  private stepCtx(): StepCtx {
    if (!this.sctx || this.sctx.V !== this.veh)
      this.sctx = {
        net: this.net!,
        L: this.links!,
        V: this.veh!,
        sig: this.signals!,
        J: this.junctions!,
        win: this.window!,
        parking: this.parking,
        closed: this.closed!,
        entry: this.ectx(),
        counters: this.counters,
        remove: this.removeW,
      };
    this.sctx.entry = this.ectx();
    return this.sctx;
  }

  private placeCtx(): PlaceCtx {
    if (!this.ctx || this.ctx.net !== this.net || this.ctx.veh !== this.veh)
      this.ctx = {
        net: this.net!,
        veh: this.veh!,
        path: this.path!,
        parking: this.parking,
        win: this.window!,
        closed: this.closed!,
        pt: this.pt,
        counters: this.counters,
        remove: this.removeW,
      };
    return this.ctx;
  }

  private readonly removeW = (w: SimWorld, i: number, fade: boolean): void => this.remove(w, i, fade);

  stats(): Record<string, number> {
    let far = 0;
    const V = this.veh;
    if (V) for (let i = 0; i < V.n; i++) far += V.alive[i]! & V.far[i]!;
    return {
      vehicles: V?.live ?? 0,
      far,
      collisions: collisions.n,
      msSense: this.prof[0]!,
      msStep: this.prof[1]!,
      msPlace: this.prof[2]!,
      msWindow: this.prof[3]!,
      msParking: this.prof[4]!,
      macro: this.demand?.macro ? 1 : 0,
      edges: this.net?.edgeFrom.length ?? 0,
      links: this.links ? this.links.outList.length : 0,
      ...this.counters,
      ...(this.window?.stats() ?? {}),
      ...(this.parking?.stats() ?? {}),
      ...(this.response?.stats() ?? {}),
      uturns: this.closed?.uturns ?? 0,
      wavedBack: this.closed?.wavedBack ?? 0,
      blueLights: this.corridor?.blues ?? 0,
      makingWay: this.corridor?.marked ?? 0,
      busesSpawned: this.replace?.spawned ?? 0,
      busesArrived: this.replace?.arrived ?? 0,
      busesDropped: this.replace?.dropped ?? 0,
      closedLinks: this.closed?.closedLinks ?? 0,
    };
  }
}
