// The only interface between the simulation worker and the main thread (CLAUDE.md rule 6).
// Typed, versioned messages. Snapshots are transferable ArrayBuffers that the main thread hands back
// (`recycle`), so steady state allocates nothing.

import type { LineEdit } from '../edits/lines';
import type { Air, Stores } from '../core/weather-climate';
import { KIND } from './kinds';
import type { ChaseView } from './events/chase';

export const PROTOCOL_VERSION = 3;

/** Sim tick: 10 Hz of real time. Agents advance 0.1 s × agentRate(speed) per tick (core/clock.ts). */
export const TICK_MS = 100;

/** Ticks a despawning agent stays in snapshots with FLAG_LEAVING, so the renderer can dissolve it. */
export const LEAVE_TICKS = 30;
/**
 * FLAG_SOURCE stays set this many ticks after a spawn, so a renderer that skips snapshots still sees
 * it on the agent's first frame and dissolves it in. Both this and LEAVE_TICKS are far longer than
 * the 0.6 s dissolve: a frame that stalls on a tile load or a shader compile can take a second, and
 * the renderer starts the dissolve when it first sees the flag.
 */
export const SOURCE_TICKS = 30;
/**
 * Ticks after a jump during which traffic and people seed the target view at equilibrium. The
 * renderer holds agents hidden until the snapshot after the last of them: holding only two ticks,
 * a slow runner's seeding outlasted the 1.4 s flight and the fade-in, and the agents seeded after it
 * appeared at full presence (CI pan test, 32-39 pop-ins, 2026-12-08).
 */
export const JUMP_SEED_TICKS = 15;

// --- agent flags (snapshot u8 per slot) ---
/** Despawning: the renderer dissolves it out over LEAVE_TICKS. */
export const FLAG_LEAVING = 1;
/** Spawned at a natural source (terminus, car park, entrance) in view: the renderer dissolves it in. */
export const FLAG_SOURCE = 2;
/** Underground (metro, tunnels): drawn only in the x-ray view. */
export const FLAG_UNDERGROUND = 4;
/** Moved discontinuously this tick (no interpolation from the previous snapshot). */
export const FLAG_JUMP = 8;
/** On the ground: the renderer sets y from the terrain it draws (the snapshot y is ignored). */
export const FLAG_DRAPE = 16;
/**
 * Vehicles only (people use these bits for their pose): the left or right turn signal is on
 * (traffic/blink.ts); the renderer flashes the lamps on that side amber.
 */
export const FLAG_BLINK_L = 32;
export const FLAG_BLINK_R = 64;
/**
 * Both turn signals: a crashed car, its hazard lights on, drawn dented (traffic/impact.ts): in front, or at
 * the back where FLAG_JUMP came with it once. With FLAG_DRAPE its y is metres over the street (0 on it).
 */
export const FLAG_WRECK = FLAG_BLINK_L | FLAG_BLINK_R;
/** With FLAG_PARKED (parked cars never blink): left in a flood, drawn damaged (traffic/parked-flood.ts). */
export const FLAG_DAMAGED = 32;
/**
 * On a ladder truck at work (KIND.ladderUp, which never blinks): its ladder is going up or coming down
 * (traffic/scenes.ts, LADDER_RAISE_S / LADDER_LOWER_S agent seconds); neither: it is up.
 */
export const FLAG_LADDER_RAISING = 32;
export const FLAG_LADDER_LOWERING = 64;
export const LADDER_RAISE_S = 22;
export const LADDER_LOWER_S = 30;
/** Numbers per entry of a fire event's `jets`. */
export const JET_ROW = 10;
/** ... its water: from the monitor on its roof (or the ladder's top), from a hose crew. */
export const JET_MONITOR = 1;
export const JET_HOSE = 2;
/** A parked car: no obstacle for anyone (it is at the kerb, off the lanes and crossings). */
export const FLAG_PARKED = 128;
/** A person who sits (POSE.sit) does so on the ground: a picnic. */
export const FLAG_ON_GROUND = 128;
/** Pedestrian pose in flag bits 5–6 (peds/archetypes.ts POSE: walk, stand, sit, photo). */
export const POSE_SHIFT = 5;
export const POSE_MASK = 0x60;

