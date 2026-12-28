// Dogs on their leads, prams and buskers' guitars: small batches beside the people, drawn for the few who have
// one. How dogs and prams move: followers.ts.
import * as THREE from 'three';
import { KIND, kindLook, type KindLook } from '../../sim/kinds';
import { ModelBatch } from './batch';
import { LEAD_HAND, POSE_DOG } from './person-pose';
import { Followers } from './followers';
import { fixed, GeoBuilder } from './geo-builder';
import { palette } from './ped-look';
import { ACC_DOG, ACC_GUITAR, ACC_PRAM, personShape } from './person-shape';

/** aPose.x of a dog, and aPose.z of a person with both hands on a pram (person-pose.ts). */
export const HOLDS_PRAM = 3;
/** ... or sits on the ground. */
export const SITS_LOW = 5;
/** ... or on a stair, the feet two steps down. */
export const SITS_STEP = 6;
const TROT = 11;
/** A picnic blanket (m), and where it lies: so far before who sits at it (sim/peds/seat-places.ts PICNIC_R). */
const BLANKET: KindLook = { length: 1.9, width: 1.6, height: 0.3, lift: 0.015, color: 0, sprite: 0 };
const PICNIC_R = 0.95;
const BLANKETS = palette([0xa8332f, 0x2f5a86, 0x3f6f4a, 0xc58b2a, 0x7a3f63]);
const PICNICS_MOST = 128;

const DOG: KindLook = { length: 1, width: 0.3, height: 0.66, lift: 0, color: 0, sprite: 0 };
const PRAM: KindLook = { length: 1, width: 0.6, height: 1.05, lift: 0, color: 0, sprite: 0 };
/** Coats (estimate). */
const COATS = palette([0x5b4128, 0x2a2320, 0xb08d5c, 0xe6dccb, 0x7a5a3a, 0x3a3a3e, 0xc7a372]);
const HOODS = palette([0x23272d, 0x3d4f63, 0x6b3038, 0x4c5a45, 0x23272d, 0x8a8378]);
/** The fist that holds the lead: beside and a little before the owner (m). */
const HAND = { ahead: LEAD_HAND[0] + 0.03, side: LEAD_HAND[2] + 0.01, y: LEAD_HAND[1] - 0.03 };
const NECK_Y = 0.5;

/** A dog in metres, its nose to +x: four legs (groups 1, 2 swing), head and ears (5), a tail (8). */
export function dogShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, null, 0, 0);
  b.taper(-0.32, 0.3, 0.27, 0.48, -0.09, 0.09, 0.94, 0.8);
  b.taper(0.12, 0.33, 0.25, 0.5, -0.1, 0.1, 0.8, 0.8);
  for (const [x, z, grp] of [
    [-0.25, -0.06, 1],
    [0.22, 0.06, 1],
    [-0.25, 0.06, 2],
    [0.22, -0.06, 2],
  ] as const) {
    // prettier-ignore
    b.set(0.86, null, 0, grp);
    b.taper(x - 0.03, x + 0.03, 0, 0.3, z - 0.025, z + 0.025, 1.35);
  }
  b.set(1, null, 0, 5);
  b.beam([0.25, 0.42, 0], [0.38, 0.56, 0], 0.11);
  b.box(0.31, 0.47, 0.5, 0.63, -0.065, 0.065);
  b.set(0.8, null, 0, 5);
  b.box(0.46, 0.57, 0.5, 0.57, -0.035, 0.035);
  b.set(0.7, null, 0, 5);
  for (const z of [-0.07, 0.07]) b.box(0.33, 0.38, 0.55, 0.66, z - 0.015, z + 0.015);
  b.set(1, fixed(0x15110f), 0, 5);
  b.box(0.565, 0.585, 0.54, 0.57, -0.018, 0.018);
  b.set(1, fixed(0xa8322c), 0, 5);
  b.box(0.27, 0.32, 0.44, 0.53, -0.07, 0.07); // the collar
  b.set(0.92, null, 0, 8);
  b.beam([-0.31, 0.45, 0], [-0.47, 0.6, 0], 0.035);
  return b.build(DOG.length, DOG.height, DOG.width);
}

