// The squirrels and coypu of animals.json (core/animals.ts moves them): one instanced draw per kind, only near
// the camera. They come and go by a dither. The pigeons of the same file fly with the birds (render/birds).
import * as THREE from 'three';
import { animalsOut, SideStep, SquirrelRun, Swim, type AnimalPlace, type AnimalPose, type AnimalsFile } from '../../core/animals'; // prettier-ignore
import type { AnimalDoing } from '../../core/animal-profiles';
import { fixedMaterial } from '../fixed-material';
import type { People } from './people';
import { coypuGeometry, squirrelGeometry } from './shapes';

const MOST = 48;
/** Seen to this far, fading over the last fifth (m). */
const SEEN_M = { squirrel: 95, coypu: 150 } as const;
/** A bank lies this much over the water at most where a coypu gets out (m). */
const BANK_M = 1.3;
const FADE_S = 2;

interface One {
  kind: 'squirrel' | 'coypu';
  run: SquirrelRun | null;
  swim: Swim | null;
  /** Sits on the bank at (x, z). */
  x: number;
  z: number;
  /** Its own time (s), its share of those out first, how solid it is. */
  t: number;
  share: number;
  on: number;
  /** Checked against the ground that is there: 0 not yet, 1 good, −1 no room. */
  ok: number;
  level: number;
  /** Where it was drawn last (x, y, z), and what it does. */
  at: [number, number, number];
  doing: AnimalDoing;
}

export class AnimalsLayer {
  readonly all: One[] = [];
  private readonly mesh: Record<One['kind'], THREE.InstancedMesh>;
  private readonly solid: Record<One['kind'], THREE.InstancedBufferAttribute>;
  private readonly side: SideStep[] = [];
  private readonly o: AnimalPose = { x: 0, z: 0, up: 0, h: 0, climb: 0, hop: 0, v: 0 };
  private readonly at = new THREE.Object3D();
  private gone = false;

