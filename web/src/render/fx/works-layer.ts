// A burst water main and its repair as one sees it (user 2026-12-22): water welling up out of the street;
// red and white barriers across both ends of the closed stretch and round the pit; a digger digging down
// and heaping up the soil, workers at the pit, the pipe and its new piece; then a road crew with a roller
// laying asphalt; a dark patch stays behind for a while. All of it follows the event's phase and its share
// done (sim/events/water-main.ts, protocol WORKS); what comes and goes grows in or dissolves. Crews drawn
// here are not simulated people. Instanced: about ten draws while a site is shown, none otherwise.
import * as THREE from 'three';
import { KIND, kindLook } from '../../sim/kinds';
import { EVENT, WORKS, type SimEvent } from '../../sim/protocol';
import { ModelBatch } from '../agents/batch';
import { personShape } from '../agents/person-shape';
import { bodyOf } from '../agents/wardrobe';
import { ROAD_LIFT } from '../surface';
import type { TileManager } from '../tiles/tile-manager';
import { WORKING } from './fire-crews';
import { PIT_DEEP, PIT_L, PIT_W, pitMaterial } from './pit-material';
import * as shapes from './works-shapes';

const SITES = 6;
const BOARDS = 220;
const DROPS = 40;
const STAND = 1;
/** Things grow in or dissolve over about this long (s); the patch wears in over this long after (s). */
const EASE_S = 1.2;
const PATCH_S = 240;
/** A digging stroke (s): down, scoop, up, round to the heap, out, back. */
const STROKE_S = 11;
/** The digger stands this far behind the pit's middle, the heap this far across the street from it (m). */
const DIGGER_M = 4.7;
const HEAP_M = 3.1;
const HIVIS = new Float32Array([0.85, 0.27, 0.03, 0.72, 0.66, 0.06]);
const TROUSERS = new Float32Array([0.05, 0.07, 0.13, 0.12, 0.12, 0.13]);
/** The workers, by phase: metres along and across from the pit, the way they look (rad), pose. */
const CREW: Record<number, readonly (readonly [number, number, number, number])[]> = {
  [WORKS.drain]: [
    [3.6, 0.2, Math.PI, WORKING],
    [4.6, 1.0, -2.5, STAND],
  ],
  [WORKS.dig]: [
    [3.2, 0.3, Math.PI, WORKING],
    [1.2, 1.75, -Math.PI / 2, STAND],
  ],
  [WORKS.repair]: [
    [0.6, 1.4, -Math.PI / 2, WORKING],
    [-0.9, 1.45, -Math.PI / 2, WORKING],
    [2.9, 0, Math.PI, STAND],
  ],
  [WORKS.fill]: [
    [3.1, 0.4, Math.PI, WORKING],
    [1.0, 1.7, -Math.PI / 2, WORKING],
  ],
  [WORKS.asphalt]: [
    [3.9, 0.7, Math.PI, WORKING],
    [3.7, -0.9, Math.PI, WORKING],
    [-4.4, 1.4, 0, STAND],
  ],
};

interface Site {
  id: number;
  x: number;
  z: number;
  h: number;
  lat: number;
  right: number;
  left: number;
  back: number;
  on: number;
  phase: number;
  done: number;
  live: boolean;
  /** Eased shares, 0–1: water, barriers, pit fence, digger, roller, workers (and the phase they stand for). */
  water: number;
  ends: number;
  fence: number;
  digger: number;
  roller: number;
  crew: number;
  crewOf: number;
  depth: number;
  heap: number;
  tar: number;
  age: number;
}

