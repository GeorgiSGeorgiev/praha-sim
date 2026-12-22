// The instanced pieces of the crowds at a race or a rally (crowd-layer.ts): people in one batch per crowd,
// and what they hold, fences, flags, signs, each one draw. Small helpers to put one of them somewhere.
import * as THREE from 'three';
import { KIND, kindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { personShape } from '../agents/person-shape';
import * as shapes from './crowd-shapes';

export const POSE = { walk: 0, stand: 1, photo: 3, run: 6, cheer: 7, hold: 8 } as const;

const srgb = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
/** Running shirts, everyday jackets, trousers (and bare legs), plain flags. */
export const SHIRTS = new Float32Array(
  [
    0xe5352b, 0x1f78c8, 0xf2c21c, 0x2fa55a, 0xee6fa5, 0xf07c1e, 0xf2f2ee, 0x22c1c3, 0x7b3fa0, 0x202226,
  ].flatMap(srgb),
);
export const JACKETS = new Float32Array(
  [
    0x34465e, 0x7a2f2b, 0x4c5a3c, 0x8a7a5c, 0x23262b, 0xa9512f, 0x5d6f86, 0xb9b2a2, 0x2f5d5a, 0x6b4a6e,
  ].flatMap(srgb),
);
export const LEGS = new Float32Array(
  [0x1c1d22, 0x23314d, 0xc9977c, 0x3a3c42, 0xc9977c, 0x4a3b2c, 0x1b2a55, 0x5b5f66].flatMap(srgb),
);
const FLAGS = [0x000000, 0x000000, 0x2f6fb2, 0x2fa55a, 0xf2c21c, 0xf2f2ee].map((h) => new THREE.Color(h));

/** Where a raised right hand is (m): over the ground, to the right. */
const HAND_Y = 2.02;
const HAND_R = 0.14;
const PEOPLE = 700;
const FENCES = 640;

export class CrowdProps {
  readonly runners: ModelBatch;
  readonly people: ModelBatch;
  readonly time = { value: 0 };
  readonly fences: THREE.InstancedMesh;
  readonly signs: THREE.InstancedMesh;
  readonly flags: THREE.InstancedMesh;
  readonly horns: THREE.InstancedMesh;
  private readonly cell: THREE.InstancedBufferAttribute;
  private readonly atlas = shapes.signAtlas();
  readonly signMat = shapes.signMaterial(this.atlas);
  readonly mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly look = kindLook(KIND.ped);
  private readonly m = new THREE.Matrix4();
  private readonly meshes: THREE.InstancedMesh[];

  constructor(private readonly scene: THREE.Scene) {
    const person = (name: string, n: number): ModelBatch => {
      const b = new ModelBatch(n, name, personShape(this.look.length, this.look.width), { poses: true });
      scene.add(b.mesh);
      return b;
    };
    this.runners = person('fx-crowd-runners', PEOPLE);
    this.people = person('fx-crowd-people', PEOPLE);
    const sign = shapes.signShape();
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(120), 1);
    this.cell.setUsage(THREE.DynamicDrawUsage);
    sign.setAttribute('aCell', this.cell);
    this.fences = this.add('fx-crowd-fences', shapes.fenceShape(), this.mat, FENCES);
    this.signs = this.add('fx-crowd-signs', sign, this.signMat, 120);
    this.flags = this.add('fx-crowd-flags', shapes.flagShape(), shapes.flagMaterial(this.time), 120);
    this.flags.setColorAt(0, FLAGS[0]!);
    this.horns = this.add('fx-crowd-horns', shapes.megaphoneShape(), this.mat, 40);
    this.meshes = [this.fences, this.signs, this.flags, this.horns];
  }

  private add(name: string, g: THREE.BufferGeometry, mat: THREE.Material, n: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(g, mat, n);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  /** Starts laying out the standing crowd and everything held or put up again. */
  clear(): void {
    this.people.n = 0;
    for (const mesh of this.meshes) mesh.count = 0;
  }

  commit(): void {
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
    }
    this.cell.needsUpdate = true;
    if (this.flags.count && this.flags.instanceColor) this.flags.instanceColor.needsUpdate = true;
    this.people.commit();
  }

  /** A person of `batch` at (x, y, z) looking along h, in pose `pose`, `hi` of them dissolved in. */
  person(
    batch: ModelBatch,
    x: number,
    y: number,
    z: number,
    h: number,
    pose: number,
    rate: number,
    seed: number,
    hi: number,
  ): void {
    if (batch.n >= PEOPLE || hi <= 0) return;
    const colors = batch === this.runners ? SHIRTS : JACKETS;
    batch.push(this.look, x, y, z, h, colors, seed % (colors.length / 3), 0, hi);
    batch.setPose(pose, seed * 1.7, rate, LEGS, (seed * 7) % (LEGS.length / 3));
  }

  private put(mesh: THREE.InstancedMesh, x: number, y: number, z: number, h: number, high: number): number {
    if (mesh.count >= mesh.instanceMatrix.count || high <= 0.02) return -1;
    this.m.makeRotationY(-h);
    this.m.scale(SCALE.set(1, high, 1)).setPosition(x, y, z);
    mesh.setMatrixAt(mesh.count, this.m);
    return mesh.count++;
  }

  /** A fence along direction h; it grows up out of the street as it is put there. */
  fence(x: number, y: number, z: number, h: number, high: number): void {
    this.put(this.fences, x, y, z, h, high);
  }

  /** What the person at (x, y, z) looking along h holds up in the right hand. */
  sign(x: number, y: number, z: number, h: number, cell: number, high: number): void {
    const k = this.held(this.signs, x, y, z, h, high);
    if (k >= 0) this.cell.setX(k, cell);
  }

  flag(x: number, y: number, z: number, h: number, seed: number, high: number): void {
    const k = this.held(this.flags, x, y, z, h, high);
    if (k >= 0) this.flags.setColorAt(k, FLAGS[seed % FLAGS.length]!);
  }

  private held(mesh: THREE.InstancedMesh, x: number, y: number, z: number, h: number, high: number): number {
    return this.put(
      mesh,
      x - Math.sin(h) * HAND_R,
      y + HAND_Y * Math.min(1, high * 2),
      z + Math.cos(h) * HAND_R,
      h,
      high,
    );
  }

  horn(x: number, y: number, z: number, h: number, high: number): void {
    this.put(this.horns, x + Math.cos(h) * 0.2, y + 1.56, z + Math.sin(h) * 0.2, h, high);
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.atlas.dispose();
    for (const b of [this.runners, this.people]) {
      b.mesh.removeFromParent();
      b.dispose();
    }
  }
}

const SCALE = new THREE.Vector3();
