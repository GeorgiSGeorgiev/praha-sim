// The raised ladder of each ladder truck at work (user 2026-12-22: "the ladder doesn't even reach the
// building"): it used to be a part of the truck's model, always leaning forward along the truck at 60
// degrees. Now it is three telescopic sections on the turntable, turned to the burning building: raised,
// swung round and run out until its top stands just off the facade at the roof's edge, and back the same
// way when the call is over. A cage hangs level at its top with a firefighter at the nozzle (user
// 2026-12-22: "there is no one there on the ladder to spray the roof"; drawn by fire-crews.ts). How far it is up comes from the simulation (agents/ladder.ts); the water of
// the ladder's nozzle starts at `tip` (spray-layer.ts). Two draws.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KIND } from '../../sim/kinds';
import { EVENT, FIRE_ITEM, JET_ROW, type SimEvent } from '../../sim/protocol';
import type { SimClient } from '../agents/sim-client';
import type { TileManager } from '../tiles/tile-manager';
import { ROAD_LIFT } from '../surface';
import { roofAt } from './fire-spots';

const MAX = 8;
const SECTIONS = 3;
/** A section's length, and the longest reach of the three run out (m; an AZ 30 class ladder). */
const SECTION_M = 8.6;
const REACH_M = 25;
/** The ladder's foot on the turntable: behind the truck's middle, above the ground (m). */
const FOOT_BACK_M = 2.85;
const FOOT_UP_M = 3.05;
const PITCH_MAX = (78 * Math.PI) / 180;
/** Its top stands this far out from the facade (m), this far above the roof's edge as drawn. */
const OFF_FACADE_M = 2.5;
const OVER_ROOF_M = 2.2;
/** The edge is looked for this far behind the facade (m). */
const EDGE_IN_M = [0.8, 2] as const;
/** It moves to the level the simulation says at most this fast (1/s), and grows in over this long (s). */
const RATE = 0.6;
/** The cage: half its length and width, and its floor below the ladder's top (m). */
const CAGE_L = 0.6;
const CAGE_W = 0.75;
const CAGE_DOWN_M = 0.35;
const GROW_S = 0.6;

export interface Ladder {
  slot: number;
  id: number;
  /** Aim: the facade point nearest the truck, the roof height above the truck's ground; NaN: not known yet. */
  x: number;
  z: number;
  top: number;
  /** The building (id), and whether `top` is its drawn roof's edge (else the height in the data). */
  bid: number;
  drawn: boolean;
  level: number;
  grow: number;
  /** The nozzle at the front of its cage (m), and whether it is fully out. */
  tip: Float64Array;
  /** The cage's floor: x, y, z, and the way it looks. */
  cage: Float64Array;
  up: boolean;
}

export class LadderLayer {
  readonly ladders: Ladder[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly cages: THREE.InstancedMesh;
  private rev = -1;
  private readonly m = new THREE.Matrix4();
  private readonly ux = new THREE.Vector3();
  private readonly uy = new THREE.Vector3();
  private readonly uz = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly sim: SimClient,
    /** How far agent `id`'s ladder is up (0–1). */
    private readonly levelOf: (id: number) => number,
  ) {
    this.mesh = new THREE.InstancedMesh(
      sectionShape(),
      new THREE.MeshLambertMaterial({ color: 0xd9d9d4 }),
      MAX * SECTIONS,
    );
    this.mesh.name = 'fx-ladders';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.cages = new THREE.InstancedMesh(cageShape(), this.mesh.material as THREE.Material, MAX);
    this.cages.name = 'fx-ladder-cages';
    this.cages.count = 0;
    this.cages.visible = false;
    this.cages.frustumCulled = false;
    scene.add(this.cages);
  }

