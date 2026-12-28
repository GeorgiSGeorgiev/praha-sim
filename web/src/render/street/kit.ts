// The instanced batches of the street events: people, and one batch for each piece that is in play (made when it is
// first needed, so a parade costs a draw for each kind of costume and nothing else does).
import * as THREE from 'three';
import { GRIP, HELD, hangsFrom } from '../../core/acting/held';
import { womanOf } from '../../core/skin';
import { type AgentKind, KIND, type KindLook, KIND_LOOK, kindLook } from '../../sim/kinds';
import { LIGHTS_DAY, ModelBatch } from '../agents/batch';
import { carBody } from '../agents/car-bodies';
import { GeoBuilder } from '../agents/geo-builder';
import { POSE_DOG, POSE_THING } from '../agents/person-pose';
import { addRig, beginRigs, POSE_RIG } from '../agents/rig-table';
import type { Rig } from '../../core/acting/rig';
import { palette } from '../agents/ped-look';
import { PeopleBatch } from '../agents/people-batch';
import { bodyOf, clothesOf, LONG_HAIR, TIED_HAIR } from '../agents/wardrobe';
import { OPT_CARGO, OPT_POLICE, policeParts, rigidShape } from '../agents/service-shapes';
import { busShape, vanShape } from '../agents/vehicle-shapes';
import { CARRIED } from './carried';
import { COSTUMES } from './costumes';
import { type Dress, HEX, HOLD, RAISE } from './looks';
import { BEASTS, OWN } from './parade-pieces';
import { ARMS } from './film/arms';
import { FILM_PIECES } from './film/pieces';
import { SET_PIECES } from './set-pieces';

const PEOPLE = 2600;
const MOST = 700;
const FEW = 48;
const PUFFS = 420;
const DRAW = { ...COSTUMES, ...CARRIED, ...OWN, ...SET_PIECES, ...FILM_PIECES, ...ARMS };
const COLORS = palette(HEX);
const MANY = new Set([...Object.keys(COSTUMES), ...Object.keys(CARRIED), 'snow']);
/** What people wear and hold: built round a person, so it goes along with every pose. */
const WORN = new Set([
  ...Object.keys(COSTUMES),
  ...Object.keys(CARRIED),
  'lightbrella',
  ...Object.keys(ARMS),
]);
WORN.delete('flake');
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
  coupe: [KIND.coupe, () => carBody(KIND.coupe), 0],
  mini: [KIND.mini, () => carBody(KIND.mini), 0],
  bus: [KIND.bus, () => busShape(KIND_LOOK[KIND.bus]!), 0],
  sport: [KIND.sportSaloon, () => carBody(KIND.sportSaloon), 0],
};

const POSE_STAND = 1;
const POSE_UP = 8;
const POSE_AIM = 12;
const UNIT: KindLook = { length: 1, width: 1, height: 1, lift: 0, color: 0, sprite: 1 };

export class Kit {
  readonly people: PeopleBatch;
  private readonly batches = new Map<string, ModelBatch>();
  private readonly ped = kindLook(KIND.ped);
  private readonly body: KindLook = { ...UNIT };
  private readonly at: KindLook = { ...UNIT };
  readonly time = { value: 0 };

  constructor(private readonly scene: THREE.Scene) {
    this.people = new PeopleBatch(PEOPLE, 'street-people', this.ped, true);
    scene.add(...this.people.meshes);
  }

  private batch(name: string): ModelBatch {
    let b = this.batches.get(name);
    if (b) return b;
    const v = VEHICLES[name];
    const beast = BEASTS[name];
    if (v) b = new ModelBatch(FEW, `street-${name}`, v[1]());
    else {
      const g = new GeoBuilder();
      const draw = beast ? beast[1] : DRAW[name]!;
      const h = HELD[name];
      // (what is held is built round the fist)
      if (h)
        g.within([GRIP[0] - h.grip[0], GRIP[1] - h.grip[1], (h.group === 9 ? -1 : 1) * GRIP[2] - h.grip[2]], h.group, draw); // prettier-ignore
      else draw(g);
      b = new ModelBatch(
        name === 'puff' ? PUFFS : MANY.has(name) ? MOST : FEW,
        `street-${name}`,
        WORN.has(name) ? g.build(this.ped.length, 1.72, this.ped.width) : g.build(1, beast ? beast[0] : 1, 1),
        { poses: !!beast || WORN.has(name) },
      );
    }
    this.scene.add(b.mesh);
    this.batches.set(name, b);
    return b;
  }

  begin(eye: THREE.Vector3): void {
    this.people.clear();
    this.people.eye.copy(eye);
    beginRigs();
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
    this.last = null;
    if (hi <= 0.005 || b.n >= b.capacity) return;
    this.last = b;
    const v = VEHICLES[name];
    if (v) {
      b.push(kindLook(v[0]), x, y, z, h, COLORS, color, 0, hi, v[2] | mask);
      return;
    }
    const at = this.at;
    at.length = size;
    at.width = wide;
    at.height = high;
    const beast = BEASTS[name];
    if (beast) at.height *= beast[0];
    const worn = WORN.has(name);
    if (worn) {
      at.length *= this.ped.length;
      at.width *= this.ped.width;
      at.height *= 1.72;
    }
    b.push(at, x, y, z, h, COLORS, color, 0, hi, mask | LIGHTS_DAY);
    if (worn) b.setPose(POSE_THING, 0, 0, COLORS, color);
  }

