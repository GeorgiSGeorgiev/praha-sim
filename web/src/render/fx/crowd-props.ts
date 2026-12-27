// The instanced pieces of the crowds at a race or a rally (crowd-layer.ts): people in one batch per crowd,
// and what they hold, fences, flags, signs, each one draw. Small helpers to put one of them somewhere.
import * as THREE from 'three';
import { KIND, kindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { personShape } from '../agents/person-shape';
import { bodyOf, personOf } from '../agents/wardrobe';
import * as shapes from './crowd-shapes';
import { barShape, boardMaterial, boardShape, railShape } from './race-shapes';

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
const HAND_Y = 1.93;
const HAND_R = 0.18;
const PEOPLE = 1500;
const RUNNERS = 900;
/** Fences: rails as far as one sees them, bars and feet near the camera, boards by the start and finish. */
const FENCES = 3600;
const BARS = 1100;
const BOARDS = 200;
const HELD = 160;
const BOARD_COLORS = [0x1d5fae, 0xf2f2ee, 0xf2c21c, 0x2fa55a].map((h) => new THREE.Color(h));

export class CrowdProps {
  readonly runners: ModelBatch;
  readonly people: ModelBatch;
  readonly time = { value: 0 };
  readonly rails: THREE.InstancedMesh;
  readonly bars: THREE.InstancedMesh;
  readonly boards: THREE.InstancedMesh;
  readonly signs: THREE.InstancedMesh;
  readonly flags: THREE.InstancedMesh;
  readonly horns: THREE.InstancedMesh;
  private readonly cell: THREE.InstancedBufferAttribute;
  private readonly atlas = shapes.signAtlas();
  readonly signMat = shapes.signMaterial(this.atlas);
  readonly mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly look = kindLook(KIND.ped);
  private readonly m = new THREE.Matrix4();
  /** What stands, and what people hold: laid out apart. */
  private readonly stands: THREE.InstancedMesh[];
  private readonly inHand: THREE.InstancedMesh[];

  constructor(readonly scene: THREE.Scene) {
    const person = (name: string, n: number): ModelBatch => {
      const b = new ModelBatch(n, name, personShape(this.look.length, this.look.width), { poses: true });
      scene.add(b.mesh);
      return b;
    };
    this.runners = person('fx-crowd-runners', RUNNERS);
    this.people = person('fx-crowd-people', PEOPLE);
    const sign = shapes.signShape();
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(HELD), 1);
    this.cell.setUsage(THREE.DynamicDrawUsage);
    sign.setAttribute('aCell', this.cell);
    this.rails = this.add('fx-crowd-fences', railShape(), this.mat, FENCES);
    this.bars = this.add('fx-crowd-bars', barShape(), this.mat, BARS);
    this.boards = this.add('fx-crowd-boards', boardShape(), boardMaterial(), BOARDS);
    this.boards.setColorAt(0, BOARD_COLORS[0]!);
    this.signs = this.add('fx-crowd-signs', sign, this.signMat, HELD);
    this.flags = this.add('fx-crowd-flags', shapes.flagShape(), shapes.flagMaterial(this.time), HELD);
    this.flags.setColorAt(0, FLAGS[0]!);
    this.horns = this.add('fx-crowd-horns', shapes.megaphoneShape(), this.mat, 40);
    this.stands = [this.rails, this.bars, this.boards];
    this.inHand = [this.signs, this.flags, this.horns];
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

  /** Starts laying out the standing crowd and what it holds again. */
  clearPeople(): void {
    this.people.n = 0;
    for (const mesh of this.inHand) mesh.count = 0;
  }

  /** Starts laying out the fences again. */
  clearFences(): void {
    for (const mesh of this.stands) mesh.count = 0;
  }

  private send(meshes: readonly THREE.InstancedMesh[]): void {
    for (const mesh of meshes) {
      mesh.visible = mesh.count > 0;
      if (!mesh.count) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  commitFences(): void {
    this.send(this.stands);
    if (this.boards.count && this.boards.instanceColor) this.boards.instanceColor.needsUpdate = true;
  }

  commitPeople(): void {
    this.send(this.inHand);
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
    colors = batch === this.runners ? SHIRTS : JACKETS,
  ): void {
    if (batch.n >= (batch === this.runners ? RUNNERS : PEOPLE) || hi <= 0) return;
    const mask = batch === this.runners ? bodyOf(seed, false) : personOf(seed);
    batch.push(this.look, x, y, z, h, colors, seed % (colors.length / 3), 0, hi, mask);
    // (a walk goes by where in a step they are, person-pose.ts)
    const at = pose === POSE.walk ? (seed * 1.7 + batch.uTime.value * rate) % (2 * Math.PI) : seed * 1.7;
    batch.setPose(pose, at, rate, LEGS, (seed * 7) % (LEGS.length / 3));
  }

  private put(
    mesh: THREE.InstancedMesh,
    x: number,
    y: number,
    z: number,
    h: number,
    high: number,
    slope = 0,
  ): number {
    if (mesh.count >= mesh.instanceMatrix.count || high <= 0.02) return -1;
    this.m.makeRotationY(-h);
    this.m.scale(SCALE.set(1, high, 1)).setPosition(x, y, z);
    // (along a slope its feet go with the ground, its bars stay upright)
    this.m.elements[1] = slope;
    mesh.setMatrixAt(mesh.count, this.m);
    return mesh.count++;
  }

  /**
   * A fence along direction h; it grows up out of the street as it is put there. `near` (0–1): how much of
   * its bars and feet is drawn (they are finer than a pixel from afar).
   */
  fence(x: number, y: number, z: number, h: number, high: number, near = 1, slope = 0): void {
    this.put(this.rails, x, y, z, h, high, slope);
    this.put(this.bars, x, y, z, h, high * near, slope);
  }

  /** A board fence in plain colour `seed`. */
  board(x: number, y: number, z: number, h: number, high: number, seed: number): void {
    const k = this.put(this.boards, x, y, z, h, high);
    if (k >= 0) this.boards.setColorAt(k, BOARD_COLORS[seed % BOARD_COLORS.length]!);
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
    for (const mesh of [...this.stands, ...this.inHand]) {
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
