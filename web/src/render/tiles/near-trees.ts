// The full tree models (trees/tree-build.ts: middle and fine) of one tile. A tile near the camera reaches
// hundreds of metres past the band
// where the full model gives way to the cheap one (TREE_SWAP), so its trees are picked out here:
// only those that can show are handed to the GPU. The pick is renewed after the camera has moved
// STEP of the band, and reaches MARGIN further than the band, so no tree is ever missing in between.
import * as THREE from 'three';
import { treeDepthMaterial } from '../trees/tree-look';

/** As shares of the band's far edge. */
const STEP = 0.09;
const MARGIN = 0.14;

export class NearTrees {
  readonly mesh: THREE.InstancedMesh;
  private readonly matrices: THREE.InstancedBufferAttribute;
  private readonly colors: THREE.InstancedBufferAttribute;
  private atX = NaN;
  private atY = 0;
  private atZ = 0;
  /** The trees by distance, nearest first, as they were last picked; and how far each is (m²). */
  private readonly order: Uint32Array;
  private readonly far: Float32Array;
  private drawn = 0;
  private casting = 0;

  constructor(
    geometry: THREE.BufferGeometry,
    private readonly srcMatrices: Float32Array,
    private readonly srcColors: Float32Array,
    private readonly total: number,
    material: THREE.Material,
    sphere: THREE.Sphere,
    /** The far edge of the band this model is drawn in (m). */
    private readonly edge: number,
    name: string,
    /** Trees further off than this cast no shadow of this model (m). */
    private readonly shadowM = Infinity,
    /** Nearer trees than this are drawn by the finer models alone (m). */
    private readonly nearest = 0,
  ) {
    this.order = Uint32Array.from({ length: total }, (_, i) => i);
    this.far = new Float32Array(total);
    this.matrices = new THREE.InstancedBufferAttribute(new Float32Array(total * 16), 16);
    this.colors = new THREE.InstancedBufferAttribute(new Float32Array(total * 3), 3);
    this.matrices.setUsage(THREE.DynamicDrawUsage);
    this.colors.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.InstancedMesh(geometry, material, 0);
    m.instanceMatrix = this.matrices;
    m.instanceColor = this.colors;
    m.customDepthMaterial = treeDepthMaterial(true);
    m.boundingSphere = sphere.clone(); // of all the tile's trees
    m.name = `trees ${name}`;
    m.visible = false;
    // the shadow passes take the first ones only: those near enough to cast one
    m.onBeforeShadow = () => void (m.count = this.casting);
    m.onAfterShadow = () => void (m.count = this.drawn);
    this.mesh = m;
  }

  /** Pick the trees around the camera (tile coordinates). Cheap while the camera stays about. */
  update(x: number, y: number, z: number): void {
    if (!this.mesh.visible) return;
    const mx = x - this.atX;
    const my = y - this.atY;
    const mz = z - this.atZ;
    if (mx * mx + my * my + mz * mz < (STEP * this.edge) ** 2) return; // (never true for the first NaN)
    this.atX = x;
    this.atY = y;
    this.atZ = z;
    const src = this.srcMatrices;
    const col = this.srcColors;
    const dst = this.matrices.array;
    const dcol = this.colors.array;
    const reach = (this.edge * (1 + MARGIN)) ** 2;
    const cast = Math.min(reach, (this.shadowM + STEP * this.edge) ** 2);
    const inner = Math.max(0, this.nearest - MARGIN * this.edge) ** 2;
    const { order, far } = this;
    // nearest first: what stands behind a crown then costs nothing, and the first ones are those that cast
    for (let k = 0; k < this.total; k++) {
      const i = order[k]!;
      const o = i * 16;
      const q = (src[o + 12]! - x) ** 2 + (src[o + 13]! - y) ** 2 + (src[o + 14]! - z) ** 2;
      far[i] = q;
      let at = k; // (the order of the last time is nearly right)
      for (; at > 0 && far[order[at - 1]!]! > q; at--) order[at] = order[at - 1]!;
      order[at] = i;
    }
    let n = 0;
    this.casting = 0;
    for (let k = 0; k < this.total; k++) {
      const i = order[k]!;
      const q = far[i]!;
      if (q > reach) break;
      if (q < inner) continue;
      for (let e = 0; e < 16; e++) dst[n * 16 + e] = src[i * 16 + e]!;
      for (let e = 0; e < 3; e++) dcol[n * 3 + e] = col[i * 3 + e]!;
      n++;
      if (q <= cast) this.casting = n;
    }
    this.mesh.count = this.drawn = n;
    if (!n) return;
    this.matrices.clearUpdateRanges();
    this.matrices.addUpdateRange(0, n * 16);
    this.matrices.needsUpdate = true;
    this.colors.clearUpdateRanges();
    this.colors.addUpdateRange(0, n * 3);
    this.colors.needsUpdate = true;
  }
}

