// The trees of one tile by model. How detailed a tree is drawn stands on a scale of its own (trees/tree-levels.ts),
// which only its distance moves; here the trees of each model are picked out, and of those only the ones in the
// picture are handed to the graphics chip. What is picked never changes how a tree looks.
import * as THREE from 'three';
import type { TreeLevels } from '../trees/tree-levels';
import { treeDepthMaterial } from '../trees/tree-look';

/** What the camera moves between the pick and the picture (m). */
const SIGHT_MARGIN_M = 3;

const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1] as const;

/** What the camera sees, for picking trees: four sides of the picture, seen from the camera (scene directions). */
export class TreeSight {
  /** Normals into the picture: x, y, z each. */
  readonly sides = new Float32Array(12);
  /** Goes up whenever the camera turned or its opening changed. */
  version = 0;
  private readonly inv = new THREE.Matrix4();
  private readonly was = new THREE.Matrix4();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  look(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.inv.copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);
    if (this.version && this.inv.equals(this.was)) return;
    this.was.copy(this.inv);
    this.version++;
    const { a, b, sides, inv } = this;
    for (let i = 0; i < 4; i++) {
      const j = ((i + 1) % 4) * 2;
      a.set(CORNERS[i * 2]!, CORNERS[i * 2 + 1]!, 0.5).applyMatrix4(inv);
      b.set(CORNERS[j]!, CORNERS[j + 1]!, 0.5).applyMatrix4(inv);
      a.cross(b).normalize();
      a.toArray(sides, i * 3);
    }
    // turned so that the middle of the picture lies on the good side of each
    b.set(0, 0, 0.5).applyMatrix4(inv);
    for (let i = 0; i < 12; i += 3)
      if (sides[i]! * b.x + sides[i + 1]! * b.y + sides[i + 2]! * b.z < 0)
        for (let k = 0; k < 3; k++) sides[i + k] = -sides[i + k]!;
  }

  /** Is anything of a ball in the picture? Its place from the camera, its radius (m). */
  sees(x: number, y: number, z: number, r: number): boolean {
    const s = this.sides;
    for (let i = 0; i < 12; i += 3) if (s[i]! * x + s[i + 1]! * y + s[i + 2]! * z < -r) return false;
    return true;
  }
}

/** The trees of one square that one model draws. */
class NearTrees {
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
  private saw = 0;
  private version = -1;

  constructor(
    geometry: THREE.BufferGeometry,
    private readonly srcMatrices: Float32Array,
    private readonly srcColors: Float32Array,
    private readonly levels: Float32Array,
    private readonly total: number,
    material: THREE.Material,
    sphere: THREE.Sphere,
    /** Trees from here up to (not with) there on the scale. */
    private readonly from: number,
    private readonly to: number,
    name: string,
    /** Drawn in the shadow passes only: the picture has a mesh of its own, with the trees it shows. */
    private readonly shade: boolean,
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
    m.boundingSphere = sphere.clone(); // of all the square's trees
    m.name = `trees ${name}`;
    if (shade) {
      m.castShadow = true;
      m.onBeforeShadow = () => void (m.count = this.drawn);
      m.onAfterShadow = () => void (m.count = 0);
    }
    this.mesh = m;
  }