export interface SimBudget {
  vehicles: number;
  peds: number;
  /** Parked cars at the kerb (they are agents too); 0 or absent turns parking off. */
  parked?: number;
}

/** Absolute URLs of the global sim data files (absent ones are skipped by their systems). */
export interface SimDataUrls {
  /** The built area (index.json): what lies outside is never drawn. */
  area?: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** The files of the city's squares ('…/squares/{q}.bin.gz'), instead of network, macro, peds, solids and kerbs. */
  squares?: string;
  /** The squares the simulation holds, in batches in the order they were loaded (region/order.ts). */
  region?: number[][];
  network?: string;
  transit?: string;
  macro?: string;
  /** Homes and the weights of their happiness (content/homes.py, sim/mood/). */
  homes?: string;
  /** What each construction project changes in the traffic (pack/sim_flows.py). */
  projectFlows?: string;
  peds?: string;
  logistics?: string;
  /** M6: buildings fires burn in and spread between (pack/sim_fire.py). */
  fire?: string;
  /** M6: the flood model (pack/sim_flood.py). */
  flood?: string;
  /** M6: city events' closures and venues (pack/sim_events.py). */
  cityEvents?: string;
  /** Cycle paths, lanes and stands (pack/cycling.py). */
  cycling?: string;
  /** Buskers, late drinkers, people without a home (pack/street_life.py). */
  streetLife?: string;
  /** Markets and festivals (core/fairs.ts). */
  fairs?: string;
  /** Walls and bridge parapets nobody walks through (pack/solids.py). */
  solids?: string;
  /** Benches people sit on (pack/furniture.py). */
  furniture?: string;
  /** Real steps, some of them to sit on (core/staircases.ts). */
  staircases?: string;
  /** House walls, garden walls and trees beside the kerbs, where no car parks (pack/kerbs.py). */
  kerbs?: string;
}

/**
 * Phases of a burst water main's repair (its event's items[2]; items: puddle radius, game s left, phase,
 * share of the phase done, street direction, the pit's place right of the centreline, the kerb right and
 * left of it, how far back and on along the street its barriers stand).
 */
export const WORKS = { burst: 0, drain: 1, dig: 2, repair: 3, fill: 4, asphalt: 5, clear: 6 } as const;

/** Event kinds (the event list and the effects; M6). */
export const EVENT = {
  fire: 1,
  flood: 2,
  outage: 3,
  tramBreakdown: 4,
  waterMain: 5,
  marathon: 6,
  demonstration: 7,
  /** A parade or another gathering of the year, and a film shoot (events/gatherings.ts). */
  festival: 8,
  film: 9,
} as const;
/**
 * Values per building in a fire event's items: id, heat, smoke, height, x, z, damaged, footprint m²,
 * units working on it, repair progress (-1 before the fire is out, then 0–1), people inside at ignition.
 */
export const FIRE_ITEM = 11;
/** Event stages: reported (units on the way), on site (being dealt with), over (damage remains). */
export const STAGE = { reported: 0, onSite: 1, over: 2 } as const;

/**
 * An active event, as the main thread sees it (sim/events/board.ts): sent in snapshots when changed.
 * `items` are per-event places: for a fire, its buildings as [id, heat 0–1 (flames), height m, x, z,
 * damaged 0/1] each.
 */
/** Places in a flood event's items (events/flood.ts). */
export const FLOOD_ITEM = {
  q: 0,
  progress: 1,
  barriers: 2,
  roads: 3,
  walks: 4,
  metro: 5,
  /** Bits of the barrier sections that stand, bits of those the water beat, and how many there are. */
  up: 6,
  lost: 7,
  sections: 8,
  /** Of a flood with a course: its peak (0: none), hours since the warning, phase (flood-course.ts). */
  peak: 9,
  hours: 10,
  phase: 11,
  /** The whole metro is closed. */
  metroOff: 12,
} as const;

