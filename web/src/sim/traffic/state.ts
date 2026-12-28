// What the traffic system holds, the views of it the step, placing and entry functions take, and the rows
// and counters the tools read (split out of index.ts, which runs the tick).
import { Response } from './response';
import { ReplacementBuses } from './replace';
import { Corridor } from './corridor';
import { type LogisticsData } from '../data/logistics';
import { type NetworkData } from '../data/network';
import type { LineEdit } from '../../edits/lines';
import type { SimWorld } from '../world';
import { Demand } from './demand';
import { NEAR_LEN, type Links } from './links';
import { Junctions } from './junctions';
import { TurnPath } from './path';
import type { KerbPark } from './kerb-park';
import { Parking } from './parking';
import { Signals } from './signals';
import { Vehicles } from './vehicles';
import { collisions } from './sense';
import { roadProfile, type RoadProfile } from './profile';
import { sceneRows, unitRows } from './scene-report';
import { TrafficWindow } from './window';
import { ClosedLinks } from './closed';
import type { OtherWay } from './other-way';
import { FloodedRoads } from './flooded';
import { BarrierGates } from './gates';
import { type PlaceCtx } from './place';
import { Stepper, type StepCtx } from './stepper';
import type { Stuck } from './stuck';
import type { Jams } from './jams';
import { Trail } from './trail';
import { arrowMarks } from './arrow-marks';
import { linkInfo, linksNear, lorryRows, trafficRows, trafficWaits, vertsNear } from './query';
import type { EntryCtx } from './entry';
import type { TransitData } from '../data/transit';
import type { PedData } from '../data/peds';
import { Movements } from './movements';
import { Moves } from './moves';
import type { ExitRoom } from './exit-room';
import { RightOfWay } from './right-of-way';
import type { TrackCrossings } from './track-crossings';
import { StandBack } from './stand-back';
import { ParkedFlood } from './parked-flood';

export abstract class TrafficState {
  abstract remove(w: SimWorld, i: number, fade: boolean): void;
  protected abstract readonly evictHidden: (w: SimWorld) => boolean;
  /** Smoothed ms per tick phase (sense, step, place, window, parking), for profiling in stats. */
  protected readonly prof = new Float64Array(5);

