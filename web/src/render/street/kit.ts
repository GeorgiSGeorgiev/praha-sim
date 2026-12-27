// The instanced batches of the street events: people, and one batch for each piece that is in play (made when it is
// first needed, so a parade costs a draw for each kind of costume and nothing else does).
import * as THREE from 'three';
import { type AgentKind, KIND, type KindLook, KIND_LOOK, kindLook } from '../../sim/kinds';
import { LIGHTS_DAY, lookMask, ModelBatch } from '../agents/batch';
import { carBody } from '../agents/car-bodies';
import { GeoBuilder } from '../agents/geo-builder';
import { palette } from '../agents/ped-look';
import { personShape } from '../agents/person-shape';
import { OPT_CARGO, OPT_POLICE, policeParts, rigidShape } from '../agents/service-shapes';
import { busShape, vanShape } from '../agents/vehicle-shapes';
import { CARRIED } from './carried';
import { COSTUMES } from './costumes';
import { type Dress, HEX, HOLD } from './looks';
import { BEASTS, OWN } from './parade-pieces';
import { FILM_PIECES } from './film/pieces';
import { SET_PIECES } from './set-pieces';

const PEOPLE = 2600;
const MOST = 700;
const FEW = 48;
const PUFFS = 420;
const DRAW = { ...COSTUMES, ...CARRIED, ...OWN, ...SET_PIECES, ...FILM_PIECES };
const COLORS = palette(HEX);
const MANY = new Set([...Object.keys(COSTUMES), ...Object.keys(CARRIED), 'snow']);
/** Vehicles that stand at a set or a protest. */
const VEHICLES: Record<string, [AgentKind, () => THREE.BufferGeometry, number]> = {
  truck: [KIND.truck, rigidShape, OPT_CARGO],
  van: [KIND.van, () => vanShape(KIND_LOOK[KIND.van]!), 0],
  police: [KIND.police, () => carBody(KIND.car, policeParts), OPT_POLICE],
  saloon: [KIND.saloon, () => carBody(KIND.saloon), 0],
  suv: [KIND.suv, () => carBody(KIND.suv), 0],
  liftback: [KIND.car, () => carBody(KIND.car), 0],
  sportRed: [KIND.sportRed, () => carBody(KIND.sportRed), 0],
  british: [KIND.classicBritish, () => carBody(KIND.classicBritish), 0],
  muscle: [KIND.muscle, () => carBody(KIND.muscle), 0],
  mini: [KIND.mini, () => carBody(KIND.mini), 0],
  bus: [KIND.bus, () => busShape(KIND_LOOK[KIND.bus]!), 0],
  sport: [KIND.sportSaloon, () => carBody(KIND.sportSaloon), 0],
};

const NOTHING: Dress['worn'] = [];
const POSE_STAND = 1;
const UNIT: KindLook = { length: 1, width: 1, height: 1, lift: 0, color: 0, sprite: 1 };

export class Kit {
  readonly people: ModelBatch;
  private readonly batches = new Map<string, ModelBatch>();
  private readonly ped = kindLook(KIND.ped);
  private readonly body: KindLook = { ...UNIT };
  private readonly at: KindLook = { ...UNIT };
  readonly time = { value: 0 };

  constructor(private readonly scene: THREE.Scene) {
    this.people = new ModelBatch(PEOPLE, 'street-people', personShape(this.ped.length, this.ped.width), {
      poses: true,
    });
    scene.add(this.people.mesh);
  }

  private batch(name: string): ModelBatch {
    let b = this.batches.get(name);
    if (b) return b;
    const v = VEHICLES[name];
    const beast = BEASTS[name];
    if (v) b = new ModelBatch(FEW, `street-${name}`, v[1]());
    else {
      const g = new GeoBuilder();
      (beast ? beast[1] : DRAW[name]!)(g);
      b = new ModelBatch(
        name === 'puff' ? PUFFS : MANY.has(name) ? MOST : FEW,
        `street-${name}`,
        g.build(1, beast ? beast[0] : 1, 1),
        { poses: !!beast },
      );
    }
    this.scene.add(b.mesh);
    this.batches.set(name, b);
    return b;
  }

