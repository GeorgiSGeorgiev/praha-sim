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
  ) {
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
    let n = 0;
    for (let pass = 0; pass < 2; pass++) {
      const from = pass ? cast : -1;
      const to = pass ? reach : cast;
      for (let i = 0; i < this.total; i++) {
        const o = i * 16;
        const dx = src[o + 12]! - x;
        const dy = src[o + 13]! - y;
        const dz = src[o + 14]! - z;
        const q = dx * dx + dy * dy + dz * dz;
        if (!(q > from && q <= to)) continue;
        const d = n * 16;
        for (let k = 0; k < 16; k++) dst[d + k] = src[o + k]!;
        for (let k = 0; k < 3; k++) dcol[n * 3 + k] = col[i * 3 + k]!;
        n++;
      }
      if (!pass) this.casting = n;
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

const SQUARE_M = 250;

/** The trees of a tile put in order by square, in place. Returns where each square's trees begin, and the end. */
export function bySquare(matrices: Float32Array, colors: Float32Array, count: number): number[] {
  const at = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const q =
      Math.floor(matrices[i * 16 + 12]! / SQUARE_M) + 64 * Math.floor(matrices[i * 16 + 14]! / SQUARE_M);
    const list = at.get(q);
    if (list) list.push(i);
    else at.set(q, [i]);
  }
  const m = matrices.slice(0, count * 16);
  const c = colors.slice(0, count * 3);
  const starts: number[] = [];
  let n = 0;
  for (const list of at.values()) {
    starts.push(n);
    for (const i of list) {
      matrices.set(m.subarray(i * 16, i * 16 + 16), n * 16);
      colors.set(c.subarray(i * 3, i * 3 + 3), n * 3);
      n++;
    }
  }
  starts.push(n);
  return starts;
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
  ) {
    this.root.visible = false;
    const box = new THREE.Box3();
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let k = 0; k + 1 < starts.length; k++) {
      const [from, to] = [starts[k]!, starts[k + 1]!];
      box.makeEmpty();
      for (let i = from; i < to; i++) {
        const o = i * 16;
        const wide = 0.75 * Math.max(Math.hypot(matrices[o]!, matrices[o + 2]!), matrices[o + 5]!);
        const y = matrices[o + 13]!;
        a.set(matrices[o + 12]! - wide, y - 1, matrices[o + 14]! - wide);
        b.set(matrices[o + 12]! + wide, y + 1.25 * matrices[o + 5]!, matrices[o + 14]! + wide);
        box.expandByPoint(a).expandByPoint(b);
      }
      this.squares.push({ from, to, ball: box.getBoundingSphere(new THREE.Sphere()), near: null });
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
    for (const s of this.squares) s.near?.mesh.dispose();
    this.root.clear();
  }
}
