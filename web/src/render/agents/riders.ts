// People on two wheels: the vehicle (bike-shapes.ts) and its rider, who is an ordinary person of the
// people batch in the riding pose (batch.ts, pose 9: pushing it … 10: riding). Getting on and off eases
// between the two, and the pedals turn with the distance ridden.
import { KIND, KIND_LOOK, kindLook, type KindLook } from '../../sim/kinds';
import { ModelBatch } from './batch';
import { bikeShape, motoShape, OPT_BICYCLE, OPT_ESCOOTER, OPT_MOPED, OPT_MOTORCYCLE } from './bike-shapes';

/** Pose id of someone pushing a two-wheeler; + 1 riding it. */
export const POSE_RIDE = 9;
/** Playing a guitar. */
export const POSE_PLAY = 11;
/** What they ride (aPose.z): the shader's places for hips, feet and hands. */
const STYLE = { bicycle: 0, motorcycle: 1, moped: 2, escooter: 3 } as const;
/** Getting on or off (1/s). */
const MOUNT_RATE = 1.6;
/** Radians of the cranks per metre ridden (about 5 m a turn). */
const CRANK = (2 * Math.PI) / 5;

export class Riders {
  /** Bicycles and e-scooters; motorcycles and mopeds. */
  readonly bikes: ModelBatch;
  readonly motos: ModelBatch;
  private readonly id: Uint32Array;
  /** 0 pushing … 1 riding. */
  private readonly on: Float32Array;
  private readonly phase: Float32Array;
  private readonly lx: Float32Array;
  private readonly lz: Float32Array;
  /** Of the rider just looked up. */
  pose = 0;
  crank = 0;
  style = 0;

  constructor(capacity: number) {
    const cap = Math.min(capacity, 1024);
    this.bikes = new ModelBatch(cap, 'agents-d-bike', bikeShape(KIND_LOOK[KIND.bicycle]!));
    this.motos = new ModelBatch(cap, 'agents-d-moto', motoShape(KIND_LOOK[KIND.motorcycle]!));
    this.id = new Uint32Array(capacity);
    this.on = new Float32Array(capacity);
    this.phase = new Float32Array(capacity);
    this.lx = new Float32Array(capacity);
    this.lz = new Float32Array(capacity);
  }

  begin(): void {
    this.bikes.n = this.motos.n = 0;
  }

  /** The rider in slot s this frame: sets pose, crank and style. */
  look(s: number, id: number, k: number, riding: boolean, x: number, z: number, dt: number): void {
    const want = riding ? 1 : 0;
    if (this.id[s] !== id) {
      this.id[s] = id;
      this.on[s] = want;
      this.phase[s] = (id % 97) * 0.37;
    } else {
      const d = want - this.on[s]!;
      const m = MOUNT_RATE * dt;
      this.on[s] = this.on[s]! + Math.max(-m, Math.min(m, d));
      const dx = x - this.lx[s]!;
      const dz = z - this.lz[s]!;
      const go = Math.sqrt(dx * dx + dz * dz);
      if (go < 5) this.phase[s] = (this.phase[s]! + go * (riding ? CRANK : 4.4)) % (2 * Math.PI);
    }
    this.lx[s] = x;
    this.lz[s] = z;
    const t = this.on[s]!;
    this.pose = POSE_RIDE + t * t * (3 - 2 * t);
    this.crank = this.phase[s]!;
    this.style =
      k === KIND.motorcycle
        ? STYLE.motorcycle
        : k === KIND.moped
          ? STYLE.moped
          : k === KIND.escooter
            ? STYLE.escooter
            : STYLE.bicycle;
  }

  /** The vehicle under the rider. */
  push(
    k: number,
    x: number,
    y: number,
    z: number,
    h: number,
    colors: Float32Array,
    ci: number,
    share: number,
    mask: number,
  ): void {
    const moto = k === KIND.motorcycle || k === KIND.moped;
    const b = moto ? this.motos : this.bikes;
    if (b.n >= b.capacity) return;
    const opt = moto
      ? k === KIND.moped
        ? OPT_MOPED
        : OPT_MOTORCYCLE
      : k === KIND.escooter
        ? OPT_ESCOOTER
        : OPT_BICYCLE;
    b.push(moto ? MOTO : BIKE, x, y, z, h, colors, ci, 0, share, opt | mask);
  }

  commit(): void {
    this.bikes.commit();
    this.motos.commit();
  }

  dispose(): void {
    this.bikes.dispose();
    this.motos.dispose();
  }
}

/** The box each batch's shape was built in. */
const BIKE: KindLook = kindLook(KIND.bicycle);
const MOTO: KindLook = kindLook(KIND.motorcycle);
/** A rider is drawn at the size of any person. */
export const RIDER: KindLook = kindLook(KIND.ped + 1);