  net: NetworkData | null = null;
  /** The published network; `net` is it with the editor's road edits applied. */
  protected base: NetworkData | null = null;
  protected roadEdits: readonly LineEdit[] = [];
  links: Links | null = null;
  veh: Vehicles | null = null;
  demand: Demand | null = null;
  parking: Parking | null = null;
  kerbs: KerbPark | null = null;
  protected signals: Signals | null = null;
  protected junctions: Junctions | null = null;
  /** The transit data, once loaded (registry): stop lines move back before tram tracks (keep-clear.ts). */
  transitData: () => TransitData | null = () => null;
  protected keptClear = false;
  /** The walkways, once loaded (registry): stop lines lie before the zebras (keep-clear.ts). */
  pedData: () => PedData | null = () => null;
  protected zebrasClear = false;
  /** Stop lines or lanes moved since the signal programs were worked out. */
  protected waysMoved = false;
  protected parkedFlood: ParkedFlood | null = null;
  /** Junction data (stop lines) for the signal heads (lights.ts). */
  get junctionData(): Junctions | null {
    return this.junctions;
  }
  /** Lane arrows and the movements through each junction (movements.ts). */
  moves: Movements | null = null;
  path: TurnPath | null = null;
  protected window: TrafficWindow | null = null;
  protected owner = 0;
  /** The world during parkingTick (for the launch callback, which must not be a per-tick closure). */
  protected world: SimWorld | null = null;
  protected hour = 8;
  /** logistics.json (vehicle mix and delivery hours), null until loaded. */
  logistics: LogisticsData | null = null;
  /** Accidents, lorry stops and the units sent to them (made with the first tick on a network). */
  response: Response | null = null;
  protected makeResponse(w: SimWorld): Response {
    const r = new Response(this.net!, this.links!, w.agents.capacity, (l) => this.junctions!.internal(l));
    r.setData(this.logistics);
    r.scenes.makeRoom = this.evictHidden;
    r.scenes.drop = this.removeFn;
    return r;
  }
  protected hourTick = -1000;
  /** Another date than the clock's was shown at the last look (world.ts look). */
  protected looked = false;
  protected readonly pt = new Float64Array(NEAR_LEN);
  protected stepper: Stepper | null = null;
  /** Closed link stretches and cars turning round at them (closed.ts). */
  closed: ClosedLinks | null = null;
  /** The street point nearest a spot (world.nearestRoad). */
  protected nearestRoad: SimWorld['nearestRoad'] = null;
  protected laneAgainst: SimWorld['laneAgainst'] = null;
  /** Roads under the flood, closed while it lasts (flooded.ts). */
  flooded: FloodedRoads | null = null;
  /** Streets the flood barriers bar (gates.ts). */
  gates: BarrierGates | null = null;
  /** Replacement buses for trams and buses stopped by a closure (replace.ts). */
  protected replace: ReplacementBuses | null = null;
  /** Vehicles making way for blue lights (corridor.ts). */
  protected corridor: Corridor | null = null;
  protected sctx: StepCtx | null = null;
  protected counters = {
    insideTransit: 0,
    insideFar: 0,
    insideNew: 0,
    insideByTransit: 0,
    insideByCarSensed: 0,
    insideByCarStale: 0,
    stoppedShort: 0,
    farPlaced: 0,
    despawnSink: 0,
    courtesy: 0,
    despawnOutside: 0,
    goneInView: 0,
    keepClear: 0,
    /** Places where a street crosses tram rails away from its stop lines (track-crossings.ts). */
    trackCrossings: 0,
    /** Zebras in the street before which one stops in a queue (exit-room.ts). */
    zebraZones: 0,
    /** Steps not taken because they led into another vehicle (place.ts). */
    heldBack: 0,
    /** Links whose lanes lie over beside tram tracks (track-room.ts). */
    trackRoom: 0,
    halfRoom: 0,
    houseRoom: 0,
    /** Stop lines moved back before a zebra (keep-clear.ts). */
    zebraLines: 0,
    offTrack: 0,
    offBusLine: 0,
    /** Parking spaces not used: a house, wall or tree stands there (kerb-clear.ts). */
    offKerb: 0,
    /** ... and those that lie in a lane of another street (lane-parked.ts). */
    offLane: 0,
    offZebra: 0,
    spawnedByEditor: 0,
    rebuilds: 0,
  };
  /** remove() bound once (no closure per tick). */
  protected w: SimWorld | null = null;
  /** Drivers stuck before a junction take another exit (other-way.ts); seconds inside a tram, per vehicle. */
  /** Who stands without a good reason (stuck.ts). */
  protected stuck: Stuck | null = null;
  protected otherWay: OtherWay | null = null;
  /** Vehicles in each other's way get out of it (jams.ts), along where they came from (trail.ts). */
  jams: Jams | null = null;
  tracks: TrackCrossings | null = null;
  exits: ExitRoom | null = null;
  protected trail = new Trail(0);
  protected inside = new Float32Array(0);
  protected readonly removeFn = (i: number, fade: boolean): void => {
    if (this.w) this.remove(this.w, i, fade);
  };

  /** Barred lorries (query 'lorries'): query.ts lorryRows. */
  lorries(): unknown {
    const F = this.window?.freight;
    return this.veh && F && this.net ? lorryRows(this.net, this.veh, F) : null;
  }

  /** One vehicle's card (query 'vehicle:<id>'): profile.ts. */
  profile(w: SimWorld, id: number): RoadProfile | null {
    const { net, links: L, veh: V, window: win, parking } = this;
    if (!net || !L || !V || !win) return null;
    const R = this.response;
    const ctx = { net, L, V, win, parking, scenes: R?.scenes.list ?? [], utility: R?.utility ?? null };
    return roadProfile({ ...ctx, hour: this.hour }, w, id);
  }

  /** Units of the open calls (query 'units'): scene-report.ts, and the clock. */
  units(): unknown {
    return this.veh && { t: this.stepper?.t, rows: unitRows(this.response?.scenes.list ?? [], this.veh) };
  }

