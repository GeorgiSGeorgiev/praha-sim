// Agents in the app: the simulation worker client, the agent layer, and the camera window sent to
// the worker. app.ts calls update() once per frame.
import * as THREE from 'three';
import { agentRate } from '../../core/clock';
import type { Catalog } from '../../data/catalog';
import type { Tier } from '../../core/tier';
import type { SkyState } from '../../sim/weather-effects';
import { JUMP_SEED_TICKS, type SimView } from '../../sim/protocol';
import { AgentLayer } from './agent-layer';
import type { SimFootprint } from './footprint';
import { PopCounter } from './pop-counter';
import { RegionKeeper } from './region';
import { SimClient } from './sim-client';
import { TunnelLayer } from './tunnels';
import { XRAY } from '../materials';

/**
 * Agents fade out over this at the start of a jump and in over JUMP_IN_S once the worker's seeded
 * snapshot has arrived after landing (s).
 */
const JUMP_OUT_S = 0.25;
const JUMP_IN_S = 0.5;
/**
 * Snapshot ticks after the one current at the jump: the worker has handled `jump` and finished
 * seeding the target (one tick to handle it, then JUMP_SEED_TICKS of seeding).
 */
const SEED_TICKS = JUMP_SEED_TICKS + 2;
/** After landing, fade in anyway if no seeded snapshot arrived within this (ms): a stalled worker. */
const SEED_WAIT_MS = 15_000;
/** A fly-to farther than this (m) is a jump: the target is seeded and agents fade through it. */
const JUMP_MIN_M = 300;

/** Fixed seed: the same URL shows the same traffic (determinism, sim-system skill). */
const SIM_SEED = 0x50524148; // "PRAH"

export class Agents {
  readonly sim: SimClient;
  layer: AgentLayer | null = null;
  private sky: SkyState | null = null;
  readonly pops = new PopCounter();
  /** See-through tunnels in the x-ray view. */
  readonly tunnels: TunnelLayer;
  /** Where the one is whom the camera follows (render/follow). */
  keep: [number, number] | null = null;
  /** The date and hour shown instead of the clock's (the flight through the year). */
  look: number | null = null;
  private readonly view: SimView = { poly: [], ahead: [], camX: 0, camZ: 0, camY: 0, draw: 0 };
  /** During a jump: the target view, sent instead of the current one. */
  private pinned: SimView | null = null;
  /** Global presence: 1 normally; fades out and in around a jump. */
  global = 1;
  private jumpT = 0;
  /** The sim tick current when the jump was sent; a snapshot SEED_TICKS later carries the seeded target. */
  private jumpTick = 0;
  /** A jump is waiting for its seeded snapshot: presence stays 0 (landT = landing time, 0 in flight). */
  private seeding = false;
  private landT = 0;
  /**
   * The snapshot tick when the real view was first sent after landing (0: not yet). The fade-in waits
   * for two ticks after it: until then the worker spawns by the pinned destination view, whose ground
   * heights were guessed before the destination's terrain loaded, so parts of the real view could
   * still count as hidden (CI pan test: 45 people and cars spawned unfaded in the lower half of the
   * view during a 1.4 s frame stall right after landing, 2026-12-17).
   */
  private viewTick = 0;
  /** When the post-jump fade-in started. */
  private fadeInT = -Infinity;

  constructor(
    catalog: Catalog,
    private readonly tier: Tier,
    private readonly scene: THREE.Scene,
    time: number,
    speed: number,
    /** Compiles a new object's shaders off the main thread (KHR_parallel_shader_compile). */
    private readonly compile: (o: THREE.Object3D) => void = () => {},
    /** Where the camera begins: the simulation starts with the streets around it. */
    from: { x: number; z: number } = catalog.index.start,
    /** The simulation holds the whole area from the start (?region=all, for comparisons). */
    whole = false,
  ) {
    const g = catalog.index.globals as Record<string, string | undefined>;
    const abs = (f: string | undefined) => (f ? new URL(catalog.base + f, document.baseURI).href : undefined);
    const squares = whole ? undefined : catalog.index.squares;
    this.sim = new SimClient(
      SIM_SEED,
      tier.agentBudget,
      {
        network: abs(g.network),
        transit: abs(g.transit),
        macro: abs(g.macro),
        projectFlows: abs(g.projectFlows),
        area: catalog.index.bounds,
        squares: abs(squares?.path)?.replace('%7Bq%7D', '{q}'), // (an address may hold no braces)
        homes: abs(g.homes),
        peds: abs(g.peds),
        logistics: abs(g.logistics),
        fire: abs(g.fire),
        flood: abs(g.flood),
        cityEvents: abs(g.cityEvents),
        cycling: abs(g.cycling),
        streetLife: abs(g.streetLife),
        fairs: abs(g.fairs),
        solids: abs(g.solids),
        furniture: abs(g.seats ?? g.furniture),
        staircases: abs(g.staircases),
        kerbs: abs(g.kerbs),
      },
      time,
      speed,
      squares
        ? (post) => new RegionKeeper(squares, tier.agentDistance, tier.cityAhead, post, from.x, from.z)
        : null,
    );
    this.tunnels = new TunnelLayer({ network: abs(g.network), transit: abs(g.transit) });
    scene.add(this.tunnels.mesh);
  }

