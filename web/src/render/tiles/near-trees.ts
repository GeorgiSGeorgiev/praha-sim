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
/** … and with the camera's sight, for what it moves between the pick and the picture (m). */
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
  private saw = 0;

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
    /** Nearer trees than this are drawn by the finer models alone (m). */
    private readonly nearest = 0,
    /** Drawn in the shadow passes only: the picture has a mesh of its own, with the trees it shows. */
    private readonly shade = false,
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
    if (shade) {
      m.castShadow = true;
      m.onBeforeShadow = () => void (m.count = this.drawn);
      m.onAfterShadow = () => void (m.count = 0);
    }
    this.mesh = m;
  }

  /**
   * Pick the trees around the camera (tile coordinates). Cheap while the camera stays about. With `sight` only
   * those in the picture: a wood stands all round the camera, and the graphics chip pays for every corner of it.
   */
  update(x: number, y: number, z: number, sight?: TreeSight): void {
    if (!this.mesh.visible) return;
    const mx = x - this.atX;
    const my = y - this.atY;
    const mz = z - this.atZ;
    // (never true for the first NaN)
    const moved = !(mx * mx + my * my + mz * mz < (sight ? 0.01 : (STEP * this.edge) ** 2));
    if (!moved && (!sight || sight.version === this.saw)) return;
    this.saw = sight?.version ?? 0;
    this.atX = x;
    this.atY = y;
    this.atZ = z;
    const src = this.srcMatrices;
    const col = this.srcColors;
    const dst = this.matrices.array;
    const dcol = this.colors.array;
    // (those in the picture are picked anew with every step of the camera)
    const margin = sight ? SIGHT_MARGIN_M : MARGIN * this.edge;
    const reach = (this.edge + margin) ** 2;
    const inner = Math.max(0, this.nearest - margin) ** 2;
    const { order, far } = this;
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
    let n = 0;
    for (let k = 0; k < this.total; k++) {
      const i = order[k]!;
      const q = far[i]!;
      if (q > reach) break;
      if (q < inner) continue;
      if (sight) {
        const o = i * 16;
        const high = src[o + 5]!;
        // (a little more than the tree: it leans in the wind, and the camera may still move before the picture)
        const r = 0.8 * Math.max(Math.hypot(src[o]!, src[o + 2]!), high) + 1 + 0.03 * Math.sqrt(q);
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
  /** Those that cast a shadow, in the picture or not. */
  shade: NearTrees | null;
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
      this.squares.push({ from, to, ball: ballOf(matrices, from, to), near: null, shade: null });
    }
  }

  get castShadow(): boolean {
    return this.shadows;
  }

  set castShadow(on: boolean) {
    this.shadows = on;
    if (!on) for (const s of this.squares) if (s.shade) s.shade.mesh.visible = false;
  }

  update(x: number, y: number, z: number, sight?: TreeSight): void {
    if (!this.root.visible) return;
    for (const s of this.squares) {
      const c = s.ball.center;
      const d = Math.sqrt((c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2) - s.ball.radius;
      s.near = this.pick(s, s.near, d < this.edge, false);
      s.near?.update(x, y, z, sight);
      if (!this.shadows) continue;
      s.shade = this.pick(s, s.shade, d < this.shadowM, true);
      s.shade?.update(x, y, z);
    }
  }

  /** A square's mesh for the picture or for the shadows, made when it is first needed. */
  private pick(s: TreeSquare, had: NearTrees | null, on: boolean, shade: boolean): NearTrees | null {
    if (had) had.mesh.visible = on;
    if (had || !on) return had;
    const made = new NearTrees(
      this.geometry,
      this.matrices.subarray(s.from * 16, s.to * 16),
      this.colors.subarray(s.from * 3, s.to * 3),
      s.to - s.from,
      this.material,
      s.ball,
      shade ? Math.min(this.shadowM, this.edge) : this.edge,
      shade ? `${this.name} shade` : this.name,
      shade ? 0 : this.nearest,
      shade,
    );
    made.mesh.visible = true;
    this.root.add(made.mesh);
    made.mesh.updateWorldMatrix(true, false); // (a tile's group is frozen once it stands: tile-view.ts)
    return made;
  }

  /** The buffers of the squares; geometry and material belong to others. */
  dispose(): void {
    this.sample.dispose();
    for (const s of this.squares) {
      s.near?.mesh.dispose();
      s.shade?.mesh.dispose();
    }
    this.root.clear();
  }
}