export interface SimEvent {
  id: number;
  kind: number;
  x: number;
  z: number;
  stage: number;
  /** 0–1: how bad (a fire's heat, a flood's share of the slider's range). */
  level: number;
  /** Units sent and on site. */
  units: number;
  onSite: number;
  /** Agent seconds since it began. */
  age: number;
  /** People affected (a fire: residents who leave the building; estimate). */
  people?: number;
  /** Names it concerns (a flood: the closed metro stations). */
  names?: string[];
  items: number[];
  /** A gathering, march or film set: which one (core/street-events.ts); its items: time left, agent s so far. */
  def?: string;
  /** A gathering that waits: its streets are not clear of vehicles yet. */
  halt?: boolean;
  /** A march or a parade: how much of its way is done (0–1). */
  march?: number;
  /** The agent chase of a film shoot (events/chase.ts). */
  chase?: ChaseView;
  /** A fire: people out of its buildings so far (estimate; of `people`). */
  evacuated?: number;
  /** A fire: the outlines of its buildings, in item order: corner count, then x, z pairs (scene m). */
  shape?: number[];
  /**
   * A fire: its engines and ladders on site, JET_ROW numbers each: agent slot, unit kind, item index of the
   * building it works on, JET_MONITOR | JET_HOSE for the water it gives (0: laying its hoses, or its water
   * does not reach), the two ends (x, z) of the stretch of facade its water reaches past the other buildings
   * (a ladder: where its top goes), its hose crew's place (x, z; NaN: none).
   */
  jets?: number[];
  /** A fire: per CREW_KINDS entry the units of that kind on site and sent (what the card counts). */
  crew?: number[];
}

/** The kinds of units a fire event counts, in the order of its `crew`. */
export const CREW_KINDS = [KIND.fireEngine, KIND.ladder, KIND.police, KIND.ambulance];

/**
 * The camera's view for the LOD window (ARCHITECTURE §7.3b): the view footprint as a convex polygon
 * of 3–8 corners (scene x, z pairs, either winding; the frustum over the terrain's height range in
 * view, so hills and valleys at the edges stay inside), the camera position and the agent draw
 * distance (m).
 */
export interface SimView {
  poly: number[];
  /** The footprint predicted a moment ahead from the camera's motion (same form), and that camera. */
  ahead?: number[];
  aheadX?: number;
  aheadZ?: number;
  camX: number;
  camZ: number;
  camY: number;
  draw: number;
  /** Where the one is whom the camera follows: they stay, also while it is still on its way to them. */
  keep?: readonly [number, number] | null;
}

/** Where the construction projects lie, for the happiness of the houses around (sim/mood/). */
export interface ProjectPlaces {
  /** Outlines (x, z pairs) of the sites being built now, and of what is finished. */
  sites: number[][];
  finished: number[][];
  /** Stations opened by finished projects (x, z pairs). */
  stations: number[];
  /** Outlines of new public parks of half a hectare or more. */
  parks: number[][];
}

