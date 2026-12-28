// People drawn by the hundred: with every fold and finger near the camera, plainer farther off (where they are some 40
// pixels high), a bare outline from where they are 18, the one dissolving into the other. Used like a ModelBatch: push, then setPose; `eye` first.
import * as THREE from 'three';
import type { KindLook } from '../../sim/kinds';
import { ModelBatch } from './batch';
import { modelShare } from './blend';
import { personShape, plainPersonShape, tinyPersonShape } from './person-shape';

/** The plain ones begin here (m), over a band of twice this width. */
const PLAIN_M = 48;
const PLAIN_BAND = 12;
/** ... and the outlines here. */
const TINY_M = 125;
const TINY_BAND = 20;

export class PeopleBatch {
  readonly near: ModelBatch;
  readonly far: ModelBatch;
  readonly tiny: ModelBatch;
  /** Where they are looked at from; set before the first push of a frame. */
  readonly eye = new THREE.Vector3();
  /** How many people (one who changes over is in both batches). */
  private count = 0;
  /** Who was pushed last: in which batches. */
  private inNear = false;
  private inFar = false;
  private inTiny = false;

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
    this.tiny = new ModelBatch(capacity, `${name}-tiny`, tinyPersonShape(size.length, size.width, robes), poses); // prettier-ignore
    this.far.uTime = this.tiny.uTime = this.near.uTime;
  }

  get meshes(): THREE.InstancedMesh[] {
    return [this.near.mesh, this.far.mesh, this.tiny.mesh];
  }

  get uTime(): { value: number } {
    return this.near.uTime;
  }

  get n(): number {
    return this.count;
  }

  /** The batch that holds the person pushed last. */
  get last(): ModelBatch {
    return this.inNear ? this.near : this.inFar ? this.far : this.tiny;
  }

  clear(): void {
    this.count = this.near.n = this.far.n = this.tiny.n = 0;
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
    const d = Math.hypot(x - e.x, y - e.y, z - e.z);
    const share = modelShare(d, PLAIN_M, PLAIN_BAND);
    const rest = modelShare(d, TINY_M, TINY_BAND);
    this.inNear = share > 0.001;
    this.inTiny = rest < 0.999;
    this.inFar = share < 0.999 && rest > 0.001;
    // (the two bands lie apart: at most two of them share a person)
    const cut = lo + (hi - lo) * (this.inNear ? share : rest);
    if (this.inNear) this.near.push(look, x, y, z, h, colors, k, lo, this.inFar ? cut : hi, mask);
    if (this.inFar) this.far.push(look, x, y, z, h, colors, k, this.inNear ? cut : lo, this.inTiny ? cut : hi, mask); // prettier-ignore
    if (this.inTiny) this.tiny.push(look, x, y, z, h, colors, k, this.inFar ? cut : lo, hi, mask);
    this.count++;
  }

  setPose(pose: number, offset: number, rate: number, colors: Float32Array, k: number, style = 0): void {
    if (this.inNear) this.near.setPose(pose, offset, rate, colors, k, style);
    if (this.inFar) this.far.setPose(pose, offset, rate, colors, k, style);
    if (this.inTiny) this.tiny.setPose(pose, offset, rate, colors, k, style);
  }

  commit(): void {
    this.near.commit();
    this.far.commit();
    this.tiny.commit();
  }

  dispose(): void {
    for (const b of [this.near, this.far, this.tiny]) {
      b.mesh.removeFromParent();
      b.dispose();
    }
  }
}