  constructor(
    scene: THREE.Scene,
    private readonly groundAt: (x: number, z: number) => number,
    private readonly people: People,
    url: string | undefined,
    pigeons: (p: readonly AnimalPlace[]) => void,
  ) {
    const m = fixedMaterial();
    const one = (g: THREE.BufferGeometry, name: string): THREE.InstancedMesh => {
      g.setAttribute('aOn', new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1));
      const mesh = new THREE.InstancedMesh(g, m, MOST);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = true;
      scene.add(mesh);
      return mesh;
    };
    this.mesh = { squirrel: one(squirrelGeometry(), 'squirrels'), coypu: one(coypuGeometry(), 'coypu') };
    const on = (k: One['kind']): THREE.InstancedBufferAttribute =>
      this.mesh[k].geometry.getAttribute('aOn') as THREE.InstancedBufferAttribute;
    this.solid = { squirrel: on('squirrel'), coypu: on('coypu') };
    this.at.rotation.order = 'YZX';
    if (!url) return;
    void fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: AnimalsFile) => {
        if (this.gone || d.version !== 1) return;
        this.build(d);
        pigeons(d.places);
      })
      .catch((err) => console.warn('animals not loaded', err));
  }

  build(d: AnimalsFile): void {
    const add = (
      kind: One['kind'],
      x: number,
      z: number,
      run: SquirrelRun | null,
      swim: Swim | null,
      level = NaN,
    ): void => {
      const k = this.all.length;
      const share = (k * 0.618) % 1;
      this.all.push({
        kind,
        run,
        swim,
        x,
        z,
        t: 37 * k,
        share,
        on: 0,
        ok: 0,
        level,
        at: [x, NaN, z],
        doing: 'nibbles',
      });
      this.side.push(new SideStep(1));
    };
    for (const p of d.places) {
      for (const r of p.runs ?? []) add('squirrel', r[0]!, r[1]!, new SquirrelRun(r, this.all.length), null);
      for (const [k, s] of (p.swims ?? []).entries())
        add('coypu', s[0]!, s[1]!, null, new Swim(s), p.levels![k]);
      if (p.animal === 'coypu')
        for (let k = 0; k + 1 < (p.spots?.length ?? 0); k += 2) add('coypu', p.spots![k]!, p.spots![k + 1]!, null, null, p.levels![0]); // prettier-ignore
    }
  }

  /** Whether the ground (or the water) is as the plan has it, once the tiles are there. */
  private check(a: One): number {
    const g = this.groundAt(a.x, a.z);
    if (Number.isNaN(g)) return 0;
    if (a.run) return 1;
    if (!a.swim) return g - a.level > 0.05 && g - a.level < BANK_M ? 1 : -1;
    return 1;
  }

  /** `pace`: seconds as agents move (0 while paused). */
  update(
    dt: number,
    pace: number,
    c: { day: number; rain: number; q: number; month: number },
    cam: THREE.PerspectiveCamera,
  ): void {
    if (!this.all.length) return;
    const e = cam.matrixWorld.elements;
    const [ex, ey, ez] = [e[12]!, e[13]!, e[14]!];
    const n = { squirrel: 0, coypu: 0 };
    const o = this.o;
    for (let i = 0; i < this.all.length; i++) {
      const a = this.all[i]!;
      a.t += Math.min(pace, 1);
      const seen = SEEN_M[a.kind];
      if (Math.abs(a.x - ex) > seen + 60 || Math.abs(a.z - ez) > seen + 60) {
        a.ok = Math.min(a.ok, 0); // the tiles may change while it is far
        a.on = 0;
        continue;
      }
      if (a.ok === 0) a.ok = this.check(a);
      const to = a.ok > 0 && a.share < animalsOut(a.kind, c) ? 1 : 0;
      a.on += Math.sign(to - a.on) * Math.min(Math.abs(to - a.on), dt / FADE_S);
      if (a.on <= 0) continue;
      if (a.run) a.run.pose(a.t, o);
      else if (a.swim) a.swim.pose(a.t, o);
      else {
        // it nibbles, and turns a little now and then
        o.x = a.x;
        o.z = a.z;
        o.up = o.climb = o.hop = o.v = 0;
        o.h = 6.28 * a.share + 0.7 * Math.sin(a.t * 0.11) + 0.05 * Math.sin(a.t * 5);
      }
      if (!a.swim && !o.climb) {
        const S = this.side[i]!;
        S.step(0, o.x, o.z, this.people.at, this.people.n, dt);
        o.x += S.d[0]!;
        o.z += S.d[1]!;
      }
      const g = a.swim ? a.level : this.groundAt(o.x, o.z);
      const y = g + o.up;
      [a.at[0], a.at[1], a.at[2]] = [o.x, y, o.z];
      a.doing = a.swim ? 'swims' : a.run ? (o.climb ? (o.v ? 'climbs' : 'rests') : o.v ? 'runs' : 'listens') : 'nibbles'; // prettier-ignore
      const d = Math.hypot(o.x - ex, y - ey, o.z - ez);
      const on = a.on * Math.min(1, (seen - d) / (seen * 0.2));
      if (!(on > 0.01) || n[a.kind] >= MOST) continue;
      const P = this.at;
      P.position.set(o.x, y, o.z);
      // on the bark its back is to the outside: head up or down along the trunk
      if (o.climb) P.rotation.set(0, -o.h, 0).z = o.climb * (Math.PI / 2);
      else P.rotation.set(0, -o.h, o.v > 1 ? 0.35 * Math.cos(Math.PI * o.hop) : 0);
      if (o.climb > 0) P.rotation.y = -o.h + Math.PI;
      P.updateMatrix();
      const k = n[a.kind]++;
      this.mesh[a.kind].setMatrixAt(k, P.matrix);
      this.solid[a.kind].setX(k, on);
    }
    for (const k of ['squirrel', 'coypu'] as const) {
      const m = this.mesh[k];
      m.count = n[k];
      m.visible = n[k] > 0;
      if (n[k]) m.instanceMatrix.needsUpdate = this.solid[k].needsUpdate = true;
    }
  }

  /** For the tests. */
  stats(): Record<string, number> {
    return { all: this.all.length, squirrels: this.mesh.squirrel.count, coypu: this.mesh.coypu.count };
  }

  /** The drawn one of this kind nearest (x, z), for pictures: its x, y, z. */
  near(kind: One['kind'], x: number, z: number): number[] | null {
    const m = this.mesh[kind];
    const a = m.instanceMatrix.array;
    let best: number[] | null = null;
    for (let k = 0; k < m.count; k++) {
      const at = [a[16 * k + 12]!, a[16 * k + 13]!, a[16 * k + 14]!];
      if (!best || Math.hypot(at[0]! - x, at[2]! - z) < Math.hypot(best[0]! - x, best[2]! - z)) best = at;
    }
    return best;
  }

  dispose(): void {
    this.gone = true;
    for (const m of Object.values(this.mesh)) {
      m.removeFromParent();
      m.geometry.dispose();
      m.dispose();
    }
    (this.mesh.squirrel.material as THREE.Material).dispose();
  }
}