export type MainToSim =
  | { t: 'init'; v: number; seed: number; budget: SimBudget; data: SimDataUrls; time: number; speed: number }
  /** `drift`: no new time was chosen; the main thread's clock, a slow frame behind or ahead, sets the worker's right. */
  /** `look`: another date and hour are shown (the flight through the year): seasons, markets and how busy it is go by it. */
  | { t: 'clock'; time: number; speed: number; drift?: boolean; look?: number }
  /** The weather of the moment, when it changed (render/weather-view.ts). */
  | { t: 'weather'; sky: Air & Stores }
  | { t: 'window'; view: SimView }
  /** Search or teleport: seed the target view at equilibrium before the camera arrives. */
  | { t: 'jump'; view: SimView }
  | { t: 'recycle'; buf: ArrayBuffer }
  /** The helper that works out what more squares change speaks through this (region/grow-worker.ts). */
  | { t: 'grow-port'; port: MessagePort }
  /** Inspection for tests and tools: the system named `what` answers with plain data. */
  | { t: 'query'; id: number; what: string }
  /** Editor: put a vehicle of `kind` on the road nearest (x, z). */
  | { t: 'spawn'; kind: number; x: number; z: number; violate?: boolean }
  /** Tools and tests: the moving vehicle nearest (x, z) crashes (traffic/accidents.ts). */
  | { t: 'accident'; x: number; z: number }
  /** Editor: the road and rail edits (edits/lines.ts); the car network is rebuilt with them. */
  | { t: 'edits'; lines: LineEdit[] }
  /** Outlines (x, z pairs) of the new houses of construction projects: the walkways under them are shut. */
  | { t: 'built'; rings: number[][] }
  /** M8: ids of the construction projects finished in the game (traffic and tram lines follow). */
  | ({ t: 'projects'; done: string[] } & Partial<ProjectPlaces>)
  /** M8: residents write posts about what happens (feed/), or not. */
  | { t: 'feed'; on: boolean }
  /** Tools and tests: close a band (x, z pairs, half-width m) to `modes` (sim/closures.ts CLOSE_*). */
  | { t: 'close'; line: number[]; hw: number; modes: number; reason: number }
  /** Tools and tests: lift closure `id`. */
  | { t: 'reopen'; id: number }
  /**
   * A fire in building `id` (tile attrs id), or the one nearest (x, z). `repairS`: game seconds from
   * the fire being out to the building repaired (tests shorten it).
   */
  | { t: 'fire'; id?: number; x?: number; z?: number; repairS?: number }
  /**
   * The river's discharge at Chuchle (m³/s; 0 ends the flood) and the barriers: 'deploy' builds the
   * mobile sections over the curated time (game time; `deployS` shortens it for tests), 'remove' takes
   * them down, 'up' puts them up at once.
   */
  | {
      t: 'flood';
      q?: number;
      barriers?: 'deploy' | 'remove' | 'up';
      deployS?: number;
      /** A flood with a course over time, of this peak discharge (events/flood-course.ts; 0: called off). */
      course?: number;
    }
  /** A power outage within r m of (x, z) for durationS game s (defaults: events/outage.ts); end: all back. */
  | { t: 'outage'; x?: number; z?: number; r?: number; durationS?: number; end?: boolean }
  /** A tram breaks down: the drawn one nearest (x, z); clearS and divertS (game s) shorten it for tests. */
  | { t: 'tramBreakdown'; x: number; z: number; clearS?: number; divertS?: number }
  /** A water main bursts under the street nearest (x, z); repairS (game s) shortens it for tests. */
  | { t: 'waterMain'; x: number; z: number; repairS?: number }
  /** A city event from events_calendar.yaml (the marathon's closures, a demonstration); end: called off. */
  /** `manual`: from the menu of the film shoots, ready soon, until it is stopped; `take`: the take once more. */
  | { t: 'cityEvent'; id: string; durationS?: number; end?: boolean; manual?: boolean; take?: boolean }
  /** Film shoots begin by themselves now and then (events/shoots.ts). */
  | { t: 'shoots'; on: boolean }
  /** Random disasters (events/random.ts): expected number per game day (0: off) and which kinds. */
  | { t: 'random'; perDay: number; kinds: readonly string[] };

export interface SimStats {
  tick: number;
  tickMs: number;
  tickMsMax: number;
  agents: number;
  /** Per system: agents owned and system-specific counters. */
  systems: Record<string, Record<string, number>>;
}

export type SimToMain =
  | { t: 'ready'; v: number; systems: string[]; capacity: number }
  | {
      t: 'snap';
      tick: number;
      time: number;
      count: number;
      buf: ArrayBuffer;
      stats: SimStats | null;
      /** The active events, when they changed since the last snapshot that carried them (M6). */
      events?: SimEvent[];
    }
  | { t: 'query'; id: number; result: unknown }
  /** The region has grown, or not: a lasting command came in between. */
  | { t: 'grown'; ok: boolean; lost: number; ms: number }
  | { t: 'error'; message: string };

// --- snapshot buffer layout (capacity C slots) ---
// ids u32[C] | pos f32[4C] (x, y, z, heading) | kind u8[C] | flags u8[C]
// heading = atan2(dz, dx) of the travel direction in scene x/z (radians).

export function snapshotBytes(capacity: number): number {
  return capacity * 22;
}

export interface SnapshotViews {
  ids: Uint32Array;
  pos: Float32Array;
  kind: Uint8Array;
  flags: Uint8Array;
}

export function snapshotViews(buf: ArrayBuffer, capacity: number): SnapshotViews {
  return {
    ids: new Uint32Array(buf, 0, capacity),
    pos: new Float32Array(buf, capacity * 4, capacity * 4),
    kind: new Uint8Array(buf, capacity * 20, capacity),
    flags: new Uint8Array(buf, capacity * 21, capacity),
  };
}