/** The squares of the full models (m): small, since the graphics chip pays for every tree of a square in the picture. */
const SQUARE_M = 125;
/** The squares of the far trees (m), each of 4 x 4 small ones. */
const FAR_SQUARE_M = 500;

/** Where the squares' trees begin, and the end: the small squares, and the large ones they make up. */
export interface TreeStarts {
  near: number[];
  far: number[];
}

/** The trees of a tile put in order by square, in place. */
export function bySquare(matrices: Float32Array, colors: Float32Array, count: number): TreeStarts {
  const large = new Map<number, Map<number, number[]>>();
  for (let i = 0; i < count; i++) {
    const x = matrices[i * 16 + 12]!;
    const z = matrices[i * 16 + 14]!;
    const f = Math.floor(x / FAR_SQUARE_M) + 64 * Math.floor(z / FAR_SQUARE_M);
    const q = Math.floor(x / SQUARE_M) + 64 * Math.floor(z / SQUARE_M);
    let at = large.get(f);
    if (!at) large.set(f, (at = new Map()));
    const list = at.get(q);
    if (list) list.push(i);
    else at.set(q, [i]);
  }
  const m = matrices.slice(0, count * 16);
  const c = colors.slice(0, count * 3);
  const starts: TreeStarts = { near: [], far: [] };
  let n = 0;
  for (const at of large.values()) {
    starts.far.push(n);
    for (const list of at.values()) {
      starts.near.push(n);
      for (const i of list) {
        matrices.set(m.subarray(i * 16, i * 16 + 16), n * 16);
        colors.set(c.subarray(i * 3, i * 3 + 3), n * 3);
        n++;
      }
    }
  }
  starts.near.push(n);
  starts.far.push(n);
  return starts;
}

/** The ball round the trees \`from\` to \`to\`, as wide and high as they are. */
function ballOf(matrices: Float32Array, from: number, to: number): THREE.Sphere {
  const box = new THREE.Box3();
  const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = from; i < to; i++) {
    const o = i * 16;
    const wide = 0.75 * Math.max(Math.hypot(matrices[o]!, matrices[o + 2]!), matrices[o + 5]!);
    const y = matrices[o + 13]!;
    a.set(matrices[o + 12]! - wide, y - 1, matrices[o + 14]! - wide);
    b.set(matrices[o + 12]! + wide, y + 1.25 * matrices[o + 5]!, matrices[o + 14]! + wide);
    box.expandByPoint(a).expandByPoint(b);
  }
  return box.getBoundingSphere(new THREE.Sphere());
}

/**
 * The cards of a tile's trees in squares: one mesh for the whole tile drew five times as many trees as the picture
 * shows, half of them past the distance they are drawn at (24 of 70 ms, 2026-12-30).
 */
