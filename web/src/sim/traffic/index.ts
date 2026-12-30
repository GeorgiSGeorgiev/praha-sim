// Micro traffic (ARCHITECTURE §7.3): cars near the camera on the real OSM graph. Intelligent Driver
// Model car-following per lane, fixed-time signals, priority to the bigger road at unsignalled
// junctions, turn choice weighted by the macro flows. The LOD window (window.ts) decides where
// vehicles may appear and disappear. Kerb parking (parking.ts) is a source and sink in view: cars pull
// out of and into spaces keeping their agent id.
import type { LineEdit } from '../../edits/lines';
import { fetchJson } from '../../data/decode';
import { pragueParts } from '../../core/clock';
import { Freight } from './freight';
import { Mix } from './mix';
import { TwoWheel, TwoWheelMix } from './two-wheel';
import { type CyclingData, fetchCycling } from '../data/cycling';
import { ReplacementBuses } from './replace';
import { Corridor } from './corridor';
import { fetchLogistics } from '../data/logistics';
import type { Scene } from './scene-types';
import type { MainToSim } from '../protocol';
import type { NetworkData } from '../data/network';
import { editNetwork, roadOnly } from '../data/edit-network';
import type { SimSystem, SimWorld } from '../world';
import { Demand, type MacroFlows } from './demand';
import { ProjectFlows, type ProjectFlowsFile } from './project-flows';
import { buildLinks } from './links';
import { Jams } from './jams';
import { Trail } from './trail';
import { Junctions } from './junctions';
import { TurnPath } from './path';
import { KerbThings } from './kerb-clear';
import { KerbPark } from './kerb-park';
import { clearLanes, clearZebras } from './lane-parked';
import { BUS_CLEAR_M, Parking } from './parking';
import { Signals } from './signals';
import { Vehicles } from './vehicles';
import { senseAhead } from './sense';
import { TrafficWindow } from './window';
import { ClosedLinks } from './closed';
import { OtherWay } from './other-way';
import { FloodedRoads } from './flooded';
import { BarrierGates } from './gates';
import { placeVehicles } from './place';
import { Stepper } from './stepper';
import { Stuck } from './stuck';
import { laneAgainst } from './lane-beside';
import { nearestRoadFn } from './query';
import { ZONE_VISIBLE } from '../lod-window';
import { Movements } from './movements';
import { ExitRoom } from './exit-room';
import { TrackCrossings } from './track-crossings';
import { roomBesideTracks, roomBetweenHalves } from './track-room';
import { roomBetweenHouses } from './house-room';
import { cornersOf, turnsPastHouses } from './house-turns';
import { besideTrack, keepTracksClear, keepZebrasClear, nearTrack, trackIndex } from './keep-clear';
import { blinkers } from './blink';
import { ParkedFlood } from './parked-flood';
import { pullOut } from './pull-out';

import { TrafficState } from './state';

const SUBSTEP_S = 0.25;
/** The police lead nobody this near a rail, or a stop (m). */
const OFF_RAILS_M = 2.6;
const STOP_CLEAR_M = 14;
/** The longest IDM step (s) a far, unseen car takes (stepper.ts, place.ts: they step less often). */
const FAR_STEP_MAX_S = 0.46;

