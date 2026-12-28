// Shared state every simulation system sees, and the system contract (sim-system skill).
import { Rng } from '../core/rng';
import { AgentPool } from './agents';
import { RegionSource } from './region/source';
import { Closures } from './closures';
import { Calls } from './emergency/calls';
import { KeepClear } from './emergency/keep-clear';
import { EventBoard } from './events/board';
import { FloodState } from './flood-state';
import { Incidents } from './incidents';
import { LodWindow } from './lod-window';
import { Obstacles } from './obstacles';
import type { OnZebra } from './peds/on-zebra';
import type { Buildings } from './buildings';
import type { CyclingData } from './data/cycling';
import type { StreetLifeData } from './data/street-life';
import type { Signals } from './traffic/signals';
import type { StreetTransit } from './transit/street';
import { SimWeather } from './weather-effects';
import type { SimBudget, SimDataUrls, MainToSim } from './protocol';

export interface SimWorld {
  readonly rng: Rng;
  readonly agents: AgentPool;
  readonly window: LodWindow;
  /** Every agent's position at the start of the tick, hashed (cars, transit and people see each other). */
  readonly obstacles: Obstacles;
  /** Collisions and other incidents (incidents.ts), for the police later. */
  readonly incidents: Incidents;
  /** Streets closed by events, for every mode (closures.ts). */
  readonly closures: Closures;
  /** Outlines of the new houses of construction projects, and a count of their changes (peds/closed.ts). */
  readonly built: { rings: readonly number[][]; rev: number };
  /** Emergency calls events make and traffic answers (emergency/calls.ts). */
  readonly calls: Calls;
  /** Crossings a unit waits to get into past trams (emergency/keep-clear.ts). */
  readonly keepClear: KeepClear;
  /** Active events for the main thread (events/board.ts). */
  readonly events: EventBoard;
  /** The river's discharge and what it floods (flood-state.ts). */
  readonly flood: FloodState;
  /** The weather's factors on people and traffic (weather-effects.ts). */
  readonly weather: SimWeather;
  /** The buildings as bodies (set by the fire system once its data is loaded). */
  buildings: Buildings | null;
  /** Junction signals (set by the traffic system once its network is loaded; trams obey them too). */
  signals: Signals | null;
  /**
   * The street point nearest (x, z) within r m, written to out[0] x and out[1] z, and the link and its
   * direction's lanes to out[2], out[3]; false when none (set by traffic: events snap to a street).
   */
  nearestRoad: ((x: number, z: number, r: number, out: Float64Array) => boolean) | null;
  /** How far right of a vehicle at (x, z) heading h the nearest car lane against it lies (m), NaN none (set by traffic). */
  laneAgainst: ((x: number, z: number, h: number) => number) | null;
  /**
   * The point `d` m ahead of the front of the tram or bus in agent `slot` on its own track or line, to out
   * (x, y, z, heading); false when it is none or its line ends (set by transit: jams get out of its way).
   */
  trackAhead: ((slot: number, d: number, out: Float64Array) => boolean) | null;
  /** Per walkway: on which side of a zebra a junction is near (1 right of its line, -1 left, 0 none; traffic/exit-room.ts). */
  zebraSide: Int8Array | null;
  /** Who walks on which zebra (filled by the people, read by the drivers). */
  onZebra: OnZebra | null;
  /** The trams and buses on the streets (filled by transit; traffic gives way to them at junctions). */
  streetTransit: StreetTransit | null;
  /** Where bicycles ride and stand, once loaded (traffic loads it, people on bicycles read it). */
  cycling: CyclingData | null;
  /** Buskers, late drinkers and people without a home, once loaded (peds/street-life.ts). */
  streetLife: StreetLifeData | null;
  /** Bumped when the road network is rebuilt (editor road edits): caches built on it start over. */
  netRev: number;
  readonly budget: SimBudget;
  readonly data: SimDataUrls;
  /** Streets and footways of the region held (region/source.ts). */
  readonly source: RegionSource;
  /** Ticks since start. */
  tick: number;
  /** Game clock, epoch ms (follows the main thread's clock; transit is locked to it). */
  time: number;
  /** The date and hour shown instead of the clock's (the flight through the year), else null. */
  look: number | null;
  /** Clock speed (core/clock.ts SPEEDS). */
  speed: number;
  /** Agent seconds advanced this tick: 0.1 × agentRate(speed). */
  dt: number;
  /** Set by a `jump`: systems seed the new window at equilibrium this tick. */
  jumped: boolean;
  /** Nobody chose another time since the last tick: however far the clock went, it was a slow frame or a late tick. */
  drifted: boolean;
}

export interface SimSystem {
  readonly name: string;
  /** Allocate pools and typed arrays once; may load data (resolves before the first tick). */
  init(world: SimWorld, owner: number): Promise<void> | void;
  /** No allocations and no closures in loops. */
  tick(world: SimWorld, dt: number): void;
  onCommand?(world: SimWorld, cmd: MainToSim): void;
  /** Loads what only this command needs (a fire, a flood); the command waits for it. */
  before?(world: SimWorld, cmd: MainToSim): Promise<void> | void;
  /** Everything it works out once, little by little, is there (region/grow.ts). */
  laidOut?(world: SimWorld): boolean;
  /** The region is about to grow: called before its tables change; what it returns is called after. */
  regrow?(world: SimWorld): () => void;
  stats?(): Record<string, number>;
  /** Plain-data answer to a `query` naming this system (tests, tools). */
  query?(world: SimWorld): unknown;
}

export function createWorld(seed: number, budget: SimBudget, data: SimDataUrls, capacity: number): SimWorld {
  const agents = new AgentPool(capacity);
  return {
    rng: new Rng(seed),
    agents,
    window: new LodWindow(),
    obstacles: new Obstacles(capacity, agents),
    incidents: new Incidents(),
    closures: new Closures(),
    built: { rings: [], rev: 0 },
    calls: new Calls(),
    keepClear: new KeepClear(),
    events: new EventBoard(),
    flood: new FloodState(),
    weather: new SimWeather(),
    buildings: null,
    signals: null,
    nearestRoad: null,
    laneAgainst: null,
    trackAhead: null,
    zebraSide: null,
    onZebra: null,
    streetTransit: null,
    cycling: null,
    streetLife: null,
    netRev: 0,
    budget,
    data,
    source: new RegionSource(data),
    tick: 0,
    time: 0,
    look: null,
    speed: 0,
    dt: 0,
    jumped: false,
    drifted: false,
  };
}
