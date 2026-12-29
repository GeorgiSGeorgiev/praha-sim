// The gardens round the houses (pipeline gardens/, stage 16): squares of 500 m, loaded near the camera. Close
// by, patches of PATCH_M with everything; farther off one simple mesh per square. Both are laid on the ground
// again when the terrain under them changes its detail.
import * as THREE from 'three';
import { fetchJson } from '../../data/decode';
import { TILE } from '../../data/tile';
import type { TileManager } from '../tiles/tile-manager';
import { areaMaterial } from './area-look';
import { AreaMesh, areaRows, type AreaRow } from './area-mesh';
import { FAR_M, fenceMaterials, NEAR_M, uGardenNow } from './fence-look';
import {
  bodyBox,
  borrow,
  Boxes,
  farBox,
  layFar,
  layNear,
  release,
  stretches,
  type Stretch,
} from './fence-mesh';
import { AREA, type GardenSquare } from './style';
import { reachOf, thingMaterial } from './thing-look';
import { CAR_KINDS, DRAWN, THING, thingGeometry } from './thing-models';

const PATCH_M = 125;
/** Height of the shrub's model (dm). */
const SHRUB_DM = 14.5;
const POSE = new THREE.Matrix4();
const SIZE = new THREE.Vector3();
const LOADS = 3; // files at a time
/** Metres beyond the last sight at which a square comes in, and at which it goes. */
const AHEAD_M = 150;
const KEEP_M = 600;

export interface GardenIndex {
  cell: number;
  path: string;
  /** "i_j" of the squares that have a file. */
  has: string[];
}

interface Patch {
  box: THREE.Box2;
  runs: Stretch[];
  areas: AreaRow[];
  /** kind, x, z, turn, variant 0 – 999. */
  things: number[][];
  group: THREE.Group | null;
  lod: number;
  born: number;
}

interface Square {
  x: number;
  z: number;
  key: string;
  state: 'none' | 'loading' | 'here' | 'failed';
  runs: Stretch[];
  far: THREE.Mesh | null;
  farLod: number;
  born: number;
  patches: Patch[];
}