  update(dt: number, events: readonly SimEvent[], rev: number): void {
    const S = this.sim;
    const list = this.ladders;
    for (let k = list.length - 1; k >= 0; k--) {
      const a = list[k]!;
      if (a.slot >= S.n || S.id[a.slot] !== a.id || S.kind[a.slot] !== KIND.ladderUp) list.splice(k, 1);
    }
    if (rev !== this.rev) {
      this.rev = rev;
      this.apply(events);
    }
    let n = 0;
    let c = 0;
    for (const a of list) {
      const want = this.levelOf(a.id);
      a.level += Math.min(Math.max(want - a.level, -RATE * dt), RATE * dt);
      a.grow = Math.min(1, a.grow + dt / GROW_S);
      const n1 = this.write(a, n);
      if (n1 === n) continue;
      n = n1;
      const g = a.cage;
      this.ux.set(Math.cos(g[3]!) * a.grow, 0, Math.sin(g[3]!) * a.grow);
      this.uz.set(-Math.sin(g[3]!) * a.grow, 0, Math.cos(g[3]!) * a.grow);
      this.m.makeBasis(this.ux, this.uy.set(0, a.grow, 0), this.uz).setPosition(g[0]!, g[1]!, g[2]!);
      this.cages.setMatrixAt(c++, this.m);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
    this.cages.count = c;
    this.cages.visible = c > 0;
    if (c) this.cages.instanceMatrix.needsUpdate = true;
  }

  /** The ladder at agent slot `slot`, if one is raised there. */
  of(slot: number): Ladder | null {
    for (const a of this.ladders) if (a.slot === slot) return a;
    return null;
  }

  private apply(events: readonly SimEvent[]): void {
    const S = this.sim;
    for (const e of events) {
      if (e.kind !== EVENT.fire || !e.jets?.length) continue;
      for (let q = 0; q + JET_ROW <= e.jets.length; q += JET_ROW) {
        if (e.jets[q + 1] !== KIND.ladder) continue;
        const slot = e.jets[q]!;
        const o = e.jets[q + 2]! * FIRE_ITEM;
        if (slot >= S.n || S.kind[slot] !== KIND.ladderUp || o + FIRE_ITEM > e.items.length) continue;
        let a = this.of(slot);
        if (!a) {
          if (this.ladders.length >= MAX) continue;
          a = {
            slot,
            id: S.id[slot]!,
            x: NaN,
            z: NaN,
            top: 0,
            bid: -1,
            drawn: false,
            level: 0,
            grow: 0,
            tip: new Float64Array(3),
            cage: new Float64Array(4),
            up: false,
          };
          this.ladders.push(a);
        }
        // (the middle of the stretch of facade it reaches past the other buildings: sim/events/fire-aim.ts)
        const ax = (e.jets[q + 4]! + e.jets[q + 6]!) / 2;
        const az = (e.jets[q + 5]! + e.jets[q + 7]!) / 2;
        const bid = e.items[o]!;
        if (ax === a.x && az === a.z && bid === a.bid) continue;
        a.x = ax;
        a.z = az;
        a.bid = bid;
        a.drawn = false;
        a.top = (e.items[o + 3]! || 12) + OVER_ROOF_M;
      }
    }
  }

  private write(a: Ladder, n: number): number {
    const p = this.sim.pos;
    const o = a.slot * 4;
    const h = p[o + 3]!;
    const x = p[o]! - Math.cos(h) * FOOT_BACK_M;
    const z = p[o + 2]! - Math.sin(h) * FOOT_BACK_M;
    const ground = p[o + 1]! || this.tiles.heightAt(p[o]!, p[o + 2]!) + ROAD_LIFT;
    if (Number.isNaN(ground)) return n;
    const y = ground + FOOT_UP_M;
    const dx = a.x - x;
    const dz = a.z - z;
    const d = Math.hypot(dx, dz) || 1;
    // the height in the data is the ridge's: the top hung in the air above the eaves (user 2026-12-22:
    // "water still doesn't connect ... the guy on the ladder")
    if (!a.drawn) {
      a.drawn = true;
      for (const m of EDGE_IN_M) {
        const edge = roofAt(this.tiles, a.bid, a.x + (dx / d) * m, a.z + (dz / d) * m, ground + a.top + 40);
        if (Number.isNaN(edge)) continue;
        a.top = edge - ground + OVER_ROOF_M;
        break;
      }
    }
    // to a point just off the facade at the roof's edge, as far as it reaches
    const out = Math.max(d - OFF_FACADE_M, 1);
    const rise = a.top - FOOT_UP_M;
    const pitch1 = Math.min(Math.atan2(rise, out), PITCH_MAX);
    const len1 = Math.min(Math.max(Math.hypot(out, rise), SECTION_M), REACH_M);
    // up first, then round, then out (and back the other way)
    const v = a.level;
    const pitch = pitch1 * smooth(0, 0.45, v);
    let turn = Math.atan2(dz, dx) - h;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const yaw = h + turn * smooth(0.25, 0.7, v);
    const len = SECTION_M + (len1 - SECTION_M) * smooth(0.65, 1, v);
    const c = Math.cos(pitch);
    this.ux.set(Math.cos(yaw) * c, Math.sin(pitch), Math.sin(yaw) * c);
    this.uz.set(-Math.sin(yaw), 0, Math.cos(yaw));
    this.uy.crossVectors(this.uz, this.ux);
    for (let k = 0; k < SECTIONS; k++) {
      const s = ((len - SECTION_M) * k) / (SECTIONS - 1);
      // each section inside the one before
      const w = (1 - 0.16 * k) * a.grow;
      this.m.makeBasis(this.ux, this.uy, this.uz);
      this.m.scale(SCALE.set(1, w, w));
      this.m.setPosition(
        x + this.ux.x * s + this.uy.x * 0.1 * k,
        y + this.ux.y * s + this.uy.y * 0.1 * k,
        z + this.ux.z * s + this.uy.z * 0.1 * k,
      );
      this.mesh.setMatrixAt(n++, this.m);
    }
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    a.cage[0] = x + this.ux.x * len + cy * CAGE_L;
    a.cage[1] = y + this.ux.y * len - CAGE_DOWN_M;
    a.cage[2] = z + this.ux.z * len + sy * CAGE_L;
    a.cage[3] = yaw;
    a.tip[0] = a.cage[0]! + cy * (CAGE_L + 0.25);
    a.tip[1] = a.cage[1]! + 1.2;
    a.tip[2] = a.cage[2]! + sy * (CAGE_L + 0.25);
    a.up = v > 0.97;
    return n;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.cages.removeFromParent();
    this.cages.geometry.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

const SCALE = new THREE.Vector3();

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/** The cage at the ladder's top, looking along +x: a floor, posts, two rails and the nozzle at its front. */
function cageShape(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (x: number, y: number, z: number, lx: number, ly: number, lz: number): void => {
    const g = new THREE.BoxGeometry(lx, ly, lz);
    g.translate(x, y, z);
    parts.push(g);
  };
  box(0, -0.03, 0, 2 * CAGE_L, 0.06, 2 * CAGE_W);
  for (const y of [0.55, 1.05]) {
    for (const s of [-1, 1]) {
      box(s * CAGE_L, y, 0, 0.05, 0.05, 2 * CAGE_W);
      box(0, y, s * CAGE_W, 2 * CAGE_L, 0.05, 0.05);
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * CAGE_L, 0.52, sz * CAGE_W, 0.05, 1.05, 0.05);
  box(CAGE_L + 0.05, 1.15, 0, 0.5, 0.12, 0.12);
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** One section along +x: two rails with a handrail each, and the rungs between them. */
function sectionShape(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    parts.push(g);
  };
  for (const s of [-1, 1]) {
    box(0, SECTION_M, 0, 0.1, s * 0.45 - 0.05, s * 0.45 + 0.05);
    box(0.2, SECTION_M - 0.2, 0.36, 0.42, s * 0.45 - 0.03, s * 0.45 + 0.03);
  }
  for (let x = 0.3; x < SECTION_M; x += 0.6) box(x - 0.03, x + 0.03, 0.02, 0.08, -0.42, 0.42);
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}
