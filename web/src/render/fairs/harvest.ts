// Draws the grape harvest beside a festival (pickers.ts): people among the vines, hods on the carriers' backs,
// crates and tubs of grapes. The rows are those of the vineyard as it is drawn (props/greens.ts).
import * as THREE from 'three';
import { fairAt, type Fair, type FairState } from '../../core/fairs';
import { KIND, kindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { Gait, WALK_RATE } from '../agents/gait';
import { fixed, GeoBuilder } from '../agents/geo-builder';
import { ACC_CAP, ACC_HAT, personShape } from '../agents/person-shape';
import { bodyOf } from '../agents/wardrobe';
import { POSE_PICK } from '../agents/person-pose';
import { LEGS, SHIRTS } from '../fx/crowd-props';
import { METRES } from './shapes';
import { Pickers } from './pickers';

const LOOK_S = 1;
const NEAR_M = 330;
const FAR_M = 350;
const WHITE = new Float32Array([1, 1, 1]);

function grapes(b: GeoBuilder, x0: number, x1: number, y: number, w: number): void {
  const cols = [0x4a1e42, 0x5f2a55, 0x7f9a3e, 0x391734];
  for (let i = 0; i < 4; i++)
    for (let k = 0; k < 3; k++) {
      b.set(1, fixed(cols[(i * 3 + k) % 4]!));
      const x = x0 + ((x1 - x0) * (i + 0.5)) / 4;
      const z = -w + (2 * w * (k + 0.5)) / 3;
      b.box(x - 0.055, x + 0.055, y - 0.05, y + 0.02 + 0.03 * ((i + k) % 3), z - 0.055, z + 0.055);
    }
}

function crateShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0xb8452f));
  b.box(-0.29, 0.29, 0, 0.26, -0.2, 0.2);
  grapes(b, -0.26, 0.26, 0.28, 0.17);
  return b.build(1, 1, 1);
}

function tubShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0x8a5a34));
  b.lathe(0, 0, 0.55, 0.55, [[0.86, 0], [1, 0.72]], 12); // prettier-ignore
  b.set(1, fixed(0x4a4d50));
  b.lathe(0, 0, 0.56, 0.56, [[0.9, 0.16], [0.91, 0.22]], 12); // prettier-ignore
  b.lathe(0, 0, 0.56, 0.56, [[0.99, 0.52], [1, 0.58]], 12); // prettier-ignore
  grapes(b, -0.34, 0.34, 0.76, 0.34);
  return b.build(1, 1, 1);
}

/** A hod on the back, grapes over its rim. */
function hodShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0xa9793f));
  b.taper(-0.46, -0.14, 0.72, 1.5, -0.17, 0.17, 1.35, 1.3);
  b.set(1, fixed(0x4a1e42));
  b.box(-0.48, -0.12, 1.5, 1.56, -0.18, 0.18);
  return b.build(1, 1, 1);
}

