// The people in the gardens near the camera (residents-plan.ts says who): drawn with the bodies of the street.
import * as THREE from 'three';
import type { Sky } from '../../core/park-play';
import { KIND, kindLook, type KindLook } from '../../sim/kinds';
import { HOLDS_PRAM, SITS_LOW } from '../agents/companions';
import { PeopleBatch } from '../agents/people-batch';
import { STRIDE } from '../agents/person-pose';
import { bodyOf } from '../agents/wardrobe';
import { JACKETS, LEGS, SHIRTS } from '../fx/crowd-props';
import { hash } from '../fx/crowd-util';
import { child, LAWN, LIVELY, mow, out } from './residents-plan';
import { THING } from './thing-kinds';

const SEEN_M = 240;
const MOST = 90;
const MOWERS = 8;
const EASE_S = 2;
/** Seconds between two looks round at who is near and who is out. */
const LOOK_S = 1;
const [STAND, SIT, CROUCH] = [1, 2, 16];
const lively = new Set(LIVELY);

interface Spot {
  kind: number;
  x: number;
  z: number;
  turn: number;
  own: number;
  seed: number;
  y: number;
  up: number;
  want: boolean;
  /** The last look that found it near. */
  seen: number;
}

export class Residents {
  private readonly people: PeopleBatch;
  private readonly mowers: THREE.InstancedMesh;
  private readonly spots = new Map<string, Spot>();
  /** The same, the nearest first: if there are too many, those far off are left out. */
  private order: Spot[] = [];
  private readonly adult = kindLook(KIND.ped);
  private readonly small: KindLook;
  private readonly way = { x: 0, z: 0, h: 0, v: 0 };
  private readonly m = new THREE.Matrix4();
  private t = 0;
  private wait = 0;
  private look = 0;

  constructor(
    scene: THREE.Object3D,
    private readonly heightAt: (x: number, z: number) => number,
  ) {
    const a = this.adult;
    this.small = { ...a, length: a.length * 0.76, width: a.width * 0.78, height: a.height * 0.68 };
    this.people = new PeopleBatch(MOST, 'garden-people', a);
    this.mowers = new THREE.InstancedMesh(
      mower(),
      new THREE.MeshLambertMaterial({ vertexColors: true }),
      MOWERS,
    );
    this.mowers.name = 'garden-mowers';
    this.mowers.count = 0;
    this.mowers.frustumCulled = false;
    scene.add(...this.people.meshes, this.mowers);
  }

  get count(): number {
    return this.people.n;
  }