  /** An animal, its legs going at `rate` (rad/s; 0 stands). */
  beast(name: string, x: number, y: number, z: number, h: number, hi: number, rate: number): void {
    const b = this.batch(name);
    const n = b.n;
    this.put(name, x, y, z, h, 0, hi);
    if (b.n > n) b.setPose(POSE_DOG, n * 2.1, rate || 1, COLORS, 0, rate ? 1 : 0);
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
    const chest = d.hold === HOLD.chest;
    const style = chest ? 2 : hangsFrom(d.worn.map((w) => w[0])) === 'right' ? 4 : 0;
    // (a loudhailer in one hand, not a phone in both)
    const say = d.raise === RAISE.horn ? 1 : 0;
    if (d.hold === HOLD.up)
      this.actor(d, x, y, z, h, seed, hi, POSE_UP, step ?? seed * 1.7, 0, step === null ? 0 : 1);
    else if (step !== null) this.actor(d, x, y, z, h, seed, hi, 0, step, seed, style);
    else {
      const rate = 3.5 + (seed % 5) * 0.4;
      this.actor(d, x, y, z, h, seed, hi, style ? POSE_STAND : pose, seed * 1.7, rate, style || say);
    }
  }

  /** Someone in a pose of person-pose.ts with its phase, rate and style; what they wear goes along. */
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
    const p = this.people;
    if (hi <= 0.005 || p.n >= PEOPLE) return;
    const woman = d.woman ?? womanOf(seed);
    const look = this.body;
    // (a child is slighter, too)
    const size = d.size * (woman ? 0.95 : 1);
    look.length = this.ped.length * (0.35 + 0.65 * size);
    look.width = this.ped.width * (0.35 + 0.65 * size);
    look.height = this.ped.height * size;
    let body = bodyOf(seed, false, false, woman);
    if (d.hair !== undefined) body = (body & ~(LONG_HAIR | TIED_HAIR)) | d.hair;
    const mask = d.acc | body | (d.free ? clothesOf(seed, woman) : 0);
    p.push(look, x, y, z, h, COLORS, d.top, 0, hi, mask);
    p.setPose(pose, phase, rate, COLORS, d.legs, style);
    for (const [name, color, bits] of d.worn) this.wear(name, color, bits, x, y, z, h, hi);
    if (pose === POSE_AIM) this.wear('pistol', 0, 0, x, y, z, h, hi);
  }

  /** Someone who plays: the body as it was worked out (core/acting), and what they have in the hand. */
  player(
    d: Dress,
    x: number,
    y: number,
    z: number,
    h: number,
    seed: number,
    hi: number,
    rig: Rig,
    held: readonly string[],
  ): void {
    const row = hi > 0.005 ? addRig(rig) : -1;
    if (row < 0) return;
    this.actor(d, x, y, z, h, seed, hi, POSE_RIG, row, 0, 0);
    for (const k of held) this.wear(k, 0, 0, x, y, z, h, hi);
  }
  /** How large they are against a person of 1.72 m, as `actor` draws them. */
  sizeOf(d: Dress, seed: number): { wide: number; high: number } {
    const size = d.size * ((d.woman ?? womanOf(seed)) ? 0.95 : 1);
    return { wide: 0.35 + 0.65 * size, high: size * (this.ped.height / 1.72) };
  }

  /** How high a vehicle is (m). */
  highOf(name: string): number {
    const v = VEHICLES[name];
    return v ? kindLook(v[0]).height + kindLook(v[0]).lift : 1.5;
  }

  /** Half as long and wide as a piece is on the ground (m). */
  halfOf(name: string): { long: number; wide: number } {
    let q = this.halves.get(name);
    if (!q) {
      const v = VEHICLES[name];
      const g = this.batch(name).mesh.geometry;
      g.computeBoundingBox();
      const b = g.boundingBox!;
      q = v
        ? { long: kindLook(v[0]).length / 2, wide: kindLook(v[0]).width / 2 }
        : { long: Math.max(-b.min.x, b.max.x), wide: Math.max(-b.min.z, b.max.z) };
      this.halves.set(name, q);
    }
    return q;
  }
  private readonly halves = new Map<string, { long: number; wide: number }>();

  /** The piece put last leans: up in front, over to the right (rad). */
  tilt(name: string, up: number, over: number): void {
    const b = this.batches.get(name);
    if (b && b.n && this.last === b) b.tiltLast(up, over);
  }
  private last: ModelBatch | null = null;

  /** A piece on the person just drawn, in the same pose. */
  private wear(
    name: string,
    color: number,
    bits: number,
    x: number,
    y: number,
    z: number,
    h: number,
    hi: number,
  ): void {
    // prettier-ignore
    const b = this.batch(name);
    if (b.n >= b.capacity) return;
    // (a suit of armour is not narrowed as a body is)
    b.push(this.body, x, y, z, h, COLORS, color, 0, hi, bits | LIGHTS_DAY);
    b.samePose(this.people.last);
  }

  dispose(): void {
    this.people.dispose();
    for (const b of this.batches.values()) {
      b.mesh.removeFromParent();
      b.dispose();
    }
    this.batches.clear();
  }
}