/** A pram in metres, its handle towards −x; the instance's colour is its hood and body. */
export function pramShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, null);
  b.taper(-0.36, 0.42, 0.45, 0.72, -0.2, 0.2, 1.12, 1.18); // the carrycot
  b.set(0.8, null);
  b.prism([[-0.02, 0.72], [-0.4, 0.72], [-0.37, 0.95], [-0.2, 1.04], [-0.04, 0.98]], -0.235, 0.235); // prettier-ignore
  b.set(1, fixed(0xd9d3c4));
  b.box(-0.02, 0.43, 0.72, 0.745, -0.22, 0.22); // a blanket
  b.set(1, fixed(0x8d9296));
  for (const z of [-0.24, 0.24]) {
    b.beam([-0.38, 0.14, z], [0.3, 0.5, z], 0.025);
    b.beam([0.38, 0.14, z], [-0.5, 1.0, z], 0.025);
  }
  b.set(1, fixed(0x17181a));
  b.box(-0.53, -0.49, 0.98, 1.02, -0.26, 0.26); // the handle
  for (const x of [-0.38, 0.38]) for (const z of [-0.26, 0.26]) b.wheel(x, 0.14, 0.14, z - 0.02, z + 0.02, 8);
  return b.build(PRAM.length, PRAM.height, PRAM.width);
}

/** A blanket in the instance's colour with pale stripes, a basket, a bottle, plates and bread on it. */
export function blanketShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const [L, W] = [BLANKET.length / 2, BLANKET.width / 2];
  b.set(1, null);
  b.box(-L, L, 0, 0.02, -W, W);
  b.set(1, fixed(0xe9e1d0));
  for (const x of [-0.62, 0, 0.62]) b.box(x - 0.05, x + 0.05, 0.02, 0.024, -W, W);
  for (const z of [-0.45, 0.45]) b.box(-L, L, 0.02, 0.0245, z - 0.04, z + 0.04);
  b.set(1, fixed(0x9a6b38));
  b.taper(-0.22, 0.16, 0.02, 0.22, -0.14, 0.12, 1.1, 1.1);
  b.set(1, fixed(0xf4f1ea));
  for (const [x, z] of [[0.36, 0.16], [-0.05, -0.38], [0.02, 0.36]] as const) b.box(x - 0.1, x + 0.1, 0.024, 0.036, z - 0.1, z + 0.1); // prettier-ignore
  b.set(1, fixed(0xb9803f));
  b.box(0.3, 0.42, 0.036, 0.08, 0.12, 0.2);
  b.set(1, fixed(0x2f5b34));
  b.box(0.27, 0.34, 0.02, 0.28, -0.16, -0.09);
  return b.build(BLANKET.length, BLANKET.height, BLANKET.width);
}

/** From the hand (−x) down to the collar (+x); stretched to the distance between them. */
function leadShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0x2a1a14));
  const sag = (t: number): number => HAND.y + (NECK_Y - HAND.y) * t - 0.22 * t * (1 - t);
  for (let k = 0; k < 4; k++) b.beam([k / 4 - 0.5, sag(k / 4), 0], [(k + 1) / 4 - 0.5, sag((k + 1) / 4), 0], 0.016); // prettier-ignore
  return b.build(1, 1, 1);
}

export class Companions {
  readonly dogs: ModelBatch;
  private readonly leads: ModelBatch;
  private readonly prams: ModelBatch;
  private readonly guitars: ModelBatch;
  private readonly blankets: ModelBatch;
  /** The picnics of this frame: x, y, z, how far the blanket has faded in. */
  private readonly picnics = new Float32Array(PICNICS_MOST * 4);
  private picnicN = 0;
  readonly list: readonly ModelBatch[];
  private readonly follow: Followers;
  private readonly lead: KindLook = { ...DOG, length: 1, width: 1, height: 1 };
  private dt = 0;
  /** The dogs drawn now: whose, where (x, y, z), standing 0 … trotting 1. */
  readonly dogOwner: Uint32Array;
  readonly dogAt: Float32Array;
  readonly dogGait: Float32Array;

  constructor(capacity: number, slots: number) {
    this.dogOwner = new Uint32Array(capacity);
    this.dogAt = new Float32Array(capacity * 3);
    this.dogGait = new Float32Array(capacity);
    const ped = kindLook(KIND.ped);
    this.dogs = new ModelBatch(capacity, 'agents-dogs', dogShape(), { poses: true });
    this.leads = new ModelBatch(capacity, 'agents-leads', leadShape());
    this.prams = new ModelBatch(capacity, 'agents-prams', pramShape());
    this.guitars = new ModelBatch(64, 'agents-guitars', personShape(ped.length, ped.width, true));
    this.blankets = new ModelBatch(PICNICS_MOST, 'agents-blankets', blanketShape());
    this.list = [this.dogs, this.leads, this.prams, this.guitars, this.blankets];
    this.follow = new Followers(slots);
  }

