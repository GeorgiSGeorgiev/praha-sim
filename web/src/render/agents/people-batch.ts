// People drawn by the hundred: with every fold and finger near the camera, plainer farther off (where they are some 40
// pixels high), the one dissolving into the other. Used like a ModelBatch: push, then setPose; `eye` first.
import * as THREE from 'three';
import type { KindLook } from '../../sim/kinds';
import { ModelBatch } from './batch';
import { modelShare } from './blend';
import { personShape, plainPersonShape } from './person-shape';

/** The plain ones begin here (m), over a band of twice this width. */
const PLAIN_M = 48;
const PLAIN_BAND = 12;

export class PeopleBatch {
  readonly near: ModelBatch;
  readonly far: ModelBatch;
  /** Where they are looked at from; set before the first push of a frame. */
  readonly eye = new THREE.Vector3();
  /** How many people (one who changes over is in both batches). */
  private count = 0;
  /** Who was pushed last: in the near batch, in the far one. */
  private inNear = false;
  private inFar = false;

  /** `robes`: with the gown to the ground, for those who dress up. */
  constructor(
    readonly capacity: number,
    name: string,
    size: { length: number; width: number },
    robes = false,
  ) {
    const poses = { poses: true };
    this.near = new ModelBatch(capacity, name, personShape(size.length, size.width, false, null, robes), poses); // prettier-ignore
    this.far = new ModelBatch(capacity, `${name}-far`, plainPersonShape(size.length, size.width, robes), poses); // prettier-ignore
    this.far.uTime = this.near.uTime;
  }

  get meshes(): THREE.InstancedMesh[] {
    return [this.near.mesh, this.far.mesh];
  }

  get uTime(): { value: number } {
    return this.near.uTime;
  }

  get n(): number {
    return this.count;
  }

  /** The batch that holds the person pushed last. */
  get last(): ModelBatch {
    return this.inNear ? this.near : this.far;
  }

  clear(): void {
    this.count = this.near.n = this.far.n = 0;
  }

  push(
    look: KindLook,
    x: number,
    y: number,
    z: number,
    h: number,
    colors: Float32Array,
    k: number,
    lo: number,
    hi: number,
    mask = 0,
  ): void {
    const e = this.eye;
    const share = modelShare(Math.hypot(x - e.x, y - e.y, z - e.z), PLAIN_M, PLAIN_BAND);
    const cut = lo + (hi - lo) * share;
    this.inFar = share < 0.999;
    this.inNear = !this.inFar || share > 0.001;
    if (this.inNear) this.near.push(look, x, y, z, h, colors, k, lo, this.inFar ? cut : hi, mask);
    if (this.inFar) this.far.push(look, x, y, z, h, colors, k, this.inNear ? cut : lo, hi, mask);
    this.count++;
  }

  setPose(pose: number, offset: number, rate: number, colors: Float32Array, k: number, style = 0): void {
    if (this.inNear) this.near.setPose(pose, offset, rate, colors, k, style);
    if (this.inFar) this.far.setPose(pose, offset, rate, colors, k, style);
  }

  commit(): void {
    this.near.commit();
    this.far.commit();
  }

  dispose(): void {
    for (const b of [this.near, this.far]) {
      b.mesh.removeFromParent();
      b.dispose();
    }
  }
}