export class Harvest {
  private crew: Pickers | null = null;
  private gait: Gait | null = null;
  private fair: Fair | null = null;
  private readonly st: FairState = { stands: false, open: false, since: 0, left: 0 };
  private lookT = 0;
  private things = 0;
  private batches: { people: ModelBatch; hod: ModelBatch; crate: ModelBatch; tub: ModelBatch } | null = null;
  private readonly eye = new THREE.Vector3();
  private high = 0;
  private readonly see = (x: number, z: number, was: boolean): boolean =>
    Math.hypot(x - this.eye.x, this.high, z - this.eye.z) < (was ? FAR_M : NEAR_M);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly ground: (x: number, z: number) => number,
    private readonly vines: () => readonly (readonly number[])[],
  ) {}

  /** The next picture shows what is there without a fade (render/fairs/layer.ts jump). */
  jump(): void {
    this.lookT = 0;
    this.snap = true;
  }
  private snap = false;

  private look(fairs: readonly Fair[], epochMs: number, fast: boolean): void {
    this.lookT = LOOK_S;
    const f = this.fair ?? fairs.find((q) => q.harvest);
    if (!f?.harvest) return;
    this.fair = f;
    if (!this.crew && this.vines().length) this.crew = new Pickers(this.vines(), f.x, f.z);
    fairAt({ ...f, hours: f.harvest }, epochMs, this.st, fast);
  }

  update(
    dt: number,
    pace: number,
    epochMs: number,
    fairs: readonly Fair[],
    eye: THREE.Vector3,
    fast = false,
  ): void {
    this.lookT -= dt;
    if (this.lookT <= 0) this.look(fairs, epochMs, fast);
    const C = this.crew;
    if (!C || (!this.st.open && !this.batches)) return;
    this.eye.copy(eye);
    const g = this.ground(eye.x, eye.z);
    this.high = Number.isFinite(g) ? eye.y - g : 0;
    C.step(dt, pace, this.st.open, this.see);
    const by = this.snap ? 1 : dt / 2;
    this.snap = false;
    this.things = Math.max(0, Math.min(1, this.things + (this.st.open ? by : -by)));
    this.gait ??= new Gait(C.n);
    const B = (this.batches ??= this.make(C));
    for (const b of Object.values(B)) b.n = 0;
    B.people.uTime.value = (B.people.uTime.value + pace) % 3600;
    const man = kindLook(KIND.ped);
    const tops = SHIRTS.length / 3;
    for (let i = 0; i < C.n; i++) {
      const on = C.on[i]!;
      if (on <= 0.01) continue;
      const [x, z, h] = [C.x[i]!, C.z[i]!, C.h[i]!];
      const y = this.ground(x, z);
      if (y !== y) continue;
      const hat = i % 5 < 3 ? ACC_HAT : i % 5 === 3 ? ACC_CAP : 0;
      B.people.push(man, x, y, z, h, SHIRTS, (i * 7) % tops, 0, on, hat | bodyOf(i + 7, false));
      const G = this.gait!;
      G.at(i, i + 1, x, z, C.walks[i] === 1, WALK_RATE, 1, Math.min(pace, 0.25));
      const goes = C.walks[i] === 1 || C.carries[i] === 1;
      const own = (i * 1.7) % 60;
      B.people.setPose(
        goes ? 1 - G.step[i]! : POSE_PICK,
        goes ? G.phase[i]! : own,
        goes ? own : 4,
        LEGS,
        (i * 5) % (LEGS.length / 3),
      );
      if (C.carries[i]) B.hod.push(METRES, x, y, z, h, WHITE, 0, 0, on);
    }
    if (this.things > 0)
      for (let k = 0; k < C.things.length; k += 4) {
        const [x, z, a, tub] = [C.things[k]!, C.things[k + 1]!, C.things[k + 2]!, C.things[k + 3]!];
        const y = this.ground(x, z);
        // (dissolves over the last tens of metres)
        const d = Math.hypot(x - this.eye.x, this.high, z - this.eye.z);
        const on = this.things * Math.min(1, Math.max(0, (FAR_M - d) / 60));
        if (y === y && on > 0.01) (tub ? B.tub : B.crate).push(METRES, x, y - 0.03, z, a, WHITE, 0, 0, on);
      }
    for (const b of Object.values(B)) b.commit();
  }

  private make(C: Pickers): NonNullable<Harvest['batches']> {
    const man = kindLook(KIND.ped);
    const add = (n: number, name: string, g: THREE.BufferGeometry, poses = false): ModelBatch => {
      const b = new ModelBatch(Math.max(1, n), `harvest-${name}`, g, { poses });
      this.scene.add(b.mesh);
      return b;
    };
    return {
      people: add(C.n, 'people', personShape(man.length, man.width), true),
      hod: add(C.n, 'hods', hodShape()),
      crate: add(C.things.length / 4, 'crates', crateShape()),
      tub: add(C.things.length / 4, 'tubs', tubShape()),
    };
  }

  /** For the checks: people at work and how many are drawn. */
  stats(): { pickers: number; shown: number } {
    const C = this.crew;
    return { pickers: C?.n ?? 0, shown: C ? C.on.reduce((n, o) => n + (o > 0 ? 1 : 0), 0) : 0 };
  }

  dispose(): void {
    for (const b of Object.values(this.batches ?? {})) {
      b.mesh.removeFromParent();
      b.dispose();
    }
  }
}