export class Gardens {
  private readonly root = new THREE.Group();
  private readonly squares: Square[];
  private readonly fences = fenceMaterials();
  private readonly ground = areaMaterial(false);
  private readonly sheds = areaMaterial(true);
  private readonly things = new Map(DRAWN.map((k) => [k, thingMaterial(k)]));
  private loading = 0;
  private disposed = false;
  private readonly at = new THREE.Vector2();
  private readonly heightAt = (x: number, z: number): number => this.tiles.heightAt(x, z);

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly index: GardenIndex | undefined,
    private readonly url: (file: string) => string,
    private readonly shadowsChanged: () => void,
  ) {
    this.root.name = 'gardens';
    scene.add(this.root);
    this.squares = (index?.has ?? []).map((key) => {
      const [i, j] = key.split('_').map(Number) as [number, number];
      const [x, z] = [i * index!.cell, j * index!.cell];
      return { x, z, key, state: 'none', runs: [], far: null, farLod: -1, born: -1, patches: [] };
    });
  }

  /** Every square near the camera is there and laid (for tests and pictures). */
  get ready(): boolean {
    return this.loading === 0 && !this.squares.some((q) => q.state === 'here' && !q.far && q.born < 0);
  }

  update(camera: THREE.Camera, now: number): void {
    uGardenNow.value = now / 1000;
    if (!this.index) return;
    const { x, y, z } = camera.position;
    const cell = this.index.cell;
    this.at.set(x, z);
    const over = Math.max(0, y - this.groundUnder(x, z));
    let laid = false;
    let next: Square | null = null;
    let nextD = Infinity;
    for (const q of this.squares) {
      const flat = Math.hypot(Math.max(q.x - x, 0, x - q.x - cell), Math.max(q.z - z, 0, z - q.z - cell));
      const d = Math.hypot(flat, over);
      if (q.state === 'none') {
        if (d < FAR_M[1] + AHEAD_M && d < nextD) [next, nextD] = [q, d];
        continue;
      }
      if (q.state !== 'here') continue;
      if (d > FAR_M[1] + KEEP_M) {
        this.drop(q);
        continue;
      }
      if (q.far) q.far.visible = d < FAR_M[1];
      const lod = this.tiles.view(Math.floor(q.x / TILE), Math.floor(q.z / TILE))?.lod ?? -1;
      if (lod < 0) continue;
      if (!laid && lod !== q.farLod && d < FAR_M[1]) laid = this.layFarOf(q, lod);
      if (d > NEAR_M[1]) {
        for (const p of q.patches) if (p.group) this.clear(p);
        continue;
      }
      for (const p of q.patches) {
        const pd = Math.hypot(p.box.distanceToPoint(this.at), over);
        if (p.group) {
          p.group.visible = pd < NEAR_M[1];
          for (const m of p.group.children)
            if (m.userData.reach) m.visible = pd < (m.userData.reach as number);
        }
        if (!laid && pd < NEAR_M[1] && p.lod !== lod) laid = this.layPatch(p, lod);
      }
    }
    if (next && this.loading < LOADS) this.load(next);
  }

  private groundUnder(x: number, z: number): number {
    const y = this.tiles.heightAt(x, z);
    return Number.isNaN(y) ? 200 : y;
  }

  private load(q: Square): void {
    q.state = 'loading';
    this.loading++;
    fetchJson<GardenSquare>(this.url(this.index!.path.replace('{key}', q.key)))
      .then((d) => {
        if (!this.disposed) this.sort(q, d);
      })
      .catch((err) => {
        q.state = 'failed';
        console.warn('garden square not loaded', q.key, err);
      })
      .finally(() => this.loading--);
  }

  /** Shares a square's things out to its patches. */
  private sort(q: Square, d: GardenSquare): void {
    if (d.version !== 1) throw new Error(`garden version ${d.version}`);
    const n = Math.ceil(this.index!.cell / PATCH_M);
    const patches: Patch[] = [];
    for (let k = 0; k < n * n; k++)
      patches.push({
        box: new THREE.Box2(),
        runs: [],
        areas: [],
        things: [],
        group: null,
        lod: -1,
        born: -1,
      });
    const v = new THREE.Vector2();
    // (a line may start just outside: the patch at the edge takes it)
    const slot = (x: number, z: number): Patch => {
      const c = (t: number): number => Math.min(n - 1, Math.max(0, Math.floor(t / PATCH_M)));
      return patches[c(z - q.z) * n + c(x - q.x)]!;
    };
    q.runs = stretches(d);
    for (const s of q.runs) {
      const p = slot((s[0] + s[2]) / 2, (s[1] + s[3]) / 2);
      p.runs.push(s);
      p.box.expandByPoint(v.set(s[0], s[1])).expandByPoint(v.set(s[2], s[3]));
    }
    for (const a of areaRows(d)) {
      const p = slot(a.rings[0]![0]!, a.rings[0]![1]!);
      p.areas.push(a);
      for (let k = 0; k < a.rings[0]!.length; k += 2)
        p.box.expandByPoint(v.set(a.rings[0]![k]!, a.rings[0]![k + 1]!));
    }
    for (const [kind, cx, cz, turn, own] of d.things as [number, number, number, number, number][]) {
      const [x, z] = [d.x + cx / 100, d.z + cz / 100];
      const p = slot(x, z);
      p.things.push([kind, x, z, (turn * Math.PI) / 180, own]);
      p.box.expandByPoint(v.set(x, z));
    }
    q.patches = patches.filter((p) => p.runs.length + p.areas.length + p.things.length > 0);
    q.state = 'here';
  }

  private layFarOf(q: Square, lod: number): boolean {
    const b = new Boxes();
    if (!layFar(q.runs, this.heightAt, b)) return false;
    if (q.born < 0) q.born = uGardenNow.value;
    q.far?.removeFromParent();
    if (q.far) release(q.far.geometry);
    q.far = b.mesh(farBox, this.fences.far, null, q.born);
    if (q.far) this.root.add(q.far);
    q.farLod = lod;
    return true;
  }

  private layPatch(p: Patch, lod: number): boolean {
    const parts = { solid: new Boxes(), open: new Boxes(), posts: new Boxes() };
    if (!layNear(p.runs, this.heightAt, parts)) return false;
    const [lying, standing] = [new AreaMesh(), new AreaMesh()];
    for (const a of p.areas) {
      const view = this.tiles.view(Math.floor(a.rings[0]![0]! / TILE), Math.floor(a.rings[0]![1]! / TILE));
      if (!view) return false;
      const to = a.kind === AREA.shed || a.kind === AREA.pool ? standing : lying;
      if (!to.add(a, view.grid.cell, this.heightAt)) return false;
    }
    const heights = p.things.map((t) => this.tiles.heightAt(t[1]!, t[2]!));
    if (heights.some(Number.isNaN)) return false;
    const born = p.born < 0 ? uGardenNow.value : p.born;
    this.clear(p);
    p.born = born;
    const g = new THREE.Group();
    const { solid, open, depth } = this.fences;
    const put = (m: THREE.Mesh | null, order = 0, casts = false): void => {
      if (!m) return;
      m.renderOrder = order;
      if (casts) m.castShadow = true;
      g.add(m);
    };
    put(lying.mesh(this.ground, born), 1);
    put(standing.mesh(this.sheds, born), 0, true);
    put(parts.solid.mesh(bodyBox, solid, depth, born));
    put(parts.posts.mesh(bodyBox, solid, depth, born));
    put(parts.open.mesh(bodyBox, open, null, born), 2);
    this.putThings(p.things, heights, born, g);
    p.group = g;
    p.lod = lod;
    this.root.add(g);
    this.shadowsChanged();
    return true;
  }

  /** The things of a patch, one instanced mesh per kind. */
  private putThings(list: number[][], heights: number[], born: number, into: THREE.Group): void {
    const by = new Map<number, number[]>();
    list.forEach((t, i) => {
      const key = t[0]! + (t[0] === THING.car ? 100 * (t[4]! % CAR_KINDS) : 0);
      (by.get(key) ?? by.set(key, []).get(key)!).push(i);
    });
    for (const [key, rows] of by) {
      const kind = key % 100;
      const shape = thingGeometry(kind, Math.floor(key / 100));
      const mat = this.things.get(kind);
      if (!shape || !mat) continue;
      // (the instances' own numbers go into a geometry of their own that shares the shape)
      const g = new THREE.BufferGeometry();
      borrow(g, shape, ['position', 'normal', 'aPaint']);
      const own = new Float32Array(2 * rows.length);
      const m = new THREE.InstancedMesh(g, mat, rows.length);
      rows.forEach((i, k) => {
        const [, x, z, turn, v] = list[i]! as [number, number, number, number, number];
        // (a shrub's number holds its height in decimetres too: gardens/things.py)
        const s = kind === THING.shrub ? Math.floor(v / 100) / SHRUB_DM : 1;
        POSE.makeRotationY(-turn).scale(SIZE.set(s, s * (0.85 + 0.3 * ((v * 7) % 10) * 0.1), s));
        m.setMatrixAt(k, POSE.setPosition(x, heights[i]! + 0.03, z));
        own.set([kind === THING.shrub ? (v % 100) / 100 + 0.005 : v / 1000 + 0.0005, born], 2 * k);
      });
      g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(own, 2));
      m.computeBoundingSphere();
      m.castShadow = m.receiveShadow = true;
      m.userData.reach = reachOf(kind)[1];
      into.add(m);
    }
  }

  private clear(p: Patch): void {
    p.group?.removeFromParent();
    p.group?.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o instanceof THREE.Mesh) release(o.geometry as THREE.BufferGeometry);
    });
    p.group = null;
    p.lod = -1;
    p.born = -1;
  }

  private drop(q: Square): void {
    for (const p of q.patches) this.clear(p);
    q.far?.removeFromParent();
    if (q.far) release(q.far.geometry);
    Object.assign(q, { state: 'none', runs: [], far: null, farLod: -1, born: -1, patches: [] });
  }

  dispose(): void {
    this.disposed = true;
    for (const q of this.squares) this.drop(q);
    this.root.removeFromParent();
    for (const m of [...Object.values(this.fences), this.ground, this.sheds, ...this.things.values()])
      (m as THREE.Material).dispose();
  }
}
