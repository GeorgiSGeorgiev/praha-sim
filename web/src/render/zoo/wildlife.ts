// Draws the animals of the zoo and runs their herds (herd.ts) near the camera. All are one THREE.BatchedMesh: a body
// near and a plainer one far for each species, which dissolve into each other, and a soft shadow on the ground.
import * as THREE from 'three';
import type { TileManager } from '../tiles/tile-manager';
import { animalMaterial, Poses } from './animal-look';
import { areaOf, middle, type Enclosure, type ZooFile } from './data';
import { poolLevel } from './furniture';
import { grow, still, twoLooks, type Grown } from './grow';
import { Herd, type Animal, type Times } from './herd';
import type { ZooNow } from './layer';
import { uZooIn } from './look';

/** Herds further from the camera than this stand still (nobody can tell), and are laid out afresh after AWAY_S. */
const LIVE_M = 900;
const AWAY_S = 90;
/** Metres for each metre of height at which the plainer body takes over, and at which it is gone. */
const NEAR_PER_M = 46;
const FAR_PER_M = 430;
const MOST_M = 1500;
const SWAP_S = 0.8;
const FAR_FINE = 0.42;
const COLD_C = 8;
const SHADOW_M = 260;
const SHADOWS = 420;

interface Shown {
  a: Animal;
  h: HerdAt;
  near: number;
  far: number;
  g: Grown;
  /** 1: the near body, 0: the plain one. */
  fine: number;
  size: number;
  on: boolean;
}
interface HerdAt {
  herd: Herd;
  e: Enclosure;
  x: number;
  z: number;
  r: number;
  away: number;
  lods: number;
  fed: boolean;
}

export interface Hit {
  enclosure: number;
  /** Its number in the herd. */
  which: number;
  d: number;
}

export class Wildlife {
  readonly herds: HerdAt[] = [];
  readonly shown: Shown[] = [];
  readonly mesh: THREE.BatchedMesh;
  readonly shadows: THREE.InstancedMesh;
  private readonly poses: Poses;
  private readonly o = new THREE.Object3D();
  private readonly dark = new Float32Array(SHADOWS);
  private readonly mat: THREE.MeshLambertMaterial;
  private round = 0;
  /** Milliseconds the last frame took here. */
  ms = 0;

  constructor(
    readonly zoo: ZooFile,
    private readonly tiles: TileManager,
    scene: THREE.Scene,
  ) {
    const ground = (x: number, z: number): number => tiles.heightAt(x, z);
    const kinds = new Map<string, { near: Grown; far: Grown; n: number; f: number }>();
    const kind = (s: string, male: boolean): { near: Grown; far: Grown; n: number; f: number } => {
      const key = `${s}|${male && twoLooks(s)}`;
      let k = kinds.get(key);
      if (!k) {
        const row = zoo.species[s]!;
        k = { near: grow(s, row, male, 1), far: grow(s, row, male, FAR_FINE), n: -1, f: -1 };
        kinds.set(key, k);
      }
      return k;
    };
    for (const [i, e] of zoo.enclosures.entries()) {
      if (!e.animals.length) continue;
      const shape = (s: string, male: boolean) => ({
        ...kind(s, male).near.frame,
        gait: kind(s, male).near.gait,
      });
      const pools = e.pools.map((rings) => ({ rings, level: NaN }));
      const herd = new Herd(e, zoo.species, shape, ground, pools, 7919 * (i + 1));
      const [x, z] = middle(e.ring);
      this.herds.push({
        herd,
        e,
        x,
        z,
        r: Math.sqrt(areaOf(e.ring)) + 5,
        away: Infinity,
        lods: -1,
        fed: false,
      });
    }
    const all = this.herds.flatMap((h) => h.herd.animals.map((a) => ({ a, h })));
    let [v, t] = [0, 0];
    for (const k of kinds.values())
      for (const g of [k.near, k.far]) {
        v += g.geometry.getAttribute('position').count;
        t += g.geometry.index!.count;
      }
    this.poses = new Poses(2 * all.length + 2);
    this.mat = animalMaterial(this.poses);
    this.mesh = new THREE.BatchedMesh(2 * all.length + 2, v, t, this.mat);
    this.mesh.name = 'zoo-animals';
    this.mesh.sortObjects = false;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    for (const k of kinds.values()) {
      k.n = this.mesh.addGeometry(k.near.geometry);
      k.f = this.mesh.addGeometry(k.far.geometry);
      k.near.geometry.dispose();
      k.far.geometry.dispose();
    }
    for (const { a, h } of all) {
      const k = kind(a.species, a.male);
      const s: Shown = { a, h, near: this.mesh.addInstance(k.n), far: this.mesh.addInstance(k.f), g: k.near, fine: 0, size: Math.max(a.row.H, 0.45 * a.row.L) * a.scale, on: false }; // prettier-ignore
      still(this.poses, s.near, k.near);
      still(this.poses, s.far, k.far);
      this.mesh.setVisibleAt(s.near, false);
      this.mesh.setVisibleAt(s.far, false);
      this.shown.push(s);
    }
    this.o.rotation.order = 'YZX';
    this.shadows = this.makeShadows();
    scene.add(this.mesh, this.shadows);
  }

