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
    let n = 0;
    for (let i = 0; i < this.total; i++) {
      const o = i * 16;
      const dx = src[o + 12]! - x;
      const dy = src[o + 13]! - y;
      const dz = src[o + 14]! - z;
      if (dx * dx + dy * dy + dz * dz > reach) continue;
      const d = n * 16;
      for (let k = 0; k < 16; k++) dst[d + k] = src[o + k]!;
      for (let k = 0; k < 3; k++) dcol[n * 3 + k] = col[i * 3 + k]!;
      n++;
    }
    this.mesh.count = n;
    if (!n) return;
    this.matrices.clearUpdateRanges();
    this.matrices.addUpdateRange(0, n * 16);
    this.matrices.needsUpdate = true;
    this.colors.clearUpdateRanges();
    this.colors.addUpdateRange(0, n * 3);
    this.colors.needsUpdate = true;
  }
}
