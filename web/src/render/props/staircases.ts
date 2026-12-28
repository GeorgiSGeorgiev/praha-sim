// Draws the staircases (user 2026-12-28: "real steps"): every block near the camera in one instanced mesh, dissolving
// over the last part of its distance. What stays from afar is the body under the steps, which the tiles carry as a
// deck (pipeline pack/staircase_load.py `bodies`), so a stair never pops.
import * as THREE from 'three';
import { Staircases, type StairsFile } from '../../core/staircases';
import { furnitureDepth, furnitureMaterial, setEye } from './furniture';
import { BLOCK, blocks } from './stair-shapes';

const SEEN_M = 240;
const CELL = 60;
const MOVED_M = 12;

const key = (i: number, j: number): number => (i + 4096) * 8192 + j + 4096;

export class StairLayer {
  readonly group = new THREE.Group();
  readonly stairs: Staircases;
  private readonly mesh: THREE.InstancedMesh;
  private readonly cells = new Map<number, Float32Array>();
  private readonly at = new THREE.Vector3(1e9, 0, 0);

  constructor(f: StairsFile) {
    this.stairs = new Staircases(f);
    const lists = new Map<number, number[]>();
    for (const q of this.stairs.all) {
      const b = blocks(q);
      for (let o = 0; o < b.length; o += BLOCK) {
        const k = key(Math.floor(b[o + 9]! / CELL), Math.floor(b[o + 11]! / CELL));
        let c = lists.get(k);
        if (!c) lists.set(k, (c = []));
        for (let i = 0; i < BLOCK; i++) c.push(b[o + i]!);
      }
    }
    for (const [k, c] of lists) this.cells.set(k, Float32Array.from(c));
    // (as many as can be near at once)
    const n = Math.ceil((SEEN_M + MOVED_M) / CELL);
    let most = 1;
    for (const k of this.cells.keys()) {
      let sum = 0;
      for (let i = -n; i <= n; i++)
        for (let j = -n; j <= n; j++) sum += (this.cells.get(k + i * 8192 + j)?.length ?? 0) / BLOCK;
      most = Math.max(most, sum);
    }
    this.mesh = new THREE.InstancedMesh(box(), furnitureMaterial(SEEN_M), most);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
    this.mesh.customDepthMaterial = furnitureDepth(SEEN_M);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'staircases';
    this.group.add(this.mesh);
  }

  /** How many blocks are drawn (tests, tools). */
  get drawn(): number {
    return this.mesh.count;
  }

  update(eye: THREE.Vector3): void {
    setEye(eye);
    if (eye.distanceToSquared(this.at) < MOVED_M * MOVED_M) return;
    this.at.copy(eye);
    const R = SEEN_M + MOVED_M;
    const M = this.mesh.instanceMatrix.array as Float32Array;
    const C = this.mesh.instanceColor!.array as Float32Array;
    let n = 0;
    for (let i = Math.floor((eye.x - R) / CELL); i <= Math.floor((eye.x + R) / CELL); i++)
      for (let j = Math.floor((eye.z - R) / CELL); j <= Math.floor((eye.z + R) / CELL); j++) {
        const c = this.cells.get(key(i, j));
        if (!c) continue;
        for (let o = 0; o < c.length; o += BLOCK) {
          const [dx, dy, dz] = [c[o + 9]! - eye.x, c[o + 10]! - eye.y, c[o + 11]! - eye.z];
          if (dx * dx + dy * dy + dz * dz > R * R || n >= this.mesh.instanceMatrix.count) continue;
          const m = n * 16;
          for (let a = 0; a < 4; a++) {
            M[m + a * 4] = c[o + a * 3]!;
            M[m + a * 4 + 1] = c[o + a * 3 + 1]!;
            M[m + a * 4 + 2] = c[o + a * 3 + 2]!;
            M[m + a * 4 + 3] = a === 3 ? 1 : 0;
          }
          C[n * 3] = c[o + 12]!;
          C[n * 3 + 1] = c[o + 13]!;
          C[n * 3 + 2] = c[o + 14]!;
          n++;
        }
      }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    for (const [a, k] of [
      [this.mesh.instanceMatrix, 16],
      [this.mesh.instanceColor!, 3],
    ] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * k);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.customDepthMaterial?.dispose();
    this.mesh.dispose();
  }
}

/** A unit box, a little darker down its sides. */
function box(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const N = g.getAttribute('normal');
  const c = new Float32Array(N.count * 3);
  for (let i = 0; i < N.count; i++) c.fill(N.getY(i) > 0.5 ? 0.94 : 0.84, i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.deleteAttribute('uv');
  return g;
}