  /** `t`: the walk clock, `dt`: seconds since the last frame (0 while paused). */
  begin(t: number, dt: number): void {
    for (let i = 0; i < this.list.length; i++) this.list[i]!.n = 0;
    this.picnicN = 0;
    this.dogs.uTime.value = t;
    this.dt = Math.min(dt, 0.25);
    this.follow.begin(this.dt);
  }

  /** The way a person in slot s is drawn facing: with a pram they come round with it. */
  heading(s: number, id: number, mask: number, x: number, z: number, h: number): number {
    return mask & ACC_PRAM ? this.follow.pram(s, id, x, z, h, this.dt) : h;
  }

  /** What a person drawn at (x, y, z) facing h has with them, `f`: how far they have faded in. */
  put(
    s: number,
    id: number,
    mask: number,
    look: KindLook,
    x: number,
    y: number,
    z: number,
    h: number,
    f: number,
  ): void {
    const c = Math.cos(h);
    const n = Math.sin(h);
    if (mask & ACC_DOG && this.dogs.n < this.dogs.capacity) {
      const F = this.follow;
      F.dog(s, id, x, z, h, this.dt);
      const [dx, dz, dh] = [F.x[s]!, F.z[s]!, F.h[s]!];
      const coat = (id >> 3) % (COATS.length / 3);
      const i = this.dogs.n;
      this.dogOwner[i] = id;
      this.dogGait[i] = F.gait[s]!;
      [this.dogAt[3 * i], this.dogAt[3 * i + 1], this.dogAt[3 * i + 2]] = [dx, y, dz];
      this.dogs.push(DOG, dx, y, dz, dh, COATS, coat, 0, f);
      this.dogs.setPose(POSE_DOG, (id % 89) * 0.4, TROT, COATS, coat, F.gait[s]!);
      const hx = x + c * HAND.ahead - n * HAND.side;
      const hz = z + n * HAND.ahead + c * HAND.side;
      const nx = dx + Math.cos(dh) * 0.29;
      const nz = dz + Math.sin(dh) * 0.29;
      this.lead.length = Math.max(0.05, Math.hypot(nx - hx, nz - hz));
      this.leads.push(
        this.lead,
        (hx + nx) / 2,
        y,
        (hz + nz) / 2,
        Math.atan2(nz - hz, nx - hx),
        COATS,
        0,
        0,
        f,
      );
    }
    if (mask & ACC_PRAM && this.prams.n < this.prams.capacity)
      this.prams.push(PRAM, x + c * 0.86, y, z + n * 0.86, h, HOODS, (id >> 3) % (HOODS.length / 3), 0, f);
    if (mask & ACC_GUITAR && this.guitars.n < this.guitars.capacity)
      this.guitars.push(look, x, y, z, h, COATS, 0, 0, f, mask);
  }

  /** Somebody sits on the grass at (x, y, z) facing h: the blanket lies before them, one for all round it. */
  picnic(x: number, y: number, z: number, h: number, f: number): void {
    const [cx, cz] = [x + Math.cos(h) * PICNIC_R, z + Math.sin(h) * PICNIC_R];
    const B = this.picnics;
    for (let k = 0; k < this.picnicN; k++)
      if (Math.abs(B[4 * k]! - cx) + Math.abs(B[4 * k + 2]! - cz) < 0.8) {
        B[4 * k + 3] = Math.max(B[4 * k + 3]!, f);
        return;
      }
    if (this.picnicN >= PICNICS_MOST) return;
    const o = 4 * this.picnicN++;
    B[o] = cx;
    B[o + 1] = y;
    B[o + 2] = cz;
    B[o + 3] = f;
  }

  commit(): void {
    const B = this.picnics;
    for (let k = 0; k < this.picnicN; k++) {
      const [x, y, z] = [B[4 * k]!, B[4 * k + 1]!, B[4 * k + 2]!];
      const q = Math.abs(Math.round(x) * 7 + Math.round(z) * 13); // (its colour and the way it lies)
      this.blankets.push(BLANKET, x, y, z, (q % 32) * 0.196, BLANKETS, q % (BLANKETS.length / 3), 0, B[4 * k + 3]!); // prettier-ignore
    }
    for (let i = 0; i < this.list.length; i++) this.list[i]!.commit();
  }

  dispose(): void {
    for (const b of this.list) b.dispose();
  }
}
