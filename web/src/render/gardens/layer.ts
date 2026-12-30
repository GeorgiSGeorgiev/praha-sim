// The gardens round the houses (pipeline gardens/, stage 16): squares of 500 m, loaded near the camera. Close
// by, patches of PATCH_M with everything; farther off one simple mesh per square. Both are laid on the ground
// again when the terrain under them changes its detail.
import * as THREE from 'three';
import { fetchJson } from '../../data/decode';
import { TILE } from '../../data/tile';
import type { TileManager } from '../tiles/tile-manager';
import { areaMaterial } from './area-look';
import { AreaMesh, areaRows, lifter, type AreaRow } from './area-mesh';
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
import { clumpDepth, SHRUB_NEAR_M, shrubForm, shrubGeometry, shrubMaterials } from './shrub-look';
import type { Sky } from '../../core/park-play';
import { Residents } from './residents';
import { AREA, type GardenSquare } from './style';
import { growth } from './growth';
import { leafy, reachOf, thingMaterial } from './thing-look';
import { THING } from './thing-kinds';
import { CAR_KINDS, DRAWN, thingGeometry } from './thing-models';

const PATCH_M = 125;
/** Height of the shrub's model (dm). */
const SHRUB_DM = 14.5;
/** Ivy up a wall lies flat on it: its depth and width for its height. */
const CLIMB = [0.22, 0.75] as const;
/** Keys from here on: the leafy shrubs near the camera, by form. */
const NEAR_SHRUB = 1000;
const NEAR_CLIMB = 2000;
const ownOf = (v: number): number => (v % 100) / 100 + 0.005;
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
  /** kind, x, z, turn (degrees), own number (a shrub's holds its height too), and for what grows along
   * a fence the lift of the surface it stands on. */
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
  private readonly shrubs = shrubMaterials();
  private readonly clump = clumpDepth();
  private readonly residents: Residents;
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
    /** Has the shaders of an object made off the main thread; done when they are there. */
    private readonly compile: (o: THREE.Object3D) => Promise<unknown> = () => Promise.resolve(),
  ) {
    this.root.name = 'gardens';
    scene.add(this.root);
    this.residents = new Residents(scene, this.heightAt);
    this.squares = (index?.has ?? []).map((key) => {
      const [i, j] = key.split('_').map(Number) as [number, number];
      const [x, z] = [i * index!.cell, j * index!.cell];
      return { x, z, key, state: 'none', runs: [], far: null, farLod: -1, born: -1, patches: [] };
    });
  }

  /** Whether the shaders of everything here are made: before that nothing is laid. */
  private warm: 'no' | 'soon' | 'yes' = 'no';

  /** Made at their first use, these shaders held the picture up for 3 s on the way down to a street (2026-12-30). */
  private warmUp(): void {
    if (this.warm !== 'no') return;
    this.warm = 'soon';
    const dot = new THREE.BufferGeometry();
    // (without normals they would be other shaders)
    for (const name of ['position', 'normal'])
      dot.setAttribute(name, new THREE.Float32BufferAttribute([0, 1, 0], 3));
    const g = new THREE.Group();
    const { solid, open, far } = this.fences;
    for (const m of [this.ground, this.sheds, solid, open, far]) g.add(new THREE.Mesh(dot, m));
    for (const m of [...this.things.values(), this.shrubs.look]) g.add(new THREE.InstancedMesh(dot, m, 1));
    void this.compile(g)
      .catch(() => {}) // (then they are made when they are drawn)
      .finally(() => {
        this.warm = 'yes';
        for (const m of g.children) if (m instanceof THREE.InstancedMesh) m.dispose();
        dot.dispose();
      });
  }

  /** Every square near the camera is there and laid (for tests and pictures). */
  ready = false;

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
      if (q.state !== 'here' || this.warm !== 'yes') continue;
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
    this.ready = !laid && !next && this.loading === 0 && this.warm !== 'soon';
    if (next) this.warmUp();
    if (next && this.loading < LOADS) this.load(next);
  }

  /** The people in the gardens. `pace`: seconds of the game this frame, `hours`: its time. */
  live(pace: number, dt: number, sky: Sky, hours: number, camera: THREE.Camera): void {
    this.residents.update(pace, dt, sky, Math.floor(hours * 4), camera.position, () => this.near());
  }

  private *near(): Generator<readonly number[][]> {
    for (const q of this.squares) for (const p of q.patches) if (p.group?.visible) yield p.things;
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
    const rows = areaRows(d);
    for (const a of rows) {
      const p = slot(a.rings[0]![0]!, a.rings[0]![1]!);
      p.areas.push(a);
      for (let k = 0; k < a.rings[0]!.length; k += 2)
        p.box.expandByPoint(v.set(a.rings[0]![k]!, a.rings[0]![k + 1]!));
    }
    for (const [kind, cx, cz, turn, own] of d.things as [number, number, number, number, number][]) {
      const [x, z] = [d.x + cx / 100, d.z + cz / 100];
      const p = slot(x, z);
      p.things.push([kind, x, z, turn, own]);
      p.box.expandByPoint(v.set(x, z));
    }
    // (beside a pavement a weed stands on that, not on the ground under it)
    const lift = lifter(rows);
    for (const p of patches) for (const t of growth(p.runs)) p.things.push(t.concat(lift(t[1]!, t[2]!)));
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
    if (q.far) q.far.name = 'garden far';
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
    const heights = p.things.map(([, x, z, , , lift]) => {
      const y = this.tiles.heightAt(x!, z!);
      return lift === undefined ? y : y + Math.max(lift, this.tiles.liftAt(x!, z!));
    });
    if (heights.some(Number.isNaN)) return false;
    const born = p.born < 0 ? uGardenNow.value : p.born;
    this.clear(p);
    p.born = born;
    const g = new THREE.Group();
    const { solid, open, depth } = this.fences;
    const put = (name: string, m: THREE.Mesh | null, order = 0, casts = false): void => {
      if (!m) return;
      m.name = name; // (for the frame time tool, tests/e2e/tools/frameprof.mjs)
      m.renderOrder = order;
      if (casts) m.castShadow = true;
      g.add(m);
    };
    put('garden ground', lying.mesh(this.ground, born), 1);
    put('garden sheds', standing.mesh(this.sheds, born), 0, true);
    put('garden fences', parts.solid.mesh(bodyBox, solid, depth, born));
    put('garden fences', parts.posts.mesh(bodyBox, solid, depth, born));
    put('garden wire', parts.open.mesh(bodyBox, open, null, born), 2);
    this.putThings(p.things, heights, born, g);
    p.group = g;
    p.lod = lod;
    this.root.add(g);
    this.shadowsChanged();
    return true;
  }

  /** The things of a patch, one instanced mesh per kind and form. */
  private putThings(list: number[][], heights: number[], born: number, into: THREE.Group): void {
    const by = new Map<number, number[]>();
    const put = (key: number, i: number): void => {
      (by.get(key) ?? by.set(key, []).get(key)!).push(i);
    };
    list.forEach(([kind, , , , v], i) => {
      if (kind === THING.car) return put(THING.car + 100 * (v! % CAR_KINDS), i);
      put(kind!, i);
      if (kind === THING.shrub) put(NEAR_SHRUB + shrubForm(ownOf(v!), Math.floor(v! / 100) / 10), i);
      if (kind === THING.climber) put(NEAR_CLIMB, i);
    });
    for (const [key, rows] of by) {
      const near = key >= NEAR_SHRUB;
      const climbs = key === NEAR_CLIMB || key === THING.climber;
      const kind = climbs ? THING.climber : near ? THING.shrub : key % 100;
      const shape = near
        ? shrubGeometry(climbs ? 0 : key - NEAR_SHRUB)
        : thingGeometry(kind, Math.floor(key / 100));
      const mat = near ? this.shrubs.look : this.things.get(kind);
      if (!shape || !mat) continue;
      // (the instances' own numbers go into a geometry of their own that shares the shape)
      const g = new THREE.BufferGeometry();
      borrow(g, shape, ['position', 'normal', near ? 'aCard' : 'aPaint']);
      const own = new Float32Array(2 * rows.length);
      const m = new THREE.InstancedMesh(g, mat, rows.length);
      rows.forEach((i, k) => {
        const [, x, z, turn, v] = list[i]! as [number, number, number, number, number];
        // (a shrub's number holds its height in decimetres too: gardens/things.py)
        const s = leafy(kind) ? Math.floor(v / 100) / (near ? 10 : SHRUB_DM) : 1;
        const spin = kind === THING.shrub ? v : (-turn * Math.PI) / 180;
        if (climbs) SIZE.set(CLIMB[0], s, CLIMB[1] * s);
        else SIZE.set(s, s * (0.85 + 0.3 * ((v * 7) % 10) * 0.1), s);
        POSE.makeRotationY(spin).scale(SIZE);
        m.setMatrixAt(k, POSE.setPosition(x, heights[i]! + 0.03, z));
        own.set([leafy(kind) ? ownOf(v) : v / 1000 + 0.0005, born], 2 * k);
      });
      g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(own, 2));
      m.computeBoundingSphere();
      m.name = near ? 'garden shrubs' : leafy(kind) ? 'garden clumps' : 'garden things';
      m.receiveShadow = true;
      m.castShadow = kind !== THING.weed;
      if (leafy(kind)) m.customDepthMaterial = near ? this.shrubs.depth : this.clump;
      m.userData.reach = near ? SHRUB_NEAR_M[1] : reachOf(kind)[1];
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
    this.residents.dispose();
    for (const q of this.squares) this.drop(q);
    this.root.removeFromParent();
    for (const m of [
      ...Object.values(this.fences),
      this.ground,
      this.sheds,
      ...this.things.values(),
      ...Object.values(this.shrubs),
      this.clump,
    ])
      (m as THREE.Material).dispose();
  }
}