  begin(): void {
    this.people.n = 0;
    for (const b of this.batches.values()) b.n = 0;
  }

  commit(): void {
    this.people.uTime.value = this.time.value;
    this.people.commit();
    for (const b of this.batches.values()) {
      b.uTime.value = this.time.value;
      b.commit();
    }
  }

  /** A piece at (x, y, z) along h, dissolved in by `hi`; `size` times as large, `wide` across, `high` up. */
  put(
    name: string,
    x: number,
    y: number,
    z: number,
    h: number,
    color: number,
    hi: number,
    mask = 0,
    size = 1,
    wide = size,
    high = size,
  ): void {
    const b = this.batch(name);
    if (hi <= 0.005 || b.n >= b.capacity) return;
    const v = VEHICLES[name];
    if (v) {
      b.push(kindLook(v[0]), x, y, z, h, COLORS, color, 0, hi, v[2]);
      return;
    }
    const at = this.at;
    at.length = size;
    at.width = wide;
    at.height = high;
    const beast = BEASTS[name];
    if (beast) at.height *= beast[0];
    b.push(at, x, y, z, h, COLORS, color, 0, hi, mask | LIGHTS_DAY);
  }

  /** An animal, its legs going at `rate` (rad/s; 0 stands). */
  beast(name: string, x: number, y: number, z: number, h: number, hi: number, rate: number): void {
    const b = this.batch(name);
    const n = b.n;
    this.put(name, x, y, z, h, 0, hi);
    if (b.n > n) b.setPose(9, n * 2.1, rate || 1, COLORS, 0, rate ? 1 : 0);
  }

  /** Someone dressed as `d`: `pose` standing, or walking with step phase `step` when it is given. */
  person(
    d: Dress,
    x: number,
    y: number,
    z: number,
    h: number,
    seed: number,
    hi: number,
    pose: number,
    step: number | null,
  ): void {
    const p = this.people;
    if (hi <= 0.005 || p.n >= PEOPLE) return;
    const look = this.body;
    // (a child is slighter, too)
    look.length = this.ped.length * (0.35 + 0.65 * d.size);
    look.width = this.ped.width * (0.35 + 0.65 * d.size);
    look.height = this.ped.height * d.size;
    p.push(look, x, y, z, h, COLORS, d.top, 0, hi, d.acc | lookMask(seed, false));
    if (d.hold === HOLD.up) p.setPose(8, step ?? seed * 1.7, 0, COLORS, d.legs, step === null ? 0 : 1);
    else if (step !== null) p.setPose(0, step, seed, COLORS, d.legs, d.hold === HOLD.chest ? 2 : 0);
    else
      p.setPose(
        d.hold === HOLD.chest ? 1 : pose,
        seed * 1.7,
        3.5 + (seed % 5) * 0.4,
        COLORS,
        d.legs,
        d.hold === HOLD.chest ? 2 : 0,
      );
    const s = look.height / 1.72;
    for (const [name, color, mask] of d.worn) this.put(name, x, y, z, h, color, hi, mask, s);
  }

  /** Someone of a scene in a pose of film-acts.ts, with what they wear. */
  actor(
    d: Dress,
    x: number,
    y: number,
    z: number,
    h: number,
    seed: number,
    hi: number,
    pose: number,
    phase: number,
    rate: number,
    style: number,
  ): void {
    const n = this.people.n;
    this.person(
      pose === 14 && style > 0.02 ? { ...d, worn: NOTHING } : d,
      x,
      y,
      z,
      h,
      seed,
      hi,
      POSE_STAND,
      null,
    );
    if (this.people.n > n) this.people.setPose(pose, phase, rate, COLORS, d.legs, style);
  }

  dispose(): void {
    for (const b of [this.people, ...this.batches.values()]) {
      b.mesh.removeFromParent();
      b.dispose();
    }
    this.batches.clear();
  }
}
