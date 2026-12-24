// What the soundscape hears of the running app: the arrays of the simulation and the layers, by reference.
import type { PerspectiveCamera } from 'three';
import { agentRate } from '../core/clock';
import type { SimClient } from '../render/agents/sim-client';
import type { AviationLayer } from '../render/aviation/layer';
import type { BirdsLayer } from '../render/birds/layer';
import type { BoatsLayer } from '../render/boats/layer';
import type { FairsLayer } from '../render/fairs/layer';
import { EVENT, FIRE_ITEM } from '../sim/protocol';
import type { Ear, SoundWorld } from './emitters';
import type { Soundscape } from './soundscape';

/** A place on a weir every so many metres. */
const WEIR_M = 30;

export class SoundWorldView {
  private readonly w: SoundWorld;
  private readonly fairs: { id: string; kind: string; x: number; z: number; busy: number }[] = [];
  private readonly fires: { id: number; x: number; z: number; heat: number }[] = [];
  private readonly works: { id: number; x: number; z: number }[] = [];
  private readonly air: {
    id: string;
    sound: 'jet' | 'rotor';
    x: number;
    y: number;
    z: number;
    power: number;
  }[] = [];
  private readonly ear: Ear = { x: 0, y: 0, z: 0, over: 0 };
  private readonly dir: [number, number, number] = [0, 0, -1];
  private rev = -1;
  private readonly ask = (): SoundWorld => this.world();

  constructor(
    private readonly sim: SimClient,
    private readonly boats: BoatsLayer,
    private readonly birds: BirdsLayer,
    private readonly fairsLayer: FairsLayer,
    private readonly aviation: AviationLayer,
    ground: (x: number, z: number) => number,
  ) {
    this.w = {
      agents: sim, boats: [], flocks: birds.flocks, weirs: [], river: null, fairs: this.fairs, fires: this.fires,
      works: this.works, air: this.air, ground, rain: 0, wind: 0, day: true,
    }; // prettier-ignore
  }

  private world(): SoundWorld {
    const { w, sim } = this;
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
    air: { drops: number; wind: number; day: number },
    dt: number,
    time: number,
    speed: number,
    thunder: number,
    s: Soundscape,
  ): void {
    // prettier-ignore
    const e = cam.matrixWorld.elements;
    [this.ear.x, this.ear.y, this.ear.z] = [e[12]!, e[13]!, e[14]!];
    const g = this.w.ground(this.ear.x, this.ear.z);
    if (!Number.isNaN(g)) this.ear.over = Math.max(0, this.ear.y - g);
    [this.dir[0], this.dir[1], this.dir[2]] = [-e[8]!, -e[9]!, -e[10]!];
    this.w.rain = air.drops; // (snow falls without a sound)
    this.w.wind = air.wind;
    this.w.day = air.day > 0 && air.day < 1;
    s.update(dt, time, speed > 0 ? agentRate(speed) : 0, this.ear, this.dir, thunder, this.ask);
  }
}