  /** `near`: the lists of things (layer.ts Patch.things) of the patches near the camera; `quarter`: of an hour. */
  update(
    pace: number,
    dt: number,
    sky: Sky,
    quarter: number,
    eye: THREE.Vector3,
    near: () => Iterable<readonly number[][]>,
  ): void {
    this.t = (this.t + Math.min(pace, 1)) % 7200;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = LOOK_S;
      this.lookRound(sky, quarter, eye, near());
    }
    this.people.clear();
    this.people.eye.copy(eye);
    this.people.uTime.value = this.t;
    this.mowers.count = 0;
    for (const s of this.order) {
      const to = s.want ? 1 : 0;
      s.up += Math.sign(to - s.up) * Math.min(Math.abs(to - s.up), dt / EASE_S);
      const f =
        s.up * Math.min(1, Math.max(0, (SEEN_M - Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z)) / 50));
      if (f > 0) this.draw(s, f);
    }
    this.people.commit();
    this.mowers.visible = this.mowers.count > 0;
    if (this.mowers.count) this.mowers.instanceMatrix.needsUpdate = true;
  }

  private lookRound(
    sky: Sky,
    quarter: number,
    eye: THREE.Vector3,
    near: Iterable<readonly number[][]>,
  ): void {
    this.look++;
    for (const list of near)
      for (const [kind, x, z, turn, own] of list as [number, number, number, number, number][]) {
        if (!lively.has(kind) || Math.hypot(x - eye.x, z - eye.z) > SEEN_M) continue;
        const key = `${kind}:${x}:${z}`;
        let s = this.spots.get(key);
        if (!s) {
          const seed = hash(Math.round(x * 100), Math.round(z * 100));
          if (!out(kind, seed, sky, quarter)) continue;
          s = { kind, x, z, turn: (turn * Math.PI) / 180, own, seed, y: 0, up: 0, want: true, seen: 0 };
          this.spots.set(key, s);
        }
        s.seen = this.look;
        s.y = this.heightAt(x, z);
        s.want = out(kind, s.seed, sky, quarter);
      }
    for (const [key, s] of this.spots)
      if (Number.isNaN(s.y) || s.seen !== this.look || (!s.want && s.up <= 0)) this.spots.delete(key);
    const far = (s: Spot): number => Math.hypot(s.x - eye.x, s.z - eye.z);
    this.order = [...this.spots.values()].sort((a, b) => far(a) - far(b));
  }

  /** Somebody at `lx` ahead and `lz` across of a thing, looking `lh` round from its front. */
  private person(
    s: Spot,
    k: number,
    lx: number,
    lz: number,
    lh: number,
    pose: number,
    f: number,
    style = 0,
    rate = 1,
    up = 0,
  ): void {
    if (this.people.n >= MOST) return;
    const [c, q] = [Math.cos(s.turn), Math.sin(s.turn)];
    const [x, z] = [s.x + lx * c - lz * q, s.z + lx * q + lz * c];
    const y = this.heightAt(x, z);
    if (Number.isNaN(y)) return;
    const id = Math.floor(s.seed * 99991) * 4 + k;
    const top = id % 3 ? SHIRTS : JACKETS;
    this.people.push(child(s.kind) ? this.small : this.adult, x, y + up, z, s.turn + lh, top, id % (top.length / 3), 0, f, bodyOf(id, false)); // prettier-ignore
    this.people.setPose(pose, id * 1.7, rate, LEGS, (id * 7) % (LEGS.length / 3), style);
  }

  private draw(s: Spot, f: number): void {
    const { kind, seed } = s;
    if (kind === THING.table) {
      this.person(s, 0, -0.72, 0.32, 0, SIT, f);
      if (seed > 0.3) this.person(s, 1, 0.72, -0.3, Math.PI, SIT, f);
      if (seed > 0.7) this.person(s, 2, 0.72, 0.32, Math.PI, SIT, f);
    } else if (kind === THING.bench) {
      this.person(s, 0, 0.02, -0.35, 0, SIT, f);
      if (seed > 0.55) this.person(s, 1, 0.02, 0.35, 0, SIT, f);
    } else if (kind === THING.flowers) this.person(s, 0, 0.95, 0.3, Math.PI, CROUCH, f);
    else if (kind === THING.compost) this.person(s, 0, 1.05, 0, Math.PI, STAND, f);
    else if (kind === THING.grill) {
      this.person(s, 0, 0.75, 0, Math.PI, STAND, f);
      if (seed > 0.4) this.person(s, 1, 1.3, 1.1, Math.PI * 1.25, STAND, f);
    } else if (kind === THING.line) this.person(s, 0, 0.4, 0.2, Math.PI, 7, f, 0, 0.25);
    else if (kind === THING.swing) this.person(s, 0, 0, -0.15, 0, SIT, f, 0, 1, 0.1);
    else if (kind === THING.trampoline) {
      const u = (this.t * 1.1 + seed * 9) % 1;
      this.person(
        s,
        0,
        0.2,
        0.1,
        seed * 6,
        u > 0.2 && u < 0.8 ? 7 : STAND,
        f,
        0,
        0,
        0.72 + 3.2 * u * (1 - u) * 0.8,
      );
    } else if (kind === THING.sandpit) {
      this.person(s, 0, 0.3, 0.2, Math.PI, SIT, f, SITS_LOW, 1, 0.1);
      if (seed > 0.4) this.person(s, 1, -0.35, -0.3, 0.4, SIT, f, SITS_LOW, 1, 0.1);
    } else if (kind === LAWN) {
      const w = this.way;
      mow(this.t + seed * 900, Math.floor(s.own / 100) / 10, w);
      this.person(s, 0, w.x, w.z, w.h, 0, f, HOLDS_PRAM, STRIDE * w.v);
      if (this.mowers.count >= MOWERS) return;
      const [lx, lz] = [w.x + 0.95 * Math.cos(w.h), w.z + 0.95 * Math.sin(w.h)];
      const [c, q] = [Math.cos(s.turn), Math.sin(s.turn)];
      const [x, z] = [s.x + lx * c - lz * q, s.z + lx * q + lz * c];
      const y = this.heightAt(x, z);
      if (Number.isNaN(y)) return;
      const [hc, hs] = [Math.cos(s.turn + w.h) * f, Math.sin(s.turn + w.h) * f];
      this.m.set(hc, 0, -hs, x, 0, f, 0, y, hs, 0, hc, z, 0, 0, 0, 1);
      this.mowers.setMatrixAt(this.mowers.count++, this.m);
    }
  }

  dispose(): void {
    this.people.dispose();
    this.mowers.removeFromParent();
    this.mowers.geometry.dispose();
    (this.mowers.material as THREE.Material).dispose();
  }
}

/** A lawn mower, ahead along +x: deck, motor, four wheels, the bag behind and the bar one holds. */
function mower(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: readonly number[],
    lean = 0,
  ): void => {
    const g = new THREE.BoxGeometry(w, h, d).rotateZ(lean).translate(x, y, z).toNonIndexed();
    pos.push(...g.getAttribute('position').array);
    nor.push(...g.getAttribute('normal').array);
    for (let i = 0; i < 36; i++) col.push(c[0]!, c[1]!, c[2]!);
  };
  const [red, dark, grey] = [[0.5, 0.05, 0.03], [0.04, 0.04, 0.045], [0.3, 0.31, 0.32]]; // prettier-ignore
  box(0, 0.2, 0, 0.6, 0.14, 0.46, red);
  box(0.03, 0.34, 0, 0.26, 0.16, 0.26, dark);
  for (const x of [-0.24, 0.24]) for (const z of [-0.26, 0.26]) box(x, 0.1, z, 0.19, 0.19, 0.05, dark);
  box(-0.42, 0.33, 0, 0.36, 0.3, 0.38, dark);
  for (const z of [-0.2, 0.2]) box(-0.52, 0.6, z, 0.85, 0.025, 0.025, grey, -0.85);
  box(-0.8, 0.92, 0, 0.03, 0.03, 0.44, dark);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