  /**
   * Pick the trees (camera in tile coordinates); `version` tells whether any moved on the scale. With `sight` only
   * those in the picture: a wood stands all round the camera, and the graphics chip pays for every corner of it.
   */
  update(x: number, y: number, z: number, version: number, sight?: TreeSight): void {
    const [mx, my, mz] = [x - this.atX, y - this.atY, z - this.atZ];
    // (never true for the first NaN)
    const moved = sight && !(mx * mx + my * my + mz * mz < 0.01);
    if (!moved && version === this.version && (sight?.version ?? 0) === this.saw) return;
    this.saw = sight?.version ?? 0;
    this.version = version;
    this.atX = x;
    this.atY = y;
    this.atZ = z;
    const src = this.srcMatrices;
    const col = this.srcColors;
    const dst = this.matrices.array;
    const dcol = this.colors.array;
    const { order, far, levels, from, to } = this;
    if (sight) {
      // nearest first: what stands behind a crown then costs nothing
      for (let k = 0; k < this.total; k++) {
        const i = order[k]!;
        const o = i * 16;
        const q = (src[o + 12]! - x) ** 2 + (src[o + 13]! - y) ** 2 + (src[o + 14]! - z) ** 2;
        far[i] = q;
        let at = k; // (the order of the last time is nearly right)
        for (; at > 0 && far[order[at - 1]!]! > q; at--) order[at] = order[at - 1]!;
        order[at] = i;
      }
    }
    let n = 0;
    for (let k = 0; k < this.total; k++) {
      const i = order[k]!;
      const l = levels[i]!;
      if (l < from || l >= to) continue;
      if (sight) {
        const o = i * 16;
        const high = src[o + 5]!;
        // (a little more than the tree: it leans in the wind, and the camera may still move before the picture)
        const r = 0.8 * Math.max(Math.hypot(src[o]!, src[o + 2]!), high) + SIGHT_MARGIN_M + 0.03 * Math.sqrt(far[i]!); // prettier-ignore
        if (!sight.sees(src[o + 12]! - x, src[o + 13]! + 0.5 * high - y, src[o + 14]! - z, r)) continue;
      }
      for (let e = 0; e < 16; e++) dst[n * 16 + e] = src[i * 16 + e]!;
      for (let e = 0; e < 3; e++) dcol[n * 3 + e] = col[i * 3 + e]!;
      n++;
    }
    this.drawn = n;
    this.mesh.count = this.shade ? 0 : n;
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
export function ballOf(matrices: Float32Array, from: number, to: number): THREE.Sphere {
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
    private readonly starts: readonly number[],
    material: THREE.Material,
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

  /** The squares up to the edge of the trees (camera in tile coordinates), and what moved on the scale of models. */
  update(x: number, y: number, z: number, radius: number, levels: TreeLevels): void {
    if (levels.dirtyTo >= 0) this.hand(levels);
    if (!this.root.visible) return;
    for (const m of this.meshes) {
      const { center: c, radius: r } = m.boundingSphere!;
      m.visible = Math.sqrt((c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2) - r < radius;
    }
  }

  private hand(levels: TreeLevels): void {
    for (let k = 0; k < this.meshes.length; k++) {
      const from = Math.max(this.starts[k]!, levels.dirtyFrom) - this.starts[k]!;
      const to = Math.min(this.starts[k + 1]!, levels.dirtyTo + 1) - this.starts[k]!;
      if (to <= from) continue;
      const c = this.meshes[k]!.instanceColor!;
      // (a square not drawn since keeps one range for all of it)
      const had = c.updateRanges[0];
      const a = had ? Math.min(had.start, from * 3) : from * 3;
      const b = had ? Math.max(had.start + had.count, to * 3) : to * 3;
      c.clearUpdateRanges();
      c.addUpdateRange(a, b - a);
      c.needsUpdate = true;
    }
    levels.dirtyFrom = Infinity;
    levels.dirtyTo = -1;
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.root.clear();
  }
}

/**
 * One model of a tile's trees in squares, so that only the squares in the picture are drawn (and those whose shadows
 * fall into it): a wood of thousands of trees stands round the camera, most of it behind.
 */
export class NearTreeSquares {
  readonly root = new THREE.Group();
  /** By square: for the picture, and those that cast a shadow, in the picture or not. */
  private readonly near: (NearTrees | null)[];
  private readonly shade: (NearTrees | null)[];
  private shadows = false;
  private readonly sample: THREE.InstancedMesh;

  constructor(
    private readonly geometry: THREE.BufferGeometry,
    private readonly matrices: Float32Array,
    private readonly colors: Float32Array,
    private readonly levels: TreeLevels,
    private readonly material: THREE.Material,
    /** The model's place on the scale: 0 full, 1 middle, 2 light. */
    private readonly model: 0 | 1 | 2,
    private readonly name: string,
  ) {
    this.near = levels.squares.map(() => null);
    this.shade = levels.squares.map(() => null);
    // (never drawn: by it the tile's shaders are made before the first tree comes near, tile-manager.ts prepare)
    this.sample = new THREE.InstancedMesh(geometry, material, 0);
    this.sample.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
    this.sample.visible = false;
    this.root.add(this.sample);
  }

  get castShadow(): boolean {
    return this.shadows;
  }

  set castShadow(on: boolean) {
    this.shadows = on;
    if (!on) for (const s of this.shade) if (s) s.mesh.visible = false;
  }

  update(x: number, y: number, z: number, sight: TreeSight): void {
    const { squares } = this.levels;
    for (let k = 0; k < squares.length; k++) {
      const s = squares[k]!;
      const near = this.pick(k, this.near, s.drawn[this.model] > 0, false);
      if (near?.mesh.visible) near.update(x, y, z, s.version, sight);
      if (!this.shadows) continue;
      const shade = this.pick(k, this.shade, s.drawn[0] + s.drawn[1] > 0, true);
      if (shade?.mesh.visible) shade.update(x, y, z, s.version);
    }
  }

  /** A square's mesh for the picture or for the shadows, made when it is first needed. */
  private pick(k: number, list: (NearTrees | null)[], on: boolean, shade: boolean): NearTrees | null {
    const had = list[k]!;
    if (had) had.mesh.visible = on;
    if (had || !on) return had;
    const { from, to, ball } = this.levels.squares[k]!;
    const made = new NearTrees(
      this.geometry,
      this.matrices.subarray(from * 16, to * 16),
      this.colors.subarray(from * 3, to * 3),
      this.levels.level.subarray(from, to),
      to - from,
      this.material,
      ball,
      shade ? 0 : this.model,
      shade ? 2 : this.model + 1,
      shade ? `${this.name} shade` : this.name,
      shade,
    );
    this.root.add(made.mesh);
    made.mesh.updateWorldMatrix(true, false); // (a tile's group is frozen once it stands: tile-view.ts)
    return (list[k] = made);
  }

  /** The buffers of the squares; geometry and material belong to others. */
  dispose(): void {
    this.sample.dispose();
    for (const s of [...this.near, ...this.shade]) s?.mesh.dispose();
    this.root.clear();
  }
}
