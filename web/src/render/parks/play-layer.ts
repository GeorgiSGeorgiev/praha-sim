// The people at leisure on the lawns of the parks (core/park-play.ts says who, where and when), near the camera.
import * as THREE from 'three';
import { DOGS, GROUNDS, outNow, PEOPLE, PLAY, ROOM_M, roam, settle, type Group, type Mover, type PlayGround, type Sky } from '../../core/park-play'; // prettier-ignore
import { KIND, kindLook, type KindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { dogShape, SITS_LOW } from '../agents/companions';
import { PeopleBatch } from '../agents/people-batch';
import { palette } from '../agents/ped-look';
import { POSE_DOG, POSE_RUN } from '../agents/person-pose';
import { bodyOf } from '../agents/wardrobe';
import { JACKETS, LEGS, SHIRTS } from '../fx/crowd-props';

const SEEN_M = 260;
const MOST = 160;
const EASE_S = 2.5;
/** Phase of a run per metre (person-pose.ts: a foot is on the ground for 0.36 of a step of twice RUN_M). */
const RUN_PHASE = 2.69;
const STAND = 1;
const SIT = 2;
const CHEER = 7;
const RETRY_S = 1.5;
const DOG: KindLook = { length: 1, width: 0.3, height: 0.66, lift: 0, color: 0, sprite: 0 };
const COATS = palette([0x5b4128, 0x2a2320, 0xb08d5c, 0xe6dccb, 0x7a5a3a, 0x3a3a3e, 0xc7a372, 0x8a5a36]);

interface Place {
  g: PlayGround;
  groups: (Group & { up: number })[] | null;
}

/** What the layer asks of the ground: grass without trees or water, its height. */
export interface PlayTiles {
  open(x: number, z: number, play: number): boolean;
  heightAt(x: number, z: number): number;
  ready(x: number, z: number): boolean;
}

export class ParkPlay {
  private readonly places: Place[] = GROUNDS.map((g) => ({ g, groups: null }));
  private readonly people: PeopleBatch;
  private readonly dogs: ModelBatch;
  private readonly balls: THREE.InstancedMesh;
  private readonly discs: THREE.InstancedMesh;
  private readonly mats: THREE.InstancedMesh;
  private readonly boards: THREE.InstancedMesh;
  private readonly adult = kindLook(KIND.ped);
  private readonly child: KindLook;
  private readonly m = new THREE.Matrix4();
  private readonly o: Mover = { x: 0, z: 0, h: 0, v: 0 };
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere();
  private t = 0;
  private retry = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: PlayTiles,
  ) {
    const a = this.adult;
    this.child = { ...a, length: a.length * 0.8, width: a.width * 0.8, height: a.height * 0.72 };
    this.people = new PeopleBatch(MOST, 'park-people', a);
    this.dogs = new ModelBatch(48, 'park-dogs', dogShape(), { poses: true });
    const thing = (g: THREE.BufferGeometry, n: number, name: string, colour: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: colour }), n);
      mesh.name = name;
      mesh.count = 0;
      mesh.frustumCulled = false;
      return mesh;
    };
    this.balls = thing(new THREE.IcosahedronGeometry(0.11, 1), 16, 'park-balls', 0xf0f0ec);
    this.discs = thing(new THREE.CylinderGeometry(0.13, 0.14, 0.025, 10), 24, 'park-discs', 0xe8482c);
    this.mats = thing(new THREE.BoxGeometry(1.75, 0.012, 0.6), 64, 'park-mats', 0x4f7f8f);
    this.boards = thing(new THREE.BoxGeometry(0.8, 0.09, 0.2), 16, 'park-boards', 0x3a3330);
    scene.add(...this.people.meshes, this.dogs.mesh, this.balls, this.discs, this.mats, this.boards);
  }

  update(pace: number, dt: number, sky: Sky, camera: THREE.Camera): void {
    this.t = (this.t + Math.min(pace, 1)) % 7200;
    this.retry -= dt;
    const look = this.retry <= 0;
    if (look) this.retry = RETRY_S;
    const e = camera.matrixWorld.elements;
    const [ex, ey, ez] = [e[12]!, e[13]!, e[14]!];
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    this.people.clear();
    this.people.eye.set(ex, ey, ez);
    this.people.uTime.value = this.dogs.uTime.value = this.t;
    this.dogs.n = this.balls.count = this.discs.count = this.mats.count = this.boards.count = 0;
    for (const p of this.places) {
      if (Math.hypot(p.g.x - ex, p.g.z - ez) > p.g.r + SEEN_M) continue;
      if (!p.groups) {
        if (!look || !this.tiles.ready(p.g.x, p.g.z)) continue;
        p.groups = settle(p.g, (x, z, play) => this.tiles.open(x, z, play)).map((q) => ({ ...q, up: 0 }));
      }
      for (const q of p.groups) {
        const to = q.seed < outNow(sky, q.play) ? 1 : 0;
        q.up += Math.sign(to - q.up) * Math.min(Math.abs(to - q.up), dt / EASE_S);
        const y = this.tiles.heightAt(q.x, q.z);
        const d = Math.hypot(q.x - ex, y - ey, q.z - ez);
        const f = q.up * Math.min(1, Math.max(0, (SEEN_M - d) / 50));
        if (!(f > 0)) continue;
        this.ball.center.set(q.x, y + 1, q.z);
        this.ball.radius = ROOM_M[q.play]! * 1.5 + 4;
        if (this.frustum.intersectsSphere(this.ball)) this.draw(q, f);
      }
    }
    this.people.commit();
    this.dogs.commit();
    for (const mesh of [this.balls, this.discs, this.mats, this.boards]) {
      mesh.visible = mesh.count > 0;
      if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private person(
    q: Group,
    k: number,
    x: number,
    z: number,
    h: number,
    pose: number,
    rate: number,
    style: number,
    f: number,
    child = false,
    up = 0,
  ): void {
    if (this.people.n >= MOST) return;
    const id = Math.floor(q.seed * 9973) * 16 + k;
    const y = this.tiles.heightAt(x, z) + up;
    const top = pose === POSE_RUN || q.play === PLAY.yoga ? SHIRTS : JACKETS;
    this.people.push(child ? this.child : this.adult, x, y, z, h, top, id % (top.length / 3), 0, f, bodyOf(id, false)); // prettier-ignore
    this.people.setPose(pose, id * 1.7, rate, LEGS, (id * 7) % (LEGS.length / 3), style);
  }

  private put(mesh: THREE.InstancedMesh, x: number, y: number, z: number, h: number, f: number): void {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    const [c, s] = [Math.cos(h) * f, Math.sin(h) * f];
    this.m.set(c, 0, -s, x, 0, f, 0, y, s, 0, c, z, 0, 0, 0, 1);
    mesh.setMatrixAt(mesh.count++, this.m);
  }

  private run(q: Group, k: number, r: number, v: number, f: number, child: boolean): void {
    const o = this.o;
    roam(this.t, k, q.seed, r, v, o);
    // (from a stand to a run by how fast they are)
    const still = Math.min(1, Math.max(0, 1 - (o.v - 0.5) / 1.6));
    this.person(q, k, q.x + o.x, q.z + o.z, o.h, POSE_RUN, RUN_PHASE * v, still, f, child);
  }

  private draw(q: Group, f: number): void {
    const r = ROOM_M[q.play];
    const n = PEOPLE[q.play];
    const t = this.t;
    if (q.play === PLAY.ball || q.play === PLAY.tag) {
      const ball = q.play === PLAY.ball;
      for (let k = 0; k < n; k++) this.run(q, k, r * 0.9, ball ? 2.3 : 2.6, f, !ball);
      if (ball) this.kick(q, n, r * 0.9, 2.3, f);
    } else if (q.play === PLAY.skate) this.skate(q, n, r * 0.9, f);
    else if (q.play === PLAY.disc) {
      const h = q.seed * 6.283;
      const [dx, dz] = [Math.cos(h) * r * 0.8, Math.sin(h) * r * 0.8];
      const u = (t * 0.32 + q.seed * 9) % 2;
      const back = u > 1;
      const s = Math.min(1, (u % 1) * 1.7); // it flies, then it is held
      this.person(q, 0, q.x - dx, q.z - dz, h, !back && s < 0.15 ? CHEER : STAND, 1, 0, f);
      this.person(q, 1, q.x + dx, q.z + dz, h + Math.PI, back && s < 0.15 ? CHEER : STAND, 1, 0, f);
      const w = (back ? 1 - s : s) * 2 - 1;
      const side = Math.sin(s * Math.PI) * 1.4;
      const [x, z] = [q.x + dx * w * 0.95 - Math.sin(h) * side, q.z + dz * w * 0.95 + Math.cos(h) * side];
      this.put(this.discs, x, this.tiles.heightAt(x, z) + 1.25 + 0.9 * Math.sin(s * Math.PI), z, 0, f);
    } else if (q.play === PLAY.yoga) {
      const h = q.seed * 6.283;
      const [c, s] = [Math.cos(h), Math.sin(h)];
      // sitting, then standing with the arms up, all together
      const up = ((t + q.seed * 200) % 90) / 90;
      for (let k = 0; k < n; k++) {
        const a = k === 0 ? -4.2 : ((k - 1) % 2) * 2.4 - 0.6;
        const b = k === 0 ? 0 : (Math.floor((k - 1) / 2) - 1) * 2.1;
        const [x, z] = [q.x + c * a - s * b, q.z + s * a + c * b];
        const face = k === 0 ? h : h + Math.PI;
        this.put(this.mats, x, this.tiles.heightAt(x, z) + 0.02, z, h, f);
        const pose =
          up < 0.55 ? SIT : up < 0.6 ? SIT - (up - 0.55) * 20 : up < 0.95 ? STAND : STAND + (up - 0.95) * 20;
        this.person(q, k, x, z, face, pose, 0.3, pose > 1.02 ? SITS_LOW : 0, f);
      }
    } else {
      for (let k = 0; k < n; k++) {
        const a = k * 1.26 + q.seed * 6;
        this.person(q, k, q.x + 1.7 * Math.cos(a), q.z + 1.7 * Math.sin(a), a + Math.PI, STAND, 1, 0, f);
      }
      const o = this.o;
      for (let k = 0; k < DOGS && this.dogs.n < this.dogs.capacity; k++) {
        roam(t, k, q.seed, r * 0.85, 3.4, o);
        const [x, z] = [q.x + o.x, q.z + o.z];
        const coat = (k * 3 + Math.floor(q.seed * 8)) % (COATS.length / 3);
        this.dogs.push(DOG, x, this.tiles.heightAt(x, z), z, o.h, COATS, coat, 0, f);
        this.dogs.setPose(POSE_DOG, k * 2.1, 14, COATS, coat, Math.min(1, o.v / 2));
      }
    }
  }

  /** Sideways on their boards, a small jump now and then; two of them look on. */
  private skate(q: Group, n: number, r: number, f: number): void {
    const o = this.o;
    for (let k = 0; k < n; k++) {
      if (k >= n - 2) {
        const a = q.seed * 6 + k * 0.12;
        const [x, z] = [q.x + r * 1.1 * Math.cos(a), q.z + r * 1.1 * Math.sin(a)];
        this.person(q, k, x, z, a + Math.PI, STAND, 1, 0, f);
        continue;
      }
      roam(this.t, k, q.seed, r, 3, o);
      const [x, z] = [q.x + o.x, q.z + o.z];
      const u = ((this.t * 0.21 + k * 0.37) % 1) * 9;
      const up = u < 1 ? 1.4 * u * (1 - u) : 0;
      this.put(this.boards, x, this.tiles.heightAt(x, z) + 0.06 + up, z, o.h, f);
      this.person(q, k, x, z, o.h + Math.PI / 2, STAND, 1, 0, f, false, 0.1 + up);
    }
  }

  /** The ball goes from foot to foot. */
  private kick(q: Group, n: number, r: number, v: number, f: number): void {
    const beat = 1.7;
    const i = Math.floor(this.t / beat);
    const u = this.t / beat - i;
    const who = (j: number): number => (j * 5 + Math.floor(j / 3)) % n;
    const o = this.o;
    const at = (j: number, when: number): [number, number] => {
      roam(when, who(j), q.seed, r, v, o);
      return [q.x + o.x + 0.35 * Math.cos(o.h), q.z + o.z + 0.35 * Math.sin(o.h)];
    };
    const [ax, az] = at(i, i * beat);
    const [bx, bz] = at(i + 1, (i + 1) * beat);
    const [x, z] = [ax + (bx - ax) * u, az + (bz - az) * u];
    const high = i % 3 === 0 ? 5 * u * (1 - u) : 0.25 * Math.abs(Math.sin(u * 9)) * (1 - u);
    this.put(this.balls, x, this.tiles.heightAt(x, z) + 0.12 + high, z, 0, f);
  }

  stats(): { people: number; dogs: number } {
    return { people: this.people.n, dogs: this.dogs.n };
  }

  dispose(): void {
    this.people.dispose();
    this.dogs.dispose();
    for (const mesh of [this.balls, this.discs, this.mats, this.boards]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.scene.remove(mesh);
    }
  }
}
