// The bridges that turn slowly over the round settling basins of a waterworks and push the sludge to the
// middle: one drawing per works, turned by the clock of the picture, so they stand still while it is paused.
import * as THREE from 'three';
import { Geom, type Rgb } from './geom';
import type { Landmark, WorksBasin } from './types';

/** One turn (s). Real bridges take most of an hour; at that pace nobody would see them move (an estimate). */
const TURN_S = 900;
const STEEL: Rgb = [0.36, 0.4, 0.42];
const DARK: Rgb = [0.12, 0.13, 0.14];

/** A bridge of length 1 basin radius `r`, from the middle to the wheel on the rim, along -z. */
export function bridge(r: number): Geom {
  const g = new Geom();
  g.mat = 8;
  const [w, y, h] = [0.75, 0.95, 1.15];
  const at = (u: number, v: number, k: number) => ({ x: u, y: k, z: -v });
  g.box({ x: 0, z: -r / 2 + 0.4, fx: 0, fz: 1, rx: 1, rz: 0 }, 2 * w, r - 0.4, y - 0.08, y, STEEL);
  for (const u of [-w, w]) {
    g.beam(at(u, -0.6, y + h), at(u, r, y + h), 0.09, STEEL);
    g.beam(at(u, -0.6, y - 0.12), at(u, r, y - 0.12), 0.22, STEEL);
    const n = Math.round(r / 1.6);
    for (let i = 0; i <= n; i++) {
      const v = (i / n) * r;
      g.beam(at(u, v, y), at(u, v, y + h), 0.07, STEEL);
      if (i < n) g.beam(at(u, v, y), at(u, ((i + 1) / n) * r, y + h), 0.05, STEEL);
    }
  }
  // the pivot, the drive with its wheel, the blade in the water
  g.lathe({ x: 0, z: 0, fx: 0, fz: 1, rx: 1, rz: 0 }, 10, 2.2, 2.2, [[1, 0.6], [1, 2.3], [0.5, 2.7]], DARK); // prettier-ignore
  g.box({ x: 0, z: -r + 0.3, fx: 0, fz: 1, rx: 1, rz: 0 }, 1.9, 0.7, 0.42, 1.3, DARK);
  g.beam(at(w, 2, 0.12), at(w, r - 2.2, 0.12), 0.12, DARK);
  return g;
}

export class Scrapers {
  readonly meshes: THREE.InstancedMesh[] = [];
  private readonly rows: WorksBasin[][] = [];
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(list: Landmark[], material: THREE.Material) {
    list.forEach((lm, i) => {
      const rows = lm.parts.flatMap((p) => p.works?.basins ?? []).filter((b) => b.bridge !== undefined);
      if (!rows.length) return;
      const g = bridge(rows[0]!.r);
      const mesh = new THREE.InstancedMesh(g.build(), material, rows.length);
      (mesh.geometry.getAttribute('aLandmark').array as Float32Array).fill(i);
      mesh.name = 'landmarks-scrapers';
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.meshes.push(mesh);
      this.rows.push(rows);
    });
    this.turn(0);
    for (const m of this.meshes) m.computeBoundingSphere();
  }

  /** Bridges at `t` seconds of the moving picture; those farther than `far` rest. */
  turn(t: number, eye?: THREE.Vector3, far = Infinity): void {
    this.meshes.forEach((mesh, k) => {
      const s = mesh.boundingSphere;
      if (eye && s) {
        mesh.visible = s.center.distanceTo(eye) - s.radius < far;
        if (!mesh.visible) return;
      }
      this.rows[k]!.forEach((b, i) => {
        const a = ((b.bridge ?? 0) * Math.PI) / 180 + (b.floor ? 0 : (t / TURN_S) * 2 * Math.PI);
        this.q.setFromAxisAngle(this.up, -a);
        this.s.setScalar(b.r / this.rows[k]![0]!.r);
        mesh.setMatrixAt(i, this.m.compose(this.p.set(b.at[0], b.y, b.at[1]), this.q, this.s));
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}