export class TrafficSystem extends TrafficState implements SimSystem {
  readonly name = 'traffic';
  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t === 'accident' && this.veh && this.window && this.stepper) {
      this.response ??= this.makeResponse(w);
      this.response.crashNear(w, this.veh, cmd.x, cmd.z);
    } else if (cmd.t === 'spawn' && this.veh && this.window) {
      const i = this.window.spawnNear(w, this.veh, this.owner, cmd.kind, cmd.x, cmd.z);
      if (i >= 0) {
        this.counters.spawnedByEditor++;
        // tests: a lorry with no permit (a truck-zone violation if it stands in a zone)
        if (cmd.violate) this.window.freight!.permit[this.veh.slot[i]!] = 0;
      }
    } else if (cmd.t === 'projects') {
      this.finished = cmd.done;
      this.projectFlows?.apply(cmd.done);
    } else if (cmd.t === 'edits') {
      const prev = JSON.stringify(roadOnly(this.roadEdits));
      this.roadEdits = cmd.lines;
      // tracks drawn or cut leave the car network as it is
      if (this.base && JSON.stringify(roadOnly(cmd.lines)) !== prev) this.rebuild(w);
    }
  }

  /** The tracks' and crossings' room is worked out (the first ticks after a new network). */
  laidOut(): boolean {
    return !this.net || this.keptClear || !this.transitData();
  }

  regrow(w: SimWorld): () => void {
    return () => this.gates?.again(w);
  }

  /** The streets the player has drawn or taken away. */
  get drawn(): readonly LineEdit[] | null {
    return roadOnly(this.roadEdits).length ? this.roadEdits : null;
  }

  /** The published streets with their macro flows, finished projects laid over them (sim/mood/). */
  get flows(): { net: NetworkData; macro: MacroFlows } | null {
    const macro = this.demand?.macro;
    return this.base && macro ? { net: this.base, macro } : null;
  }

  get fleet(): Vehicles | null {
    return this.veh;
  }

  /** Crashes, stops by the police and calls going on now. */
  get sceneList(): readonly Scene[] {
    return this.response?.scenes.list ?? [];
  }

  /** Construction projects finished in the game (M8) and what they change in the macro flows. */
  private finished: string[] = [];
  private projectFlows: ProjectFlows | null = null;

  /** The road edits changed: every car is removed and the network, junctions and signals are rebuilt. */
  private rebuild(w: SimWorld): void {
    const V = this.veh;
    if (V) for (let i = 0; i < V.n; i++) if (V.alive[i]) this.remove(w, i, true);
    this.parking?.clear(w);
    const macro = this.demand?.macro ?? null;
    this.setNetwork(editNetwork(this.base!, this.roadEdits), w.budget.vehicles, w.budget.parked ?? 0);
    this.window!.tripsOf(w); // (the region may grow before the next tick: its tables must be there)
    this.demand!.macro = macro;
    w.signals = null;
    w.netRev++;
    this.counters.rebuilds++;
  }

  async init(w: SimWorld, owner: number): Promise<void> {
    this.owner = owner;
    try {
      const kerbs = await w.source.kerbs();
      if (kerbs) this.kerbThings = new KerbThings(kerbs);
    } catch (err) {
      console.warn('kerbs not loaded', err);
    }
    try {
      this.base = await w.source.network();
      if (!this.base) return;
      this.setNetwork(editNetwork(this.base, this.roadEdits), w.budget.vehicles, w.budget.parked ?? 0);
      this.window!.tripsOf(w); // (as in rebuild: a city opened with the clock standing grows before its first tick)
      w.laneAgainst = this.laneAgainst; // (the bus lines are settled in the first tick)
    } catch (err) {
      console.warn('network data not loaded', err);
    }
    if (this.base) {
      try {
        this.demand!.macro = await w.source.macro(2 * this.base.edgeFrom.length);
      } catch (err) {
        console.warn('macro flows not loaded (class profile used)', err);
      }
    }
    const macro = this.demand?.macro;
    if (w.data.projectFlows && macro) {
      try {
        const file = await fetchJson<ProjectFlowsFile>(w.data.projectFlows);
        this.projectFlows = new ProjectFlows(macro, await w.source.projectFlows(file));
        this.projectFlows.apply(this.finished);
      } catch (err) {
        console.warn('project flows not loaded (finished projects change no traffic)', err);
      }
    }
    if (w.data.logistics) {
      try {
        this.logistics = await fetchLogistics(w.data.logistics);
        if (this.window) this.window.mix = new Mix(this.logistics);
        this.setCycling(this.cycling);
        this.response?.setData(this.logistics);
        w.flood.metro = this.logistics.emergency.metro ?? [];
        w.flood.rev++;
        this.hourTick = -1000;
      } catch (err) {
        console.warn('logistics data not loaded (default mix)', err);
      }
    }
    if (w.data.cycling) {
      try {
        this.setCycling((w.cycling = await w.source.cycling(await fetchCycling(w.data.cycling))));
      } catch (err) {
        console.warn('cycling data not loaded (no two-wheelers)', err);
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
    this.nearestRoad = nearestRoadFn(net, links);
    this.laneAgainst = (x, z, h) => laneAgainst(net, links, x, z, h);
    this.path = new TurnPath(net, links, this.junctions);
    this.counters.halfRoom = roomBetweenHalves(net, links, this.path);
    this.counters.houseRoom = roomBetweenHouses(net, links, this.path);
    this.signals = new Signals(net, links, this.junctions, this.moves, this.path);
    this.window = new TrafficWindow(net, links, this.demand, budget, this.junctions, this.moves);
    this.window.mix = new Mix(this.logistics);
    this.setCycling(this.cycling);
    this.response = null;
    this.parking = parked > 0 ? new Parking(net, links, parked, null) : null;
    const things = this.kerbThings;
    if (this.parking && things)
      this.counters.offKerb = this.parking.takeOut(null, (x, z, h) => things.hits(x, z, h));
    if (this.parking) this.counters.offLane = clearLanes(net, links, this.parking);
    this.parkedFlood = this.parking ? new ParkedFlood(links, this.parking) : null;
    if (this.parking && this.parkedFlood) this.parking.noFill = this.parkedFlood.noFill;
    // agent time carries over a rebuild (the signal cycles go on)
    const t = this.stepper?.t ?? 0;
    this.stepper = new Stepper(net, links);
    this.stepper.t = t;
    this.closed = new ClosedLinks(net, links, this.veh.cap, this.junctions);
    this.otherWay = new OtherWay(net, links, this.junctions, this.window!.dead, this.veh.cap);
    this.stuck = new Stuck(this.veh.cap);
    this.inside = new Float32Array(this.veh.cap);
    this.flooded = new FloodedRoads(net, links);
    this.gates = new BarrierGates(net, links);
    this.replace = new ReplacementBuses(net, links);
    this.corridor = new Corridor(net, links, this.veh.cap, this.closed);
    this.closed!.ways = this.corridor.ways;
    this.corridor.ways.path = this.path;
    this.corridor.ways.parking = this.parking;
    this.sctx = null;
    this.trail = new Trail(this.veh.cap);
    const [ow, V] = [this.otherWay, this.veh];
    this.tracks = null;
    this.exits = null;
    this.jams = new Jams(
      this.stepCtx(),
      this.path,
      this.trail,
      () => this.w!,
      (i, take) => ow.take(this.w!, V, i, !take),
      (x, z, h) => this.kerbThings?.hits(x, z, h) ?? false,
      (x, z, r) => this.signals?.nearTrack?.(x, z, r) ?? false,
    );
    this.stepCtx().jams = this.jams;
    this.kerbs = this.stepCtx().kerbs = this.parking
      ? new KerbPark(
          net,
          links,
          this.veh,
          this.parking,
          this.jams.acts,
          (x, z, h) => this.kerbThings?.hits(x, z, h) ?? false,
        )
      : null;
    this.keptClear = false;
    this.zebrasClear = false;
  }

  private kerbThings: KerbThings | null = null;
  private cycling: CyclingData | null = null;
  /** Two-wheelers join the traffic with cycling.json (two-wheel.ts). */
  setCycling(d: CyclingData | null): void {
    this.cycling = d;
    if (!d || !this.window || !this.net || !this.links) return;
    this.window.two = new TwoWheel(this.net, this.links, d);
    this.window.mix.two = new TwoWheelMix(d);
    this.hourTick = -1000;
  }

  tick(w: SimWorld, dt: number): void {
    const net = this.net;
    const L = this.links;
    const V = this.veh;
    if (!net || !L || !V || !this.window) return;
    if (w.tick - this.hourTick >= 50 || this.looked !== (w.look !== null)) {
      this.looked = w.look !== null;
      const pp = pragueParts(w.look ?? w.time);
      this.hour = pp.hours;
      this.window.freight ??= new Freight(w.agents.capacity);
      this.window.freight.setTime(pp.year, pp.month, pp.day, pp.hours);
      this.window.mix.setWeather(w.weather);
      this.window.mix.setTime(pp.year, pp.month, pp.day, pp.hours);
      this.hourTick = w.tick;
    }
    let t0 = performance.now();
    this.w = w;
    // events need the signals and the streets while the clock is paused too (an outage started paused)
    w.signals = this.signals;
    w.nearestRoad = this.nearestRoad;
    w.laneAgainst = this.laneAgainst;
    if (!this.keptClear && this.junctions) {
      const d = this.transitData();
      if (d) {
        const grid = trackIndex(d, false, w.data.area);
        const lines = trackIndex(d, true, w.data.area);
        this.counters.trackRoom = roomBesideTracks(net, L, this.path!, d, lines);
        roomBetweenHouses(net, L, this.path!); // (a wall before a tram)
        turnsPastHouses(L, this.path!, cornersOf(net));
        this.counters.keepClear = keepTracksClear(net, L, this.junctions, d, grid);
        this.tracks = new TrackCrossings(net, L, this.junctions, this.path!, d, grid);
        this.counters.trackCrossings = this.tracks.count;
        this.counters.offTrack = this.parking?.avoidTracks(w, (x, z, r) => nearTrack(d, grid, x, z, r)) ?? 0;
        this.counters.offBusLine =
          this.parking?.avoidTracks(w, (x, z, r) => nearTrack(d, lines, x, z, r), BUS_CLEAR_M) ?? 0;
        this.signals!.nearTrack = (x, z, r) => nearTrack(d, grid, x, z, r);
        this.signals!.besideTrack = (x, z, h, r, out) => besideTrack(d, grid, x, z, h, r, out);
        this.signals!.groundRev++;
        this.keptClear = true;
        this.waysMoved = true;
      }
    }
    if (!this.zebrasClear && this.junctions) {
      const p = this.pedData();
      if (p) {
        this.counters.zebraLines = keepZebrasClear(net, L, this.junctions, this.signals!, p);
        if (this.parking) this.counters.offZebra = clearZebras(w, p, this.parking);
        this.zebrasClear = true;
        this.waysMoved = true;
      }
    }
    if (!this.exits || this.waysMoved) {
      // (after the stop lines are where they stay)
      this.exits = new ExitRoom(net, L, this.junctions!, this.pedData());
      this.counters.zebraZones = this.exits.count;
      w.zebraSide = this.exits.side;
      this.gates!.find(w);
    }
    if (this.waysMoved) {
      // (stop lines and lanes lie elsewhere now)
      this.signals!.trace();
      this.stepCtx().row = this.rightOfWay();
    }
    this.waysMoved = false;
    this.signals!.settled = this.zebrasClear || !this.pedData();
    if (dt > 0) {
      senseAhead(w, this.veh!, L, this.path);
      this.otherWay!.begin(this.stepper!.t);
      this.kerbs?.tick(w);
      this.jams!.tick(w, dt, this.stepper!.t);
      this.window.tripsOf(w).begin(this.veh!, this.stepper!.t, w.tick);
    }
    t0 = this.lap(0, t0);
    if (dt > 0) {
      const steps = Math.max(1, Math.ceil(dt / SUBSTEP_S));
      const h = dt / steps;
      // far cars step every farRate-th tick: as rarely as keeps their IDM step ≤ FAR_STEP_MAX_S
      V.farRate = h * 4 <= FAR_STEP_MAX_S ? 4 : h * 2 <= FAR_STEP_MAX_S ? 2 : 1;
      const c = this.stepCtx();
      this.flooded!.sync(w, this.stepper!.t);
      this.gates!.sync(w, this.stepper!.t);
      this.closed!.sync(w, V, this.window);
      this.corridor!.tick(
        w,
        V,
        this.response?.scenes.routes ?? null,
        this.closed!.patient.on,
        this.stepper!.t,
      );
      for (let k = 0; k < steps; k++) this.stepper!.step(c, w, h);
      this.closed!.tick(w, V, this.window, this.parking, this.stepper!.t, this.removeFn);
      const by = this.jams!.rings.bySlot;
      if (by.length) this.stuck!.tick(w, V, by, this.closed!.patient.on, this.stepper!.t, this.removeW);
      this.signals!.t = this.stepper!.t;
    }
    if (dt > 0 && this.junctions) blinkers(w, V, L, this.junctions, this.closed, this.kerbs);
    t0 = this.lap(1, t0);
    this.place(w);
    t0 = this.lap(2, t0);
    this.window.update(w, V, this.owner, this.hour);
    t0 = this.lap(3, t0);
    if (this.parking) this.parkingTick(w, dt);
    this.response ??= this.makeResponse(w);
    this.response.router.shut = this.window.dead;
    const G = this.response.stops.ground;
    G.parking = this.parking;
    G.barred = this.noStanding;
    G.zebra = this.exits ? this.zebraOn : null;
    this.response.stops.hour = this.hour;
    this.response.violations.night = this.hour >= 22 || this.hour < 5;
    this.response.tick(w, V, this.window, this.owner, this.stepper!.t, dt);
    const R = this.response;
    this.replace!.tick(w, V, this.window, this.owner, R.router, R.scenes.routes, this.closed!, this.removeFn);
    this.lap(4, t0);
  }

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
      P.depart(w, this.hour, dt, this.launch);
      this.parkedFlood?.tick(w, P, this.closed!, this.stepper!.t, this.launch);
    }
  }

  /** A parked car in space k on link l pulls out into the kerb lane (pull-out.ts). */
  private readonly launch = (k: number, l: number, slot: number): boolean => {
    // the window sorted after this tick's moves; only what was added since needs a new order
    if (this.veh!.added) this.veh!.sort(this.links!);
    return pullOut(
      this.world!,
      this.net!,
      this.links!,
      this.veh!,
      this.parking!,
      this.kerbs!,
      this.window!,
      this.pt,
      k,
      l,
      slot,
    );
  };

  /** Rails or a stop at (x, z): the police lead nobody there (stop-place.ts). */
  private readonly noStanding = (x: number, z: number): boolean => {
    if (this.signals?.nearTrack?.(x, z, OFF_RAILS_M)) return true;
    const d = this.transitData();
    if (!d) return false;
    for (let k = 0; k < d.stopX.length; k++) {
      const [dx, dz] = [d.stopX[k]! - x, d.stopZ[k]! - z];
      if (dx * dx + dz * dz < STOP_CLEAR_M * STOP_CLEAR_M) return true;
    }
    return false;
  };
  private readonly zebraOn = (l: number, s0: number, s1: number): boolean => this.exits!.zebraIn(l, s0, s1);

  /** Removes one ordinary vehicle out of view (not on a call, not kept), for a unit; false if none. */
  protected readonly evictHidden = (w: SimWorld): boolean => {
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
    this.otherWay?.forget(i);
    this.jams?.forget(i);
    this.kerbs?.forget(i);
    this.sctx?.row.turns.forget(i);
    this.trail.forget(i);
    if (this.inside.length) this.inside[i] = 0;
    V.remove(i);
  }

  /** Agent positions from link, lane and s; vehicles left outside the window are dropped. */
  private place(w: SimWorld): void {
    placeVehicles(this.placeCtx(), w);
  }
}
