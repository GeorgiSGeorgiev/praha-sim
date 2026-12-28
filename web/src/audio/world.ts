// What the soundscape hears of the running app: the arrays of the simulation and the layers, by reference.
import type { PerspectiveCamera } from 'three';
import { agentRate } from '../core/clock';
import { weekday } from '../core/fairs';
import type { SimClient } from '../render/agents/sim-client';
import type { AviationLayer } from '../render/aviation/layer';
import type { BirdsLayer } from '../render/birds/layer';
import type { BoatsLayer } from '../render/boats/layer';
import type { FairsLayer } from '../render/fairs/layer';
import { KIND } from '../sim/kinds';
import { EVENT, FIRE_ITEM } from '../sim/protocol';
import { isTram } from './emit-traffic';
import { ride } from './riding';
import { nowhere, type Ear, type SoundWorld } from './scene';
import type { Soundscape } from './soundscape';
import type { Surroundings } from './surroundings';

/** A place on a weir every so many metres. */
const WEIR_M = 30;
/** Seconds between two questions who drives with blue lights, and who closes the doors; asked while such vehicles are about. */
const BLUE_S = 1;
/** Hours in which people work on the building sites, Monday to Friday (estimate). */
const WORK_H = [7, 18] as const;

/** The air and the sky of the moment (the app keeps it up to date). */
export interface SoundAir {
  rain: number;
  wind: number;
  temp: number;
  /** Lying snow (cm), wet streets (0–1). */
  ground: number;
  wet: number;
  thunder: number;
}

export class SoundWorldView {
  private readonly w: SoundWorld;
  private readonly fairs: { id: string; kind: string; x: number; z: number; busy: number }[] = [];
  private readonly fires: { id: number; x: number; z: number; heat: number }[] = [];
  private readonly jets: {
    id: number;
    x: number;
    y: number;
    z: number;
    tx: number;
    tz: number;
    on: number;
  }[] = [];
  /** The jets of water as drawn (render/fx/spray-layer.ts), asked at every look. */
  water: ((out: SoundWorldView['jets']) => void) | null = null;
  private readonly works: { id: number; x: number; z: number }[] = [];
  private readonly air: {
    id: string;
    sound: 'jet' | 'rotor';
    x: number;
    y: number;
    z: number;
    power: number;
  }[] = [];
  private readonly sites: { id: string; x: number; z: number }[] = [];
  private blueT = 0;
  /** Asked in the app once their files are here. */
  places: ((out: { id: string; x: number; z: number }[]) => void) | null = null;
  private readonly ear: Ear = { x: 0, y: 0, z: 0, over: 0 };
  private readonly dir: [number, number, number] = [0, 0, -1];
  private rev = -1;
  private working = false;
  private readonly ask = (): SoundWorld => this.world();

  constructor(
    private readonly sim: SimClient,
    private readonly boats: BoatsLayer,
    private readonly birds: BirdsLayer,
    private readonly fairsLayer: FairsLayer,
    private readonly aviation: AviationLayer,
    private readonly around: Surroundings,
    ground: (x: number, z: number) => number,
  ) {
    const { fairs, fires, jets, works, air, sites } = this;
    this.w = { ...nowhere(sim), flocks: birds.flocks, fairs, fires, jets, works, air, sites, trees: around.trees, ground }; // prettier-ignore
  }

  /** The posts of the stops, once they are loaded (x, z each). */
  set stops(posts: readonly (readonly [number, number, ...unknown[]])[]) {
    const a = new Float32Array(posts.length * 2);
    posts.forEach((p, i) => a.set([p[0], p[1]], 2 * i));
    this.w.stops = a;
  }

  /** Which vehicles have their blue lights on, and which close their doors (only the simulation knows). */
  private askSim(): void {
    const { sim } = this;
    const now = performance.now() / 1000;
    if (now - this.blueT < BLUE_S) return;
    this.blueT = now;
    let any = false;
    let rails = false;
    for (let s = 0; s < sim.n && !(any && rails); s++) {
      const k = sim.kind[s]!;
      any ||= k === KIND.police || k === KIND.ambulance || k === KIND.fireEngine || k === KIND.ladder;
      rails ||= k === KIND.trainHead || isTram(k);
    }
    if (!rails) this.w.leaving = [];
    else void sim.query('doors').then((d) => (this.w.leaving = (d as number[] | null) ?? []));
    if (!any) this.w.blue = [];
    else void sim.query('blue').then((b) => (this.w.blue = (b as number[] | null) ?? []));
  }