  private makeShadows(): THREE.InstancedMesh {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    g.setAttribute('aDark', new THREE.InstancedBufferAttribute(this.dark, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      vertexShader: `attribute float aDark; varying vec2 vP; varying float vD;
        void main() { vP = position.xz; vD = aDark; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vP; varying float vD;
        void main() { float r = length(vP); gl_FragColor = vec4(0.02, 0.02, 0.03, vD * (1.0 - smoothstep(0.35, 1.0, r))); }`,
    });
    const mesh = new THREE.InstancedMesh(g, m, SHADOWS);
    mesh.name = 'zoo-animal-shadows';
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 1;
    return mesh;
  }

  /** The detail of the ground under a herd; -1 while there is none. */
  private lodsOf(h: HerdAt): number {
    const v = this.tiles.heightAt(h.x, h.z);
    return v === v ? Math.round(v * 200) : -1;
  }

  update(now: ZooNow, fed: ReadonlySet<string>): void {
    const from = performance.now();
    const cam = now.camera.position;
    const cold = now.month >= 11 || now.month <= 3 || now.temp < COLD_C;
    const dt = Math.min(now.pace, 1);
    const times: Times = { hour: now.hour, cold, fed: false };
    let any = false;
    for (const [i, h] of this.herds.entries()) {
      const d = Math.hypot(h.x - cam.x, h.z - cam.z, 0) - h.r;
      if (d > LIVE_M) {
        h.away += now.dt;
        continue;
      }
      any = true;
      // The ground got finer: everything is put on it at once. Paused, the app draws no more pictures once all is loaded,
      // and whoever waits for a later one stands in the ground until then.
      const l = this.lodsOf(h);
      if (h.lods < 0 && l < 0) continue;
      if ((l >= 0 && l !== h.lods) || (i + this.round) % 37 === 0) {
        if (l >= 0 && l !== h.lods) {
          h.lods = l;
          for (const [k, p] of h.herd.pools.entries()) {
            const level = poolLevel(h.e.pools[k]!, (x, z) => this.tiles.heightAt(x, z));
            if (level === level) p.level = level;
          }
        }
        for (const a of h.herd.animals) a.stale = true;
      }
      times.fed = fed.has(h.e.id);
      if (h.away > AWAY_S) h.herd.settle(times);
      h.away = 0;
      // far herds think every fourth frame
      const every = d > 350 ? 4 : 1;
      if ((i + this.round) % every === 0) h.herd.update(dt * every, times);
      for (const a of h.herd.animals) if (a.stale && !a.inside) h.herd.lay(a);
    }
    this.round++;
    this.mesh.visible = this.shadows.visible = any && uZooIn.value > 0;
    if (this.mesh.visible) this.draw(now, cam);
    this.ms = performance.now() - from;
  }