  /** Who stands, and for whom (query 'waits'). */
  waits(w: SimWorld, out: number[][]): void {
    if (this.veh) trafficWaits(w, this.veh, this.jams, out);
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

  /** Tools (query 'verts-near:x,z,r'): query.ts vertsNear. */
  vertsNear(x: number, z: number, r: number): unknown {
    return this.net ? vertsNear(this.net, x, z, r) : null;
  }

  /** Tools (query 'links-near:x,z,r'): query.ts linksNear. */
  linksNear(x: number, z: number, r: number): unknown {
    return this.links && this.net ? linksNear(this.net, this.links, x, z, r) : null;
  }

  protected ctx: PlaceCtx | null = null;
  protected ectxV: EntryCtx | null = null;
  protected ectx(): EntryCtx {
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

  /** Who goes first at the junctions, for the stop lines and lanes as they lie now. */
  protected rightOfWay(): RightOfWay {
    const ways = new Moves(this.net!, this.links!, this.junctions!, this.path!);
    return new RightOfWay(
      this.veh!,
      this.links!,
      this.junctions!,
      this.signals!,
      this.window!,
      ways,
      new StandBack(this.net!, this.links!, this.junctions!, this.path!, ways),
      this.counters,
    );
  }

  protected stepCtx(): StepCtx {
    if (!this.sctx || this.sctx.V !== this.veh)
      this.sctx = {
        net: this.net!,
        L: this.links!,
        V: this.veh!,
        sig: this.signals!,
        J: this.junctions!,
        row: this.rightOfWay(),
        M: this.moves!,
        win: this.window!,
        parking: this.parking,
        kerbs: this.kerbs,
        closed: this.closed!,
        entry: this.ectx(),
        jams: this.jams,
        tracks: this.tracks,
        exits: this.exits,
        counters: this.counters,
        remove: this.removeW,
      };
    this.sctx.tracks = this.tracks;
    this.sctx.exits = this.exits;
    this.sctx.entry = this.ectx();
    return this.sctx;
  }

  protected placeCtx(): PlaceCtx {
    if (!this.ctx || this.ctx.net !== this.net || this.ctx.veh !== this.veh)
      this.ctx = {
        net: this.net!,
        veh: this.veh!,
        path: this.path!,
        parking: this.parking,
        win: this.window!,
        closed: this.closed!,
        pt: this.pt,
        jams: this.jams!,
        trail: this.trail,
        step: this.stepCtx(),
        st: this.stepper!,
        inside: this.inside,
        counters: this.counters,
        remove: this.removeW,
      };
    return this.ctx;
  }

  protected readonly removeW = (w: SimWorld, i: number, fade: boolean): void => this.remove(w, i, fade);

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
      otherWay: this.otherWay?.taken ?? 0,
      jams: this.jams?.n.rings ?? 0,
      jamPast: this.jams?.n.past ?? 0,
      jamAside: this.jams?.n.aside ?? 0,
      jamOther: this.jams?.n.other ?? 0,
      jamBack: this.jams?.n.back ?? 0,
      jamCrew: this.jams?.n.crew ?? 0,
      jamKerb: this.jams?.n.kerb ?? 0,
      jamVain: this.jams?.n.vain ?? 0,
      jamNoWay: this.jams?.n.noWay ?? 0,
      jamsKnots: this.jams?.untangle.n.knots ?? 0,
      jamsUntangled: this.jams?.untangle.n.out ?? 0,
      fairTurns: this.sctx?.row.turns.given ?? 0,
      stuck: this.stuck?.n.now ?? 0,
      stuckLongest: this.stuck?.n.longest ?? 0,
      stuckRemoved: this.stuck?.n.removed ?? 0,
      msJam: this.jams?.msPlan ?? 0,
      ...(this.window?.stats() ?? {}),
      ...(this.parking?.stats() ?? {}),
      ...(this.response?.stats() ?? {}),
      uturns: this.closed?.uturns ?? 0,
      floodLeft: this.parkedFlood?.left ?? 0,
      floodDamaged: this.parkedFlood?.damaged ?? 0,
      floodTowed: this.parkedFlood?.towed ?? 0,
      behindUnitTurns: this.closed?.behindUnits ?? 0,
      wavedBack: this.closed?.wavedBack ?? 0,
      wavedThrough: this.closed?.patient.waved ?? 0,
      patient: this.closed?.patient.waiting ?? 0,
      leftUnseen: this.closed?.patient.left ?? 0,
      blueLights: this.corridor?.blues ?? 0,
      makingWay: this.corridor?.marked ?? 0,
      overtakes: (this.corridor?.over.onTracks ?? 0) + (this.corridor?.over.oncoming ?? 0),
      overtakesOncoming: (this.corridor?.over.oncoming ?? 0) + (this.corridor?.ways.oncoming ?? 0),
      overtakesWalkway: this.corridor?.ways.walkway ?? 0,
      escapesTried: this.corridor?.escape.tried ?? 0,
      escapes: this.corridor?.escape.out ?? 0,
      overtakesAborted: this.corridor?.over.aborted ?? 0,
      madeWay: this.corridor?.began ?? 0,
      busesSpawned: this.replace?.spawned ?? 0,
      busesArrived: this.replace?.arrived ?? 0,
      busesDropped: this.replace?.dropped ?? 0,
      closedLinks: this.closed?.closedLinks ?? 0,
      barredStreets: this.gates?.shut ?? 0,
      floodedRoads: this.flooded?.edges ?? 0,
    };
  }
}