  private world(): SoundWorld {
    const { w, sim } = this;
    this.askSim();
    this.around.look(this.ear.x, this.ear.z, this.ear.over);
    [w.woods, w.green, w.walls] = [this.around.woods, this.around.green, this.around.walls];
    w.ride = ride.value;
    this.jets.length = 0;
    this.water?.(this.jets);
    this.places?.(this.sites);
    if (!this.working) this.sites.length = 0;
    const F = this.boats.fleets;
    w.boats = F?.boats ?? [];
    w.river = this.birds.river;
    if (F && !w.weirs.length) {
      const at: { x: number; y: number; z: number; id: string }[] = [];
      F.file.weirs.forEach((d, k) => {
        for (let i = 0; i + 3 < d.p.length; i += 2) {
          const [ax, az, bx, bz] = [d.p[i]!, d.p[i + 1]!, d.p[i + 2]!, d.p[i + 3]!];
          const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / WEIR_M));
          for (let j = 0; j < n; j++)
            at.push({ x: ax + ((bx - ax) * (j + 0.5)) / n, y: d.y, z: az + ((bz - az) * (j + 0.5)) / n, id: `${k}` }); // prettier-ignore
        }
      });
      w.weirs = at;
    }
    this.fairsLayer.sounds(this.fairs);
    const A = this.aviation;
    this.air.length = 0;
    for (const p of A.planes)
      this.air.push({ id: `${p.id}`, sound: 'jet', x: p.x, y: p.y, z: p.z, power: p.up });
    if (A.heliT >= 0 && !Number.isNaN(A.ground))
      this.air.push({
        id: 'heli',
        sound: 'rotor',
        x: A.heli.x,
        y: A.ground + A.heli.up + 2,
        z: A.heli.z,
        power: A.heli.rotor * A.heli.on,
      });
    if (sim.eventsRev !== this.rev) {
      this.rev = sim.eventsRev;
      this.fires.length = this.works.length = 0;
      for (const e of sim.events) {
        if (e.kind === EVENT.fire)
          for (let i = 0; i + FIRE_ITEM <= e.items.length; i += FIRE_ITEM) {
            const heat = e.items[i + 1]!;
            if (heat > 0.05)
              this.fires.push({ id: e.items[i]!, x: e.items[i + 4]!, z: e.items[i + 5]!, heat });
          }
        if (e.kind === EVENT.waterMain && e.stage === 1) this.works.push({ id: e.id, x: e.x, z: e.z });
      }
    }
    return w;
  }

  /** Every frame, after the agents and the layers have moved. */
  hear(
    cam: PerspectiveCamera,
    air: SoundAir,
    sun: { day: number; month: number; hour: number },
    dt: number,
    time: number,
    speed: number,
    s: Soundscape,
  ): void {
    // prettier-ignore
    const e = cam.matrixWorld.elements;
    [this.ear.x, this.ear.y, this.ear.z] = [e[12]!, e[13]!, e[14]!];
    const g = this.w.ground(this.ear.x, this.ear.z);
    if (!Number.isNaN(g)) this.ear.over = Math.max(0, this.ear.y - g);
    [this.dir[0], this.dir[1], this.dir[2]] = [-e[8]!, -e[9]!, -e[10]!];
    const { w } = this;
    // (snow falls without a sound; what lies dulls the others)
    [w.rain, w.wind, w.temp, w.snow, w.wet] = [air.rain, air.wind, air.temp, air.ground, air.wet];
    [w.sun, w.month, w.hour] = [sun.day, sun.month, sun.hour];
    w.day = sun.day > 0 && sun.day < 1;
    this.working =
      weekday(Math.floor(time / 86_400_000)) < 6 && sun.hour >= WORK_H[0] && sun.hour < WORK_H[1];
    s.update(dt, time, speed > 0 ? agentRate(speed) : 0, this.ear, this.dir, air.thunder, this.ask);
  }
}