export class WorksLayer {
  private readonly sites: Site[] = [];
  private readonly mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly boards: THREE.InstancedMesh;
  private readonly tracks: THREE.InstancedMesh;
  private readonly house: THREE.InstancedMesh;
  private readonly boom: THREE.InstancedMesh;
  private readonly stick: THREE.InstancedMesh;
  private readonly bucket: THREE.InstancedMesh;
  private readonly rollers: THREE.InstancedMesh;
  private readonly heaps: THREE.InstancedMesh;
  private readonly pits: THREE.InstancedMesh;
  private readonly pit: THREE.InstancedBufferAttribute;
  private readonly drops: THREE.InstancedMesh;
  private readonly people: ModelBatch;
  private readonly look = kindLook(KIND.ped);
  private rev = -1;
  private t = 0;
  private readonly m = new THREE.Matrix4();
  private readonly arm = new THREE.Matrix4();
  private readonly q = new THREE.Matrix4();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
  ) {
    this.boards = this.add('fx-works-boards', shapes.boardShape(), BOARDS);
    this.tracks = this.add('fx-works-tracks', shapes.tracksShape(), SITES);
    this.house = this.add('fx-works-house', shapes.houseShape(), SITES);
    this.boom = this.add('fx-works-boom', shapes.boomShape(), SITES);
    this.stick = this.add('fx-works-stick', shapes.stickShape(), SITES);
    this.bucket = this.add('fx-works-bucket', shapes.bucketShape(), SITES);
    this.rollers = this.add('fx-works-roller', shapes.rollerShape(), SITES);
    this.heaps = this.add('fx-works-heap', shapes.heapShape(), SITES);
    const g = new THREE.PlaneGeometry(2 * PIT_L + 0.6, 2 * PIT_W + 0.5);
    g.rotateX(-Math.PI / 2);
    this.pit = new THREE.InstancedBufferAttribute(new Float32Array(SITES * 4), 4);
    this.pit.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPit', this.pit);
    this.pits = this.add('fx-works-pits', g, SITES, pitMaterial());
    this.pits.receiveShadow = true;
    this.drops = this.add(
      'fx-works-water',
      new THREE.IcosahedronGeometry(0.16, 0),
      SITES * DROPS,
      new THREE.MeshLambertMaterial({ color: 0xb9cbd4, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    this.people = new ModelBatch(
      SITES * 3,
      'fx-works-crew',
      personShape(this.look.length, this.look.width, false, 'works'),
      { poses: true },
    );
    scene.add(this.people.mesh);
  }

  private add(name: string, g: THREE.BufferGeometry, n: number, mat?: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(g, mat ?? this.mat, n);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    this.meshes.push(mesh);
    this.scene.add(mesh);
    return mesh;
  }

  /** `dt`: seconds since the last frame, 0 while the game is paused. */
  update(dt: number, events: readonly SimEvent[], rev: number): void {
    if (rev !== this.rev) {
      this.rev = rev;
      this.read(events);
    }
    if (!this.sites.length) return;
    this.t = (this.t + dt) % 3600;
    this.people.uTime.value = this.t;
    this.people.n = 0;
    for (const mesh of this.meshes) mesh.count = 0;
    for (let k = this.sites.length - 1; k >= 0; k--) {
      const s = this.sites[k]!;
      this.ease(s, dt);
      if (!s.live && s.age > PATCH_S) {
        this.sites.splice(k, 1);
        continue;
      }
      this.draw(s, k);
    }
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.pits.count) this.pit.needsUpdate = true;
    this.people.commit();
  }

  private read(events: readonly SimEvent[]): void {
    for (const s of this.sites) s.live = false;
    for (const e of events) {
      if (e.kind !== EVENT.waterMain || e.items.length < 10) continue;
      const it = e.items;
      let s = this.sites.find((q) => q.id === e.id);
      if (!s) {
        if (this.sites.length >= SITES) continue;
        s = {
          id: e.id,
          x: e.x,
          z: e.z,
          h: it[4]!,
          lat: it[5]!,
          right: it[6]!,
          left: it[7]!,
          back: it[8]!,
          on: it[9]!,
          phase: 0,
          done: 0,
          live: true,
          water: 0,
          ends: 0,
          fence: 0,
          digger: 0,
          roller: 0,
          crew: 0,
          crewOf: 0,
          depth: 0,
          heap: 0,
          tar: 0,
          age: 0,
        };
        this.sites.push(s);
      }
      s.live = true;
      s.phase = it[2]!;
      s.done = it[3]!;
    }
  }

  /** Moves everything of site s towards what its phase asks for. */
  private ease(s: Site, dt: number): void {
    const d = dt / EASE_S;
    const go = (v: number, on: boolean): number => Math.min(Math.max(v + (on ? d : -d), 0), 1);
    const p = s.live ? s.phase : WORKS.clear + 1;
    const g = s.done;
    s.water = go(s.water, p === WORKS.burst);
    s.ends = go(s.ends, p <= WORKS.asphalt);
    s.fence = go(s.fence, p >= WORKS.dig && p <= WORKS.fill);
    s.digger = go(s.digger, p >= WORKS.dig && p <= WORKS.fill);
    s.roller = go(s.roller, p === WORKS.asphalt);
    // one lot of workers leaves before the next comes
    const same = s.crewOf === p;
    s.crew = go(s.crew, same && p in CREW);
    if (!same && s.crew === 0) s.crewOf = p;
    const deep =
      p < WORKS.dig ? 0 : p === WORKS.dig ? g : p === WORKS.repair ? 1 : p === WORKS.fill ? 1 - g : 0;
    // (a skip of the clock: dug or filled over a second, never at a stroke)
    s.depth += Math.min(Math.max(deep * PIT_DEEP - s.depth, -dt), dt);
    s.heap += Math.min(Math.max(deep - s.heap, -dt), dt);
    const tar = p < WORKS.asphalt ? 0 : p === WORKS.asphalt ? Math.min(1, g * 1.4) : 1;
    s.tar += Math.min(Math.max(tar - s.tar, -dt), dt);
    if (!s.live) s.age += dt;
  }

  private ground(x: number, z: number): number {
    const y = this.tiles.heightAt(x, z);
    return Number.isNaN(y) ? NaN : y + ROAD_LIFT;
  }

  private put(mesh: THREE.InstancedMesh, m: THREE.Matrix4): void {
    if (mesh.count < mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++, m);
  }

  /** A level frame at (along, across) of site s, turned by `turn`, scaled by (grow, high, grow). */
  private frame(s: Site, a: number, b: number, turn: number, grow: number, high = grow): boolean {
    const c = Math.cos(s.h);
    const n = Math.sin(s.h);
    const x = s.x + c * a - n * b;
    const z = s.z + n * a + c * b;
    const y = this.ground(x, z);
    if (Number.isNaN(y)) return false;
    this.m.makeRotationY(-(s.h + turn));
    this.m.scale(SCALE.set(grow, Math.max(high, 1e-3), grow)).setPosition(x, y, z);
    return true;
  }

  private draw(s: Site, seed: number): void {
    if (s.ends > 0) {
      // across the street at both ends of the closed stretch
      const w = s.left + s.right;
      const n = Math.max(1, Math.ceil(w / (shapes.BOARD_M + 0.25)));
      for (const end of [-s.back, s.on])
        for (let k = 0; k < n; k++)
          if (this.frame(s, end, -s.left + ((k + 0.5) * w) / n, 0, 1, s.ends)) this.put(this.boards, this.m);
    }
    if (s.fence > 0) {
      const fl = PIT_L + 0.7;
      const fw = PIT_W + 1.15;
      for (const x of [-1.9, 0, 1.9])
        if (this.frame(s, x, s.lat + fw, Math.PI / 2, 1, s.fence)) this.put(this.boards, this.m);
      if (this.frame(s, fl + 2.2, s.lat, 0, 1, s.fence)) this.put(this.boards, this.m);
    }
    this.drawPit(s);
    if (s.heap > 0.02 && this.frame(s, 0.4, s.lat - HEAP_M, 0, 0.5 + 0.9 * Math.sqrt(s.heap), 1.1 * s.heap))
      this.put(this.heaps, this.m);
    if (s.digger > 0) this.drawDigger(s);
    if (s.roller > 0) {
      const x = 2.6 * Math.sin(this.t * 0.42 + seed);
      if (this.frame(s, x - 0.6, s.lat, 0, s.roller)) this.put(this.rollers, this.m);
    }
    if (s.water > 0) this.well(s);
    if (s.crew > 0) this.drawCrew(s);
  }

  private drawPit(s: Site): void {
    if (s.depth <= 0 && s.tar <= 0 && s.phase < WORKS.fill) return;
    const c = Math.cos(s.h);
    const n = Math.sin(s.h);
    const x = s.x - n * s.lat;
    const z = s.z + c * s.lat;
    // on the street's slope
    const y0 = this.ground(x - c * PIT_L, z - n * PIT_L);
    const y1 = this.ground(x + c * PIT_L, z + n * PIT_L);
    if (Number.isNaN(y0) || Number.isNaN(y1)) return;
    AX.set(c * 2 * PIT_L, y1 - y0, n * 2 * PIT_L).normalize();
    AZ.set(-n, 0, c);
    AY.crossVectors(AZ, AX);
    this.m.makeBasis(AX, AY, AZ).setPosition(x, (y0 + y1) / 2 + 0.03, z);
    const o = this.pits.count * 4;
    const a = this.pit.array as Float32Array;
    a[o] = s.depth;
    a[o + 1] = s.phase > WORKS.repair ? 1 : s.phase === WORKS.repair ? smooth(0.45, 0.6, s.done) : 0;
    a[o + 2] = s.tar;
    a[o + 3] = s.live ? 1 : 1 - smooth(0.5, 1, s.age / PATCH_S);
    this.put(this.pits, this.m);
  }

  /** The digger behind the pit: digging, or taking the heap back in; at rest while the pipe is mended. */
  private drawDigger(s: Site): void {
    if (!this.frame(s, -DIGGER_M, s.lat, 0, s.digger)) return;
    this.put(this.tracks, this.m);
    const works = s.phase === WORKS.dig || s.phase === WORKS.fill;
    // the stroke: 0 at the pit, 1 over the heap; filling, it scoops at the heap and tips into the pit
    const u = works ? (this.t / STROKE_S) % 1 : 0.4;
    const over = smooth(0.38, 0.55, u) - smooth(0.78, 0.97, u);
    const down = 1 - smooth(0.0, 0.14, u) * (1 - smooth(0.2, 0.36, u));
    const tip = smooth(0.58, 0.68, u) - smooth(0.8, 0.95, u);
    const fill = s.phase === WORKS.fill;
    const low = fill ? 1 - 0.75 * tip : down;
    const turn = -(fill ? 1 - over : over) * 0.62;
    this.arm.copy(this.m).multiply(this.q.makeRotationY(-turn));
    this.put(this.house, this.arm);
    // boom, stick, bucket: each from the end of the one before
    const boom = 0.12 + 0.6 * low;
    const stick = -1.35 - 0.25 * (1 - low) + 0.35 * low;
    const curl = -0.9 + 1.1 * smooth(0.1, 0.3, u) - 1.5 * tip;
    this.arm.multiply(this.q.makeTranslation(0.75, 1.0, 0.25)).multiply(this.q.makeRotationZ(boom));
    this.put(this.boom, this.arm);
    this.arm
      .multiply(this.q.makeTranslation(shapes.BOOM_M, 0, 0))
      .multiply(this.q.makeRotationZ(stick - boom));
    this.put(this.stick, this.arm);
    this.arm
      .multiply(this.q.makeTranslation(shapes.STICK_M, 0, 0))
      .multiply(this.q.makeRotationZ(curl - stick - 1.2));
    this.put(this.bucket, this.arm);
  }

  /** Water welling up at the burst: drops thrown up and falling back round it. */
  private well(s: Site): void {
    const y = this.ground(s.x, s.z);
    if (Number.isNaN(y)) return;
    for (let i = 0; i < DROPS; i++) {
      const r1 = fract(Math.sin(i * 12.99) * 43758.5);
      const r2 = fract(Math.sin(i * 78.23) * 12543.7);
      const u = fract(this.t * (0.8 + 0.3 * r1) + r2);
      const a = i * 2.4;
      const d = (0.25 + 1.3 * r1) * u;
      const g = s.water * (0.6 + 0.9 * r2) * (1 - 0.5 * u);
      this.m
        .makeScale(g, g, g)
        .setPosition(
          s.x + Math.cos(a) * d,
          y + (0.7 + 1.3 * r2) * 4 * u * (1 - u) * s.water,
          s.z + Math.sin(a) * d,
        );
      this.put(this.drops, this.m);
    }
  }

  private drawCrew(s: Site): void {
    const second = s.crewOf === WORKS.asphalt ? 1 : 0;
    const c = Math.cos(s.h);
    const n = Math.sin(s.h);
    let k = 0;
    for (const [a, b, turn, pose] of CREW[s.crewOf] ?? []) {
      const x = s.x + c * a - n * (s.lat + b);
      const z = s.z + n * a + c * (s.lat + b);
      const y = this.ground(x, z);
      if (Number.isNaN(y)) continue;
      this.people.push(
        this.look,
        x,
        y,
        z,
        s.h + turn,
        HIVIS,
        second,
        0,
        s.crew,
        bodyOf(k + Math.round(s.x), false),
      );
      this.people.setPose(pose, k++ * 2.3, pose === WORKING ? 2.6 : 1, TROUSERS, second);
    }
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.mat.dispose();
    (this.pits.material as THREE.Material).dispose();
    (this.drops.material as THREE.Material).dispose();
    this.people.mesh.removeFromParent();
    this.people.dispose();
  }
}

const SCALE = new THREE.Vector3();
const AX = new THREE.Vector3();
const AY = new THREE.Vector3();
const AZ = new THREE.Vector3();

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

function fract(v: number): number {
  return v - Math.floor(v);
}
