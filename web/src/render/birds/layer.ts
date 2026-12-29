// The birds (core/birds.ts says which flocks are where): one instanced draw for all of them, only those the
// camera is near enough to see. They come and go by a dither, never at once.
import * as THREE from 'three';
import {
  BIRD,
  birdsAt,
  Flock,
  FLOCKS,
  pigeonFlock,
  SPECIES,
  type BirdConditions,
  type BirdPose,
} from '../../core/birds';
import type { BoatsFile } from '../../core/boats';
import { SideStep, type AnimalPlace } from '../../core/animals';
import type { People } from '../animals/people';
import { birdGeometry, birdMaterial, neckOf } from './shape';

const CAPACITY = 700;
/** A bird is seen to this many metres per metre of wingspan, within limits. */
const SEEN = { perM: 480, min: 160, max: 800 } as const;
/** Flocks whose place has no ground yet (tiles still loading) look again this often (s). */
const RETRY_S = 1;
/** The ground lies this far under the level of the river where there is water. */
const WET_M = 0.25;

/** The river's level is known at a point every so many metres of a boat's way. */
const RIVER_M = 25;

export class BirdsLayer {
  readonly flocks = FLOCKS.map((f, i) => new Flock(f, 101 + i));
  /** How far the birds on the ground have stepped aside for people. */
  private readonly aside = new Map<Flock, SideStep>();
  private readonly mesh: THREE.InstancedMesh;
  private readonly bird: THREE.InstancedBufferAttribute;
  private readonly fly: THREE.InstancedBufferAttribute;
  private readonly o: BirdPose = { x: 0, y: 0, z: 0, h: 0, open: 0, beat: 0, bank: 0 };
  private readonly frustum = new THREE.Frustum();
  private readonly pv = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();
  private time = 0;
  private retry = 0;
  /** Points of the river (x, level, z) from the ways of the boats, and of the weirs. */
  river: Float32Array | null = null;
  private weirs: BoatsFile['weirs'] = [];
  private n = 0;