  private draw(now: ZooNow, cam: THREE.Vector3): void {
    const o = this.o;
    let n = 0;
    const sun = 0.2 + 0.3 * now.day;
    for (const s of this.shown) {
      const a = s.a;
      const d = Math.hypot(a.x - cam.x, a.y - cam.y, a.z - cam.z);
      const gone = Math.min(MOST_M, FAR_PER_M * s.size);
      const seen = !a.inside && a.y === a.y && s.h.away === 0 && d < gone;
      if (!seen) {
        if (s.on) {
          this.mesh.setVisibleAt(s.near, false);
          this.mesh.setVisibleAt(s.far, false);
          s.on = false;
        }
        continue;
      }
      const swap = NEAR_PER_M * s.size + 6;
      const want = d < swap * (s.fine > 0.5 ? 1.1 : 1) ? 1 : 0;
      if (!s.on) s.fine = want;
      else if (s.fine !== want)
        s.fine = Math.min(1, Math.max(0, s.fine + (Math.sign(want - s.fine) * now.dt) / SWAP_S));
      s.on = true;
      const f = a.shown * uZooIn.value * Math.min(1, (gone - d) / (0.15 * gone));
      // while it dissolves in or out only one body is drawn, or both patterns would overlap
      const both = f > 0.999 && s.fine > 0 && s.fine < 1;
      const nearOn = both || s.fine >= 0.5;
      const farOn = both || !nearOn;
      this.mesh.setVisibleAt(s.near, nearOn);
      this.mesh.setVisibleAt(s.far, farOn);
      o.position.set(a.x, a.y, a.z);
      o.rotation.set(0, -a.heading, a.pitch);
      o.scale.setScalar(a.scale);
      o.updateMatrix();
      const tail = Math.sin((now.clock ?? 0) * 0.9 + s.near) * 0.22;
      const beat = Math.sin((now.clock ?? 0) * Math.min(26, 9 / Math.sqrt(a.row.H + 0.05))) * 0.75;
      if (nearOn) this.pose(s.near, s, both ? s.fine : f, tail, beat);
      if (farOn) this.pose(s.far, s, both ? -1 - s.fine : f, tail, beat);
      if (d < SHADOW_M && n < SHADOWS && a.doing !== 'flies') {
        const w = s.g.frame;
        o.position.y += 0.05;
        o.scale.set(1.05 * w.half * a.scale, 1, 1.35 * w.wide * a.scale);
        o.updateMatrix();
        this.shadows.setMatrixAt(n, o.matrix);
        this.dark[n++] = sun * f * (1 - d / SHADOW_M) * (a.doing === 'swims' ? 0.3 : 1);
      }
    }
    this.shadows.count = n;
    this.shadows.instanceMatrix.needsUpdate = true;
    (this.shadows.geometry.getAttribute('aDark') as THREE.BufferAttribute).needsUpdate = true;
    this.poses.texture.needsUpdate = true;
  }

  private pose(slot: number, s: Shown, fade: number, tail: number, beat: number): void {
    const a = s.a;
    this.mesh.setMatrixAt(slot, this.o.matrix);
    this.poses.set(slot, 0, a.phase, a.shape.stride, a.walk, a.head);
    this.poses.set(slot, 1, a.lie, a.look, tail, fade);
    this.poses.set(slot, 2, a.wings, beat, 0.12 * Math.sin(3 * tail), a.shape.gait);
  }

  /** The animal that a ray meets first, or null. */
  pick(ray: THREE.Ray, most: number): Hit | null {
    let best: Shown | null = null;
    let near = most;
    const c = new THREE.Vector3();
    for (const s of this.shown) {
      if (!s.on) continue;
      c.set(s.a.x, s.a.y + 0.5 * s.a.row.H * s.a.scale, s.a.z);
      const d = c.distanceTo(ray.origin);
      const r = 0.55 * s.size + 0.004 * d;
      if (d - r < near && ray.distanceToPoint(c) < r) [near, best] = [d - r, s];
    }
    if (!best) return null;
    return {
      enclosure: this.zoo.enclosures.indexOf(best.h.e),
      which: best.h.herd.animals.indexOf(best.a),
      d: near,
    };
  }

  /** The largest animal that is out in an enclosure, for pictures. */
  biggest(
    id: string,
  ): { x: number; y: number; z: number; size: number; heading: number; species: string } | null {
    let best: Shown | null = null;
    for (const s of this.shown) if (s.h.e.id === id && !s.a.inside && (!best || s.size > best.size)) best = s;
    return (
      best && {
        x: best.a.x,
        y: best.a.y,
        z: best.a.z,
        size: best.size,
        heading: best.a.heading,
        species: best.a.species,
      }
    );
  }

  stats(): Record<string, unknown> {
    const out: Record<string, number> = {};
    for (const s of this.shown) out[s.a.doing] = (out[s.a.doing] ?? 0) + 1;
    return { animals: this.shown.length, drawn: this.shown.filter((s) => s.on).length, doing: out, animalMs: Math.round(this.ms * 100) / 100 }; // prettier-ignore
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.shadows.removeFromParent();
    this.shadows.geometry.dispose();
    (this.shadows.material as THREE.Material).dispose();
    this.poses.texture.dispose();
    this.mat.dispose();
  }
}
