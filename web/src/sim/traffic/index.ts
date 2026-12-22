// Micro traffic (ARCHITECTURE §7.3): cars near the camera on the real OSM graph. Intelligent Driver
// Model car-following per lane, fixed-time signals, priority to the bigger road at unsignalled
// junctions, turn choice weighted by the macro flows. The LOD window (window.ts) decides where
// vehicles may appear and disappear. Kerb parking (parking.ts) is a source and sink in view: cars pull
// out of and into spaces keeping their agent id.
import { fetchBinary } from '../../data/decode';
import { pragueParts } from '../../core/clock';
import { Freight } from './freight';
import { Mix } from './mix';
import { Response } from './response';
import { ReplacementBuses } from './replace';
import { Corridor } from './corridor';
import { fetchLogistics, type LogisticsData } from '../data/logistics';
import type { MainToSim } from '../protocol';
import { decodeMacro } from '../data/macro';
import { decodeNetwork, type NetworkData } from '../data/network';
import { editNetwork, roadOnly } from '../data/edit-network';
import type { LineEdit } from '../../edits/lines';
import type { SimSystem, SimWorld } from '../world';
import { Demand } from './demand';
import { buildLinks, type Links } from './links';
import { breakDeadlocks } from './deadlock';
import { Junctions } from './junctions';
import { TurnPath } from './path';
import { Parking } from './parking';
import { Signals } from './signals';
import { Vehicles } from './vehicles';
import { collisions, senseAhead } from './sense';
import { sceneRows, unitRows } from './scene-report';
import { TrafficWindow } from './window';
import { ClosedLinks } from './closed';
import { FloodedRoads } from './flooded';
import { placeVehicles, type PlaceCtx } from './place';
import { Stepper, type StepCtx } from './stepper';
import { arrowMarks } from './arrow-marks';
import { linkInfo, linksNear, lorryRows, nearestRoadFn, trafficRows } from './query';
import type { EntryCtx } from './entry';
import { ZONE_VISIBLE } from '../lod-window';
import type { TransitData } from '../data/transit';
import type { PedData } from '../data/peds';
import { Movements } from './movements';
import { besideTrack, keepTracksClear, keepZebrasClear, nearTrack, trackIndex } from './keep-clear';
import { blinkers } from './blink';
import { ParkedFlood } from './parked-flood';
import { pullOut } from './pull-out';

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
  /** The transit data, once loaded (registry): stop lines move back before tram tracks (keep-clear.ts). */
  transitData: () => TransitData | null = () => null;
  private keptClear = false;
  /** The walkways, once loaded (registry): stop lines lie before the zebras (keep-clear.ts). */
  pedData: () => PedData | null = () => null;
  private zebrasClear = false;
  private parkedFlood: ParkedFlood | null = null;
  /** Junction data (stop lines) for the signal heads (lights.ts). */
  get junctionData(): Junctions | null {
    return this.junctions;
  }
  /** Lane arrows and the movements through each junction (movements.ts). */
  moves: Movements | null = null;
  path: TurnPath | null = null;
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
    r.scenes.makeRoom = this.evictHidden;
    r.scenes.drop = this.removeFn;
    return r;
  }
  private hourTick = -1000;
  private readonly pt = new Float64Array(5);
  private stepper: Stepper | null = null;
  /** Closed link stretches and cars turning round at them (closed.ts). */
  closed: ClosedLinks | null = null;
  /** The street point nearest a spot (world.nearestRoad). */
  private nearestRoad: SimWorld['nearestRoad'] = null;
  /** Roads under the flood, closed while it lasts (flooded.ts). */
  flooded: FloodedRoads | null = null;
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
    courtesy: 0,
    despawnOutside: 0,
    stuck: 0,
    stuckVisible: 0,
    goneInView: 0,
    keepClear: 0,
    /** Stop lines moved back before a zebra (keep-clear.ts). */
    zebraLines: 0,
    offTrack: 0,
    deadlocks: 0,
    spawnedByEditor: 0,
    rebuilds: 0,
  };
  /** remove() bound once (the deadlock check calls it; no closure per tick). */
  private w: SimWorld | null = null;
  private readonly removeFn = (i: number, fade: boolean): void => {
    if (this.w) this.remove(this.w, i, fade);
  };

  /** Barred lorries (query 'lorries'): query.ts lorryRows. */
  lorries(): unknown {
    const F = this.window?.freight;
    return this.veh && F && this.net ? lorryRows(this.net, this.veh, F) : null;
  }

  /** Units of the open calls (query 'units'): scene-report.ts, and the clock. */
  units(): unknown {
    return this.veh && { t: this.stepper?.t, rows: unitRows(this.response?.scenes.list ?? [], this.veh) };
  }

  /** Open scenes (query 'scenes'): scenes.ts rows. */
  scenes(): unknown {
    return this.response ? sceneRows(this.response.scenes.list) : null;
  }

  query(w: SimWorld): unknown {
    return this.veh && this.links && this.junctions
      ? trafficRows(w, this.veh, this.links, this.junctions)
      : null;
  }

  /** The arrows painted in the lanes (query 'lane-arrows', render/roads/lane-arrows.ts). */
  laneArrows(): unknown {
    return this.links && this.net && this.junctions && this.moves
      ? arrowMarks(this.net, this.links, this.junctions, this.moves)
      : null;
  }

  /** Tools (query 'link:<id>'): query.ts linkInfo. */
  linkInfo(l: number): unknown {
    return this.links && this.net ? linkInfo(this.net, this.links, l) : null;
  }

  /** Tools (query 'links-near:x,z,r'): query.ts linksNear. */
  linksNear(x: number, z: number, r: number): unknown {
    return this.links && this.net ? linksNear(this.net, this.links, x, z, r) : null;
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
        w.flood.metro = this.logistics.emergency.metro ?? [];
        w.flood.rev++;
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
    this.moves = new Movements(net, links, this.junctions);
    this.signals = new Signals(net, links, this.junctions, this.moves);
    this.nearestRoad = nearestRoadFn(net, links);
    this.path = new TurnPath(net, links, this.junctions);
    this.window = new TrafficWindow(net, links, this.demand, budget, this.junctions, this.moves);
    this.window.mix = new Mix(this.logistics);
    this.response = null;
    this.parking = parked > 0 ? new Parking(net, links, parked, null) : null;
    this.parkedFlood = this.parking ? new ParkedFlood(links, this.parking) : null;
    if (this.parking && this.parkedFlood) this.parking.noFill = this.parkedFlood.wet;
    // agent time carries over a rebuild (the signal cycles go on)
    const t = this.stepper?.t ?? 0;
    this.stepper = new Stepper(net, links);
    this.stepper.t = t;
    this.closed = new ClosedLinks(net, links, this.veh.cap);
    this.flooded = new FloodedRoads(net, links);
    this.replace = new ReplacementBuses(net, links);
    this.corridor = new Corridor(net, links, this.veh.cap);
    this.sctx = null;
    this.keptClear = false;
    this.zebrasClear = false;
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
    // events need the signals and the streets while the clock is paused too (an outage started paused)
    w.signals = this.signals;
    w.nearestRoad = this.nearestRoad;
    if (!this.keptClear && this.junctions) {
      const d = this.transitData();
      if (d) {
        const grid = trackIndex(d);
        this.counters.keepClear = keepTracksClear(net, L, this.junctions, d, grid);
        this.counters.offTrack = this.parking?.avoidTracks(w, (x, z, r) => nearTrack(d, grid, x, z, r)) ?? 0;
        this.signals!.nearTrack = (x, z, r) => nearTrack(d, grid, x, z, r);
        this.signals!.besideTrack = (x, z, h, r, out) => besideTrack(d, grid, x, z, h, r, out);
        this.signals!.groundRev++;
        this.keptClear = true;
      }
    }
    if (!this.zebrasClear && this.junctions) {
      const p = this.pedData();
      if (p) {
        this.counters.zebraLines = keepZebrasClear(net, L, this.junctions, this.signals!, p);
        this.zebrasClear = true;
      }
    }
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
      this.flooded!.sync(w, this.stepper!.t);
      this.closed!.sync(w, V, this.window);
      this.corridor!.tick(w, V, this.response?.scenes.routes ?? null);
      for (let k = 0; k < steps; k++) this.stepper!.step(c, w, h);
      this.closed!.tick(w, V, this.window, this.parking, this.stepper!.t, this.removeFn);
      this.signals!.t = this.stepper!.t;
    }
    if (dt > 0 && this.junctions) blinkers(w, V, L, this.junctions, this.closed);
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
      this.parkedFlood?.tick(w, P, this.stepper!.t, this.launch);
    }
  }

  /** A parked car in space k on link l pulls out into the kerb lane (pull-out.ts). */
  private readonly launch = (k: number, l: number, slot: number): boolean =>
    pullOut(this.world!, this.net!, this.links!, this.veh!, this.parking!, this.window!, this.pt, k, l, slot);

  /** Removes one ordinary vehicle out of view (not on a call, not kept), for a unit; false if none. */
  private readonly evictHidden = (w: SimWorld): boolean => {
    const V = this.veh!;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || V.blue[i] || V.keep[i]) continue;
      const slot = V.slot[i]!;
      if (slot < 0 || !w.window.hidden(w.agents.pos[slot * 4]!, w.agents.pos[slot * 4 + 2]!)) continue;
      this.remove(w, i, false);
      return true;
    }
    return false;
  };

  remove(w: SimWorld, i: number, fade: boolean): void {
    const V = this.veh!;
    const slot = V.slot[i]!;
    if (slot >= 0) {
      // watchability (anomalies.ts): a vehicle dissolving where people can see it
      if (fade && w.window.zone(w.agents.pos[slot * 4]!, w.agents.pos[slot * 4 + 2]!) === ZONE_VISIBLE)
        this.counters.goneInView++;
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
        M: this.moves!,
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
        M: this.moves!,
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
      floodLeft: this.parkedFlood?.left ?? 0,
      floodDamaged: this.parkedFlood?.damaged ?? 0,
      floodTowed: this.parkedFlood?.towed ?? 0,
      behindUnitTurns: this.closed?.behindUnits ?? 0,
      wavedBack: this.closed?.wavedBack ?? 0,
      blueLights: this.corridor?.blues ?? 0,
      makingWay: this.corridor?.marked ?? 0,
      overtakes: (this.corridor?.over.onTracks ?? 0) + (this.corridor?.over.oncoming ?? 0),
      overtakesOncoming: this.corridor?.over.oncoming ?? 0,
      overtakesAborted: this.corridor?.over.aborted ?? 0,
      madeWay: this.corridor?.began ?? 0,
      busesSpawned: this.replace?.spawned ?? 0,
      busesArrived: this.replace?.arrived ?? 0,
      busesDropped: this.replace?.dropped ?? 0,
      closedLinks: this.closed?.closedLinks ?? 0,
      floodedRoads: this.flooded?.edges ?? 0,
    };
  }
}
