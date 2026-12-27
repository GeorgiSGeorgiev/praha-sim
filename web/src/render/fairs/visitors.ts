// Draws the people at the markets (folk.ts: who they are and what they do), near the camera only. Who walks
// by belongs to the simulation, which sends more people there while a fair is open (sim/peds/fair-crowds.ts).
import type * as THREE from 'three';
import type { Fair } from '../../core/fairs';
import { KIND, kindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { personShape } from '../agents/person-shape';
import { personOf } from '../agents/wardrobe';
import { JACKETS, LEGS, SHIRTS } from '../fx/crowd-props';
import { PEOPLE_M } from '../fx/crowd-util';
import { Doing, Folk } from './folk';
import { STRIDE } from '../agents/person-pose';

const CAP = 1400;
const WALK = 0;

export class Visitors {
  readonly batch: ModelBatch;
  private readonly look = kindLook(KIND.ped);
  private readonly folks = new Map<Fair, Folk>();

  constructor(scene: THREE.Scene) {
    this.batch = new ModelBatch(CAP, 'fair-people', personShape(this.look.length, this.look.width), {
      poses: true,
    });
    scene.add(this.batch.mesh);
  }

  begin(pace: number): void {
    this.batch.n = 0;
    this.batch.uTime.value = (this.batch.uTime.value + pace) % 3600;
  }

  /**
   * The people of one fair, `dt` seconds later (`pace`: seconds they live). `busy` 0–1: how full it is; `up`
   * 0–1: how far the fair has faded in; `warm`: summer clothes; `ground`: height of the street.
   */
  put(
    f: Fair,
    seed: number,
    dt: number,
    pace: number,
    busy: number,
    up: number,
    warm: boolean,
    eye: THREE.Vector3,
    ground: (x: number, z: number) => number,
  ): void {
    const at0 = ground(f.x, f.z);
    const over = Number.isFinite(at0) ? eye.y - at0 : 0;
    let F = this.folks.get(f);
    if (!F) {
      if (busy <= 0 || Math.hypot(eye.x - f.x, eye.z - f.z) > PEOPLE_M + 400) return;
      this.folks.set(f, (F = new Folk(f, seed)));
    }
    F.step(dt, pace, busy, eye.x, eye.z, over);
    const b = this.batch;
    const tops = warm ? SHIRTS : JACKETS;
    const nTops = tops.length / 3;
    const nLegs = LEGS.length / 3;
    for (let i = 0; i < F.n; i++) {
      const on = F.on[i]! * up;
      if (on <= 0.01 || b.n >= CAP) continue;
      const x = F.x[i]!;
      const z = F.z[i]!;
      const y = ground(x, z);
      if (y !== y) continue;
      const id = seed * 977 + i;
      b.push(
        this.look,
        x,
        y + F.lift[i]!,
        z,
        F.h[i]!,
        tops,
        (id * 7) % nTops,
        0,
        on,
        personOf(id, i % 2 === 0),
      );
      const walks = F.doing[i] === Doing.walk;
      b.setPose(walks ? WALK : F.pose[i]!, (id * 1.7) % 60, F.v[i]! * STRIDE, LEGS, (id * 5) % nLegs);
    }
  }

  /** A fair out of sight is forgotten; its people come back by themselves. */
  forget(f: Fair): void {
    this.folks.delete(f);
  }

  /** Those of all fairs, for the checks. */
  all(): Iterable<Folk> {
    return this.folks.values();
  }

  dispose(): void {
    this.batch.mesh.removeFromParent();
    this.batch.dispose();
  }
}