  constructor(
    scene: THREE.Scene,
    private readonly groundAt: (x: number, z: number) => number,
    private readonly blocked: (x: number, z: number) => boolean,
    private readonly people: People | null = null,
    /** Level of the standing water at a point, NaN where there is none. */
    private readonly pondAt: (x: number, z: number) => number = () => NaN,
  ) {
    const g = birdGeometry();
    this.bird = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.fly = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.bird.setUsage(THREE.DynamicDrawUsage);
    this.fly.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aBird', this.bird);
    g.setAttribute('aFly', this.fly);
    this.mesh = new THREE.InstancedMesh(g, birdMaterial(), CAPACITY);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = 'birds';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  /** The river's level comes with the boats' ways. */
  setRiver(d: BoatsFile): void {
    const p: number[] = [];
    // (a point every RIVER_M: how far apart a way's own points lie depends on the way)
    for (const r of d.routes)
      for (let i = 0, gone = RIVER_M; i < r.y.length; i++) {
        const [x, z, y] = [r.p[2 * i]!, r.p[2 * i + 1]!, r.y[i]!];
        const j = Math.max(0, i - 1);
        const [ax, az, ay] = [r.p[2 * j]!, r.p[2 * j + 1]!, r.y[j]!];
        const long = Math.hypot(x - ax, z - az);
        gone += long;
        if (gone < RIVER_M) continue;
        for (let k = Math.floor(long / RIVER_M); k > 0; k--) {
          const t = 1 - (k * RIVER_M) / long;
          p.push(ax + (x - ax) * t, ay + (y - ay) * t, az + (z - az) * t);
        }
        p.push(x, y, z);
        gone = 0;
      }
    for (const w of d.weirs) for (let i = 0; i < w.p.length; i += 2) p.push(w.p[i]!, w.y, w.p[i + 1]!);
    this.river = new Float32Array(p);
    this.weirs = d.weirs;
  }

  /** The pigeons of the squares (animals.json). */
  addPigeons(places: readonly AnimalPlace[]): void {
    for (const p of places)
      if (p.animal === 'pigeon' && p.spots?.length) this.flocks.push(new Flock(pigeonFlock(p), 701 + this.flocks.length)); // prettier-ignore
  }

  levelAt(x: number, z: number): number {
    const p = this.river;
    if (!p) return NaN;
    let best = 140 * 140; // (the bank of the widest river from the way in its middle)
    let y = NaN;
    for (let i = 0; i < p.length; i += 3) {
      const d = (p[i]! - x) ** 2 + (p[i + 2]! - z) ** 2;
      if (d < best) {
        best = d;
        y = p[i + 1]!;
      }
    }
    return y;
  }

  /** Where a bird of this flock may rest: open water, the crest of a weir, free paving. */
  finder(f: Flock['f']): (x: number, z: number) => number {
    const g = this.groundAt;
    if (f.rest === 'water')
      return (x, z) => {
        const y = this.levelAt(x, z);
        for (const [dx, dz] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) if (!(g(x + dx, z + dz) < y - WET_M)) return NaN; // prettier-ignore
        return y;
      };
    if (f.rest === 'pond')
      return (x, z) => {
        // (they swim rounds of a few metres: all of it on the water)
        for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]] as const) if (Number.isNaN(this.pondAt(x + dx, z + dz))) return NaN; // prettier-ignore
        return this.pondAt(x, z);
      };
    if (f.rest === 'weir')
      return (x, z) => {
        // the nearest place on a crest
        for (const w of this.weirs)
          for (let i = 0; i + 3 < w.p.length; i += 2) {
            const [ax, az, bx, bz] = [w.p[i]!, w.p[i + 1]!, w.p[i + 2]!, w.p[i + 3]!];
            const l = Math.hypot(bx - ax, bz - az) || 1;
            const t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l);
            if (t >= 0 && t <= 1 && Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z) < 1.2)
              return w.y + 0.12;
          }
        return NaN;
      };
    return (x, z) => (this.blocked(x, z) || !Number.isNaN(this.pondAt(x, z)) ? NaN : g(x, z));
  }

  /** `pace`: seconds as agents move (0 while paused). */
  update(dt: number, pace: number, c: BirdConditions, cam: THREE.PerspectiveCamera): void {
    this.time = (this.time + pace) % 3600;
    this.retry -= dt;
    const look = this.retry <= 0;
    if (look) this.retry = RETRY_S;
    const e = cam.matrixWorld.elements;
    const [ex, ey, ez] = [e[12]!, e[13]!, e[14]!];
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    this.n = 0;
    for (let k = 0; k < this.flocks.length; k++) {
      const F = this.flocks[k]!;
      const { f } = F;
      const B = BIRD[f.species];
      F.step(Math.min(pace, 1), dt, birdsAt(f, c));
      const seen = Math.min(SEEN.max, Math.max(SEEN.min, B.span * SEEN.perM));
      const reach = Math.max(f.r, f.air) + 10;
      const far = Math.hypot(f.x - ex, f.z - ez);
      if (far > seen + reach) continue;
      if (!F.placed) {
        if (!look) continue;
        const ground = this.groundAt(f.x, f.z);
        const onRiver = f.rest === 'water' || f.rest === 'weir';
        const base = onRiver ? this.levelAt(f.x, f.z) : f.rest === 'pond' ? this.pondAt(f.x, f.z) : ground;
        if (Number.isNaN(base) || Number.isNaN(ground)) continue;
        F.place(this.finder(f), base, 501 + k);
      }
      this.ball.center.set(F.x, F.base + f.high * 0.6, F.z);
      this.ball.radius = reach + f.r + f.high * 0.6;
      if (!this.frustum.intersectsSphere(this.ball)) continue;
      this.drawFlock(F, seen, ex, ey, ez, dt);
    }
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.sendUp(this.mesh.instanceMatrix, 16);
    this.sendUp(this.bird, 4);
    this.sendUp(this.fly, 4);
  }

  /** Only the birds there are, not the room for all. */
  private sendUp(a: THREE.BufferAttribute, size: number): void {
    a.clearUpdateRanges();
    a.addUpdateRange(0, this.n * size);
    a.needsUpdate = true;
  }

  private drawFlock(F: Flock, seen: number, ex: number, ey: number, ez: number, dt: number): void {
    const { f, own, up } = F;
    const o = this.o;
    const B = BIRD[f.species];
    const kind = SPECIES.indexOf(f.species);
    const neck = neckOf(f.species);
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const P = f.rest === 'ground' ? this.people : null;
    let aside = this.aside.get(F);
    if (P && !aside) this.aside.set(F, (aside = new SideStep(f.n)));
    for (let i = 0; i < f.n && this.n < CAPACITY; i++) {
      if (up[i]! <= 0 || !F.pose(i, o)) continue;
      if (P && aside && o.open < 1) {
        aside.step(i, o.x, o.z, P.at, P.n, dt);
        const [ax, az] = [aside.d[2 * i]! * (1 - o.open), aside.d[2 * i + 1]! * (1 - o.open)];
        if (ax * ax + az * az > 0.002) {
          o.x += ax;
          o.z += az;
          const g = o.open === 0 ? this.groundAt(o.x, o.z) : NaN;
          if (!Number.isNaN(g)) o.y = g;
        }
      }
      const d = Math.hypot(o.x - ex, o.y - ey, o.z - ez);
      const on = up[i]! * Math.min(1, (seen - d) / (seen * 0.2));
      if (on <= 0.01) continue;
      const j = this.n++;
      const k = j * 16;
      const size = B.length * (0.92 + 0.16 * own[4 * i + 3]!);
      const [c, s] = [Math.cos(o.h) * size, Math.sin(o.h) * size];
      m.fill(0, k, k + 16);
      m[k] = c;
      m[k + 2] = s;
      m[k + 5] = size;
      m[k + 8] = -s;
      m[k + 10] = c;
      m[k + 12] = o.x;
      m[k + 13] = o.y;
      m[k + 14] = o.z;
      m[k + 15] = 1;
      this.bird.setXYZW(j, kind, this.time * B.beat * 6.283 + own[4 * i]! * 40, o.open, on);
      this.fly.setXYZW(j, o.beat, B.span / B.length / 2, o.bank, neck);
    }
  }

  /** For the tests: birds there by kind, and those drawn. */
  stats(): Record<string, number> {
    const out: Record<string, number> = { drawn: this.n };
    for (const F of this.flocks)
      for (const u of F.up) if (u > 0.5) out[F.f.species] = (out[F.f.species] ?? 0) + 1;
    return out;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
