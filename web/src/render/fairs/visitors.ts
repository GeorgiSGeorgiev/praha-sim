// People at the markets: those behind the counters, those before them, small groups in the lanes with a cup
// in the hand, and those who sit at the beer tables. They only stand there, drawn near the camera; who walks
// by belongs to the simulation, which sends more people there while a fair is open (sim/peds/populate.ts).
import type * as THREE from 'three';
import type { Fair } from '../../core/fairs';
import { KIND, kindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { personShape } from '../agents/person-shape';
import { JACKETS, LEGS, SHIRTS } from '../fx/crowd-props';
import { hash, shownAt } from '../fx/crowd-util';

const CAP = 1100;
const STAND = 1;
const SIT = 2;
/** Standing people shift their weight at this rate (rad/s). */
const SWAY = 0.6;
/** Customers before a stall, and people in the lane before it. */
const BEFORE = 3;
const LANE = 2;

export class Visitors {
  readonly batch: ModelBatch;
  private readonly look = kindLook(KIND.ped);

  constructor(scene: THREE.Scene) {
    this.batch = new ModelBatch(CAP, 'fair-people', personShape(this.look.length, this.look.width), {
      poses: true,
    });
    scene.add(this.batch.mesh);
  }

  begin(): void {
    this.batch.n = 0;
  }

  /**
   * The people of one fair. `busy` 0–1: how full it is; `up` 0–1: how far it has faded in; `warm`: summer
   * clothes; `ground`: height of the street.
   */
  put(
    f: Fair,
    seed: number,
    busy: number,
    up: number,
    warm: boolean,
    eye: THREE.Vector3,
    ground: (x: number, z: number) => number,
  ): void {
    const S = f.stalls ?? [];
    const at0 = ground(f.x, f.z);
    const up3 = Number.isFinite(at0) ? eye.y - at0 : 0;
    // a small neighbourhood market has fewer before each stall than the Old Town
    const dens = busy * Math.min(1, 0.35 + f.crowd / (Math.max(S.length / 3, 6) * 110));
    const one = (x: number, z: number, h: number, pose: number, i: number, r: number, lift = 0): void => {
      const d = Math.hypot(x - eye.x, z - eye.z, up3);
      const near = shownAt(d, hash(i, 91));
      const on = up * near * Math.min(1, Math.max(0, (dens - r) * 12));
      if (on <= 0.01 || this.batch.n >= CAP) return;
      const y = ground(x, z);
      if (!Number.isFinite(y)) return;
      const tops = warm ? SHIRTS : JACKETS;
      this.batch.push(this.look, x, y + lift, z, h, tops, (i * 7) % (tops.length / 3), 0, on);
      this.batch.setPose(pose, i * 1.7, SWAY, LEGS, (i * 5) % (LEGS.length / 3));
    };
    for (let k = 0; k * 3 < S.length; k++) {
      const x = S[k * 3]!;
      const z = S[k * 3 + 1]!;
      const a = S[k * 3 + 2]!;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const id = seed * 1000 + k * 8;
      const at = (f0: number, side: number): [number, number] => [
        x + c * f0 - s * side,
        z + s * f0 + c * side,
      ];
      if (f.kind !== 'carp') one(...at(0.35, (hash(id, 1) - 0.5) * 0.9), a, STAND, id, 0, 0.1);
      else one(...at(0.2, 2.3), a, STAND, id, 0);
      for (let q = 0; q < BEFORE; q++) {
        const side = (q - 1) * 0.85 + (hash(id, 10 + q) - 0.5) * 0.4;
        const turn = (hash(id, 20 + q) - 0.5) * 0.9;
        const far = f.kind === 'carp' ? 2.3 : 1.75;
        one(
          ...at(far + hash(id, 30 + q) * 0.8, side),
          a + Math.PI + turn,
          STAND,
          id + 1 + q,
          hash(id, 40 + q),
        );
      }
      if (f.kind === 'carp') continue;
      // two in the lane, looking at each other
      const [mx, mz] = at(4 + hash(id, 50) * 0.8, (hash(id, 51) - 0.5) * 2);
      const w = hash(id, 52) * Math.PI;
      for (let q = 0; q < LANE; q++) {
        const o = q ? 0.38 : -0.38;
        one(mx + Math.cos(w) * o, mz + Math.sin(w) * o, w + (q ? Math.PI : 0), STAND, id + 5 + q, 0.35 + 0.6 * hash(id, 53)); // prettier-ignore
      }
    }
    const T = f.tables ?? [];
    for (let k = 0; k * 3 < T.length; k++) {
      const a = T[k * 3 + 2]!;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let q = 0; q < 6; q++) {
        const u = ((q % 3) - 1) * 0.62;
        const v = q < 3 ? -0.62 : 0.62;
        const id = seed * 1000 + 700 + k * 8 + q;
        one(T[k * 3]! + c * u - s * v, T[k * 3 + 1]! + s * u + c * v, a + (q < 3 ? 1 : -1) * (Math.PI / 2), SIT, id, hash(id, 60)); // prettier-ignore
      }
    }
    const P = f.stand ?? [];
    for (let k = 0; k * 2 < P.length; k++) {
      const id = seed * 1000 + 5000 + k;
      const x = P[k * 2]! + (hash(id, 1) - 0.5) * 0.7;
      const z = P[k * 2 + 1]! + (hash(id, 2) - 0.5) * 0.7;
      const st = f.stage?.[0];
      const h = st ? Math.atan2(st[1] - z, st[0] - x) : Math.atan2(f.z - z, f.x - x);
      one(x, z, h + (hash(id, 3) - 0.5) * 1.2, hash(id, 4) < 0.18 ? 7 : STAND, id, hash(id, 5) * 0.9);
    }
  }

  dispose(): void {
    this.batch.mesh.removeFromParent();
    this.batch.dispose();
  }
}
