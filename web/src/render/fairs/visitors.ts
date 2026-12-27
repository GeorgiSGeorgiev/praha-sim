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
import { Gait, WALK_RATE } from '../agents/gait';
import { Doing, Folk, folkId } from './folk';

const CAP = 1400;
const HEIGHT_M = 1.75;
/** Further away people are dots (m). */
const REACH_M = 160;

/** Somebody at a market now, for their card and the camera that follows. */
export interface FolkNow {
  x: number;
  y: number;
  z: number;
  /** Their number, and whether they do not live in the city. */
  who: number;
  guest: boolean;
  doing: 'serves' | 'strolls' | 'buys' | 'stands' | 'sits' | 'watches';
  fair: Fair;
}

export class Visitors {
  readonly batch: ModelBatch;
  private readonly look = kindLook(KIND.ped);
  private readonly folks = new Map<Fair, { F: Folk; gait: Gait }>();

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
    let has = this.folks.get(f);
    if (!has) {
      if (busy <= 0 || Math.hypot(eye.x - f.x, eye.z - f.z) > PEOPLE_M + 400) return;
      const F = new Folk(f, seed);
      this.folks.set(f, (has = { F, gait: new Gait(F.n) }));
    }
    const { F, gait } = has;
    F.step(dt, pace, busy, eye.x, eye.z, over);
    const b = this.batch;
    const tops = warm ? SHIRTS : JACKETS;
    const nTops = tops.length / 3;
    const nLegs = LEGS.length / 3;
    for (let i = 0; i < F.n; i++) {
      const id = folkId(seed, i);
      const roams = F.doing[i] !== Doing.post;
      if (roams && F.on[i]! > 0)
        gait.at(i, id, F.x[i]!, F.z[i]!, F.doing[i] === Doing.walk, WALK_RATE, 1, Math.min(pace, 0.25));
      const on = F.on[i]! * up;
      if (on <= 0.01 || b.n >= CAP) continue;
      const x = F.x[i]!;
      const z = F.z[i]!;
      const y = ground(x, z);
      if (y !== y) continue;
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
        personOf(id, F.guest(i)),
      );
      const own = (id % 97) * 0.37;
      // (as their feet carry them, step by step; who stops comes to rest: agents/gait.ts)
      if (roams) b.setPose(1 - gait.step[i]!, gait.phase[i]!, own, LEGS, (id * 5) % nLegs);
      else b.setPose(F.pose[i]!, own, F.pose[i] === 1 ? own : 1, LEGS, (id * 5) % nLegs);
    }
  }

  /** A fair out of sight is forgotten; its people come back by themselves. */
  forget(f: Fair): void {
    this.folks.delete(f);
  }

  /** Those of all fairs, for the checks. */
  *all(): Iterable<Folk> {
    for (const h of this.folks.values()) yield h.F;
  }

  /** The one nearest to the ray: "<seed>:<number>". */
  pick(ray: THREE.Ray, ground: (x: number, z: number) => number): { id: string; distance: number } | null {
    const { origin: o, direction: d } = ray;
    let best: { id: string; distance: number } | null = null;
    let miss = Infinity;
    for (const F of this.all())
      for (let i = 0; i < F.n; i++) {
        if (F.on[i]! < 0.5) continue;
        const dx = F.x[i]! - o.x;
        const dz = F.z[i]! - o.z;
        if (dx * dx + dz * dz > REACH_M * REACH_M) continue;
        const y = ground(F.x[i]!, F.z[i]!) + F.lift[i]!;
        const t = dx * d.x + (y + HEIGHT_M / 2 - o.y) * d.y + dz * d.z;
        if (!(t > 0) || t > REACH_M) continue;
        const py = o.y + d.y * t - y;
        const over = py < 0 ? -py : py > HEIGHT_M ? py - HEIGHT_M : 0;
        const off = Math.hypot(d.x * t - dx, d.z * t - dz, over);
        if (off > 0.4 + 0.006 * t || off >= miss) continue;
        miss = off;
        best = { id: `${F.seed}:${i}`, distance: t };
      }
    return best;
  }

  /** Where they are and what they do; null: gone. */
  at(id: string, ground: (x: number, z: number) => number): FolkNow | null {
    const [seed, i] = id.split(':').map(Number) as [number, number];
    for (const F of this.all()) {
      if (F.seed !== seed || !(F.on[i]! > 0.02)) continue;
      const doing: FolkNow['doing'] = F.serves(i)
        ? 'serves'
        : F.doing[i] === Doing.walk
          ? 'strolls'
          : F.doing[i] === Doing.stay
            ? F.buys(i)
              ? 'buys'
              : 'stands'
            : F.pose[i] === 2
              ? 'sits'
              : 'watches';
      const [x, z] = [F.x[i]!, F.z[i]!];
      return {
        x,
        y: ground(x, z) + F.lift[i]!,
        z,
        who: folkId(seed, i),
        guest: F.guest(i),
        doing,
        fair: F.f,
      };
    }
    return null;
  }

  dispose(): void {
    this.batch.mesh.removeFromParent();
    this.batch.dispose();
  }
}