  /** Fill the shared view from the footprints and the camera. */
  private setView(fp: SimFootprint, camera: { position: THREE.Vector3 }): SimView {
    const v = this.view;
    flatten(fp.poly, v.poly);
    flatten(fp.ahead, (v.ahead ??= []));
    v.aheadX = fp.aheadX;
    v.aheadZ = fp.aheadZ;
    v.camX = camera.position.x;
    v.camY = camera.position.y;
    v.camZ = camera.position.z;
    v.draw = this.tier.agentDistance;
    return v;
  }

  /** The weather, for how people and traffic behave and for the umbrellas. */
  setWeather(sky: SkyState): void {
    this.sky = sky;
    this.sim.weather(sky);
    this.layer?.umbrellas.setWeather(sky);
  }

  /** How far the ladder of agent `id` is up (0–1; fx/ladder-layer.ts). */
  ladderLevel(id: number): number {
    return this.layer?.ladders.at(id) ?? 0;
  }

  update(
    now: number,
    time: number,
    speed: number,
    footprint: (now: number) => SimFootprint,
    camera: THREE.PerspectiveCamera,
    viewportHeight: number,
    ground: (x: number, z: number) => number,
    lift: (x: number, z: number) => number,
  ): void {
    const sim = this.sim;
    if (!sim.ready) return;
    if (!this.layer) {
      this.layer = new AgentLayer(sim.capacity, {
        draw: this.tier.agentDistance,
        modelDist: this.tier.agentModelDistance,
        vehicleDist: this.tier.vehicleModelDistance,
      });
      this.layer.xray = this.xray;
      if (this.sky) this.layer.umbrellas.setWeather(this.sky);
      const objs = this.layer.objects();
      this.scene.add(...objs);
      // the meshes stay hidden until agents arrive: compile now so the first ones do not stall a frame
      for (const o of objs) this.compile(o);
    }
    // global fade around jumps: out while flying; after landing, hold at 0 until the worker's seeded
    // snapshot is here (slow runners: it can arrive well after landing), then fade in
    if (
      this.seeding &&
      this.landT &&
      ((sim.tick >= this.jumpTick + SEED_TICKS && this.viewTick > 0 && sim.tick >= this.viewTick + 2) ||
        now - this.landT > SEED_WAIT_MS)
    ) {
      this.seeding = false;
      this.fadeInT = now;
    }
    this.global = this.pinned
      ? Math.max(0, 1 - (now - this.jumpT) / 1000 / JUMP_OUT_S)
      : this.seeding
        ? 0
        : Math.min(1, (now - this.fadeInT) / 1000 / JUMP_IN_S);
    const eye = this.pinned;
    if (eye) sim.region?.look(now, eye.camX, eye.camZ);
    else sim.region?.look(now, camera.position.x, camera.position.z);
    if (sim.due(now)) {
      this.view.keep = this.keep;
      sim.send(now, time, speed, this.pinned ?? this.setView(footprint(now), camera), this.look ?? undefined);
      if (!this.pinned && this.seeding && this.landT && !this.viewTick) this.viewTick = Math.max(1, sim.tick);
    }
    sim.update(now);
    const frameS = this.lastNow ? Math.min((now - this.lastNow) / 1000, 0.25) : 0;
    this.lastNow = now;
    this.layer.update(sim, camera, viewportHeight, ground, lift, this.global, frameS * agentRate(speed));
    this.pops.update(sim, camera, this.tier.agentDistance, ground, this.global);
  }

  /**
   * A fly-to started (search, teleport). If it goes far, agents fade out, the worker seeds the
   * target view at equilibrium during the flight, and agents fade back in after landing, once the
   * seeded snapshot is here.
   */
  beginFlight(
    now: number,
    from: THREE.Vector3,
    to: THREE.Vector3,
    corners: [number, number][],
    pos: THREE.Vector3,
  ): void {
    if (!this.sim.ready || Math.hypot(to.x - from.x, to.z - from.z) < JUMP_MIN_M) return;
    const fp = { poly: corners, ahead: corners, aheadX: pos.x, aheadZ: pos.z };
    const v = this.setView(fp, { position: pos });
    this.pinned = { ...v, poly: [...v.poly], ahead: [...v.poly] };
    // a new jump while one runs carries on from the current presence instead of jumping back to 1
    this.jumpT = now - (1 - this.global) * JUMP_OUT_S * 1000;
    this.jumpTick = this.sim.tick;
    this.seeding = true;
    this.landT = 0;
    this.viewTick = 0;
    this.sim.region?.look(now, pos.x, pos.z, true);
    this.sim.jump(this.pinned);
  }

  /** The fly-to ended. */
  endFlight(now: number): void {
    if (!this.pinned) return;
    this.pinned = null;
    this.landT = now;
  }

  private xray = false;
  private lastNow = 0;

  get showsUnder(): boolean {
    return this.xray;
  }

  /** Show underground vehicles (metro, tunnels) through the ground, which turns see-through. */
  setXray(on: boolean): void {
    this.xray = on;
    XRAY.value = on ? 1 : 0;
    this.tunnels.setVisible(on);
    if (this.layer) this.layer.xray = on;
  }

  dispose(): void {
    this.sim.dispose();
    this.layer?.dispose();
    this.tunnels.dispose();
  }
}

function flatten(pts: [number, number][], out: number[]): void {
  out.length = 2 * pts.length;
  for (let i = 0; i < pts.length; i++) {
    out[2 * i] = pts[i]![0];
    out[2 * i + 1] = pts[i]![1];
  }
}