export class FarTreeSquares {
  readonly root = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];

  constructor(
    geometry: THREE.BufferGeometry,
    /** Of all trees of the tile, in its own coordinates. */
    readonly matrices: Float32Array,
    colors: Float32Array,
    starts: readonly number[],
    material: THREE.Material,
    /** Nearer than this the full models stand alone (m). */
    private readonly nearest: number,
  ) {
    this.root.name = 'trees';
    for (let k = 0; k + 1 < starts.length; k++) {
      const [from, to] = [starts[k]!, starts[k + 1]!];
      const m = new THREE.InstancedMesh(geometry, material, 0);
      m.instanceMatrix = new THREE.InstancedBufferAttribute(matrices.subarray(from * 16, to * 16), 16);
      m.instanceColor = new THREE.InstancedBufferAttribute(colors.subarray(from * 3, to * 3), 3);
      m.count = to - from;
      m.customDepthMaterial = treeDepthMaterial(false);
      m.boundingSphere = ballOf(matrices, from, to);
      m.name = 'trees';
      this.meshes.push(m);
      this.root.add(m);
    }
  }

  get castShadow(): boolean {
    return this.meshes[0]?.castShadow ?? false;
  }

  set castShadow(on: boolean) {
    for (const m of this.meshes) m.castShadow = on;
  }

  /** The squares between the full models and the edge of the trees (camera in tile coordinates). */
  update(x: number, y: number, z: number, radius: number): void {
    if (!this.root.visible) return;
    for (const m of this.meshes) {
      const { center: c, radius: r } = m.boundingSphere!;
      const d = Math.sqrt((c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2);
      m.visible = d - r < radius && d + r > this.nearest;
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.root.clear();
  }
}

interface TreeSquare {
  from: number;
  to: number;
  ball: THREE.Sphere;
  near: NearTrees | null;
}

/**
 * One model of a tile's trees in squares, so that only the squares in the picture are drawn (and those whose shadows
 * fall into it): a wood of thousands of trees stands round the camera, most of it behind.
 */
export class NearTreeSquares {
  readonly root = new THREE.Group();
  private readonly squares: TreeSquare[] = [];
  private shadows = false;
  private readonly sample: THREE.InstancedMesh;

  constructor(
    private readonly geometry: THREE.BufferGeometry,
    private readonly matrices: Float32Array,
    private readonly colors: Float32Array,
    starts: readonly number[],
    private readonly material: THREE.Material,
    private readonly edge: number,
    /** Trees further off than this cast no shadow of this model (m); 0: none does. */
    private readonly shadowM: number,
    private readonly name: string,
    private readonly nearest = 0,
  ) {
    this.root.visible = false;
    // (never drawn: by it the tile's shaders are made before the first tree comes near, tile-manager.ts prepare)
    this.sample = new THREE.InstancedMesh(geometry, material, 0);
    this.sample.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
    this.sample.visible = false;
    this.root.add(this.sample);
    for (let k = 0; k + 1 < starts.length; k++) {
      const [from, to] = [starts[k]!, starts[k + 1]!];
      this.squares.push({ from, to, ball: ballOf(matrices, from, to), near: null });
    }
  }

  get castShadow(): boolean {
    return this.shadows;
  }

  set castShadow(on: boolean) {
    this.shadows = on;
    if (!on) for (const s of this.squares) if (s.near) s.near.mesh.castShadow = false;
  }

  update(x: number, y: number, z: number): void {
    if (!this.root.visible) return;
    for (const s of this.squares) {
      const c = s.ball.center;
      const d = Math.sqrt((c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2) - s.ball.radius;
      const on = d < this.edge;
      if (!s.near) {
        if (!on) continue;
        s.near = new NearTrees(
          this.geometry,
          this.matrices.subarray(s.from * 16, s.to * 16),
          this.colors.subarray(s.from * 3, s.to * 3),
          s.to - s.from,
          this.material,
          s.ball,
          this.edge,
          this.name,
          this.shadowM,
          this.nearest,
        );
        this.root.add(s.near.mesh);
        s.near.mesh.updateWorldMatrix(true, false); // (a tile's group is frozen once it stands: tile-view.ts)
      }
      s.near.mesh.visible = on;
      s.near.mesh.castShadow = this.shadows && d < this.shadowM;
      s.near.update(x, y, z);
    }
  }

  /** The buffers of the squares; geometry and material belong to others. */
  dispose(): void {
    this.sample.dispose();
    for (const s of this.squares) s.near?.mesh.dispose();
    this.root.clear();
  }
}
