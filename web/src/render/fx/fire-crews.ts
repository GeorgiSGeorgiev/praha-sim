// Firefighters at a fire (M6b Part 4b, user decision A: "jets plus firefighters"): at each working
// pumper one works the pump panel at its side, and two walk out towards the burning facade with a hose,
// brace on its nozzle and spray; one rides in the cage at the top of each raised ladder. The hose is a
// limp line lying in bends on the street, up to the nozzle in their hands (it was one straight bar and
// nobody moved, user 2026-12-22: "some line on the ground", "the people move unnatural, stiff"). Where
// they stand comes from the spray layer (`crew`) and the ladders; they dissolve in and out with the jet
// (the blend-detail rule). People drawn here are not simulated walkers. One draw for the people, one for
// the hoses.
import * as THREE from 'three';
import { KIND, kindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { personShape } from '../agents/person-shape';
import { bodyOf } from '../agents/wardrobe';
import type { LadderLayer } from './ladder-layer';
import { CREW_STRIDE, MAX_JETS, PANEL_M, type SprayLayer } from './spray-layer';

const PEOPLE = MAX_JETS * 3 + 8;
/** Pose ids of the person shader (agents/batch.ts): walking, braced on a nozzle, at work. */
export const WALK = 0;
export const BRACED = 4;
export const WORKING = 5;
/** The second one holds the hose this far behind the nozzle, this far to its left (m). */
const SECOND_BACK_M = 1.3;
const SECOND_SIDE_M = 0.45;
/** Rings along a hose, its corners round, and its thickness (m; drawn thicker than a 75 mm hose). */
const RINGS = 28;
const SIDES = 5;
const HOSE_R = 0.065;
/** The nozzle in the hands (m above the street, ahead of the one holding it). */
const NOZZLE_M = 1.05;
const AHEAD_M = 0.55;
/** Turnout gear: dark navy jacket and trousers (CZ fire service), light helmets, yellow bands. */
const GEAR = new Float32Array([0.13, 0.16, 0.24]);

export class FireCrews {
  private readonly people: ModelBatch;
  private readonly hoses: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly look = kindLook(KIND.ped);
  private readonly line = new Float64Array(3 * RINGS);

  constructor(
    scene: THREE.Scene,
    private readonly spray: SprayLayer,
    private readonly ladders: LadderLayer,
  ) {
    this.people = new ModelBatch(
      PEOPLE,
      'fx-firefighters',
      personShape(this.look.length, this.look.width, false, 'fire'),
      { poses: true },
    );
    scene.add(this.people.mesh);
    const g = new THREE.BufferGeometry();
    const verts = MAX_JETS * RINGS * SIDES;
    this.pos = new Float32Array(verts * 3);
    const nor = new Float32Array(verts * 3);
    const idx = new Uint16Array(MAX_JETS * (RINGS - 1) * SIDES * 6);
    let q = 0;
    for (let j = 0; j < MAX_JETS; j++)
      for (let r = 0; r < RINGS; r++)
        for (let s = 0; s < SIDES; s++) {
          const v = (j * RINGS + r) * SIDES + s;
          nor[v * 3 + 1] = 1; // lit as the street it lies on
          if (r === RINGS - 1) continue;
          const v1 = (j * RINGS + r) * SIDES + ((s + 1) % SIDES);
          idx.set([v, v1, v + SIDES, v1, v1 + SIDES, v + SIDES], q);
          q += 6;
        }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.hoses = new THREE.Mesh(
      g,
      new THREE.MeshLambertMaterial({ color: 0xb8a878, side: THREE.DoubleSide }),
    );
    this.hoses.name = 'fx-hoses';
    this.hoses.visible = false;
    this.hoses.frustumCulled = false;
    scene.add(this.hoses);
  }

  update(now: number): void {
    const c = this.spray.crew;
    this.people.uTime.value = (now / 1000) % 3600;
    this.people.n = 0;
    let nh = 0;
    for (let j = 0; j < this.spray.crewN; j++) {
      const o = j * CREW_STRIDE;
      const kind = c[o + 6]!;
      if (kind === KIND.ladder || kind === KIND.ladderUp) continue; // (in its cage, below)
      const ux = c[o]!;
      const uy = c[o + 1]!;
      const uz = c[o + 2]!;
      const f = c[o + 5]!;
      const h = c[o + 7]!;
      const hx = c[o + 8]!;
      const hz = c[o + 9]!;
      const walk = c[o + 10]! > 0;
      // the pump operator beside the engine, on the building's side, facing the panel
      const sx = -Math.sin(h);
      const sz = Math.cos(h);
      const out = !Number.isNaN(hx); // (no hose laid: only the operator)
      const side = sx * ((out ? hx : c[o + 3]!) - ux) + sz * ((out ? hz : c[o + 4]!) - uz) >= 0 ? 1 : -1;
      const px = ux + sx * side * PANEL_M;
      const pz = uz + sz * side * PANEL_M;
      const back = -(side * Math.PI) / 2;
      this.put(px + Math.cos(h) * 1.1, uy, pz + Math.sin(h) * 1.1, h + back, f, WORKING, 1.3, j * 2.1);
      if (!out) continue;
      // the hose crew: walking out, then facing where the water goes
      const face = walk ? Math.atan2(hz - pz, hx - px) : Math.atan2(c[o + 4]! - hz, c[o + 3]! - hx);
      const fx = Math.cos(face);
      const fz = Math.sin(face);
      const pose = walk ? WALK : BRACED;
      const rate = walk ? 6.5 : 1.7;
      this.put(hx, uy, hz, face, f, pose, rate, j * 1.3);
      const bx = hx - fx * SECOND_BACK_M + fz * SECOND_SIDE_M;
      const bz = hz - fz * SECOND_BACK_M - fx * SECOND_SIDE_M;
      this.put(bx, uy, bz, face, f, pose, rate * 0.93, j * 1.3 + 2);
      this.lay(nh++, px, pz, hx, hz, uy, fx, fz, Math.min(1, f * 1.5), j);
    }
    for (const L of this.ladders.ladders) {
      const g = L.cage;
      if (L.grow <= 0 || (g[0] === 0 && g[2] === 0) || this.people.n >= PEOPLE) continue;
      const back = 0.15;
      const x = g[0]! - Math.cos(g[3]!) * back;
      const z = g[2]! - Math.sin(g[3]!) * back;
      this.put(x, g[1]!, z, g[3]!, L.grow, BRACED, L.up ? 1.6 : 0.6, L.slot);
    }
    this.people.commit();
    this.hoses.visible = nh > 0;
    this.hoses.geometry.setDrawRange(0, nh * (RINGS - 1) * SIDES * 6);
    if (nh) this.hoses.geometry.getAttribute('position').needsUpdate = true;
  }

  /** Hose k from the pump panel to the nozzle: bends on the ground, then up into the hands. */
  private lay(
    k: number,
    x0: number,
    z0: number,
    hx: number,
    hz: number,
    y: number,
    fx: number,
    fz: number,
    grow: number,
    seed: number,
  ): void {
    // the last stretch lies behind the crew and rises to the nozzle
    const ex = hx - fx * 1.9;
    const ez = hz - fz * 1.9;
    const dx = ex - x0;
    const dz = ez - z0;
    const d = Math.hypot(dx, dz) || 1;
    const nx = -dz / d;
    const nz = dx / d;
    const amp = Math.min(0.22 * d + 0.35, 1.5);
    const P = this.line;
    const up = 6; // rings of the rise
    const flat = RINGS - up;
    for (let r = 0; r < RINGS; r++) {
      let x: number;
      let z: number;
      let h = HOSE_R;
      if (r < flat) {
        const t = r / (flat - 1);
        const env = Math.sin(Math.PI * t);
        const w =
          env * amp * (0.75 * Math.sin(t * 7.2 + seed * 1.9) + 0.35 * Math.sin(t * 13.1 + seed * 0.7 + 1));
        x = x0 + dx * t + nx * w;
        z = z0 + dz * t + nz * w;
        h += 0.9 * Math.max(0, 1 - t * 12); // out of the engine's coupling, down to the street
      } else {
        const t = (r - flat + 1) / up;
        x = ex + fx * (1.9 + AHEAD_M) * t;
        z = ez + fz * (1.9 + AHEAD_M) * t;
        h += (NOZZLE_M - HOSE_R) * t * t * (3 - 2 * t);
      }
      P[r * 3] = x;
      P[r * 3 + 1] = y + h;
      P[r * 3 + 2] = z;
    }
    const R = HOSE_R * grow;
    const pos = this.pos;
    for (let r = 0; r < RINGS; r++) {
      const a = Math.max(r - 1, 0) * 3;
      const b = Math.min(r + 1, RINGS - 1) * 3;
      const tx = P[b]! - P[a]!;
      const tz = P[b + 2]! - P[a + 2]!;
      const tl = Math.hypot(tx, tz) || 1;
      for (let s = 0; s < SIDES; s++) {
        const an = (s / SIDES) * Math.PI * 2;
        const across = Math.cos(an) * R;
        const v = ((k * RINGS + r) * SIDES + s) * 3;
        pos[v] = P[r * 3]! - (tz / tl) * across;
        pos[v + 1] = P[r * 3 + 1]! + Math.sin(an) * R;
        pos[v + 2] = P[r * 3 + 2]! + (tx / tl) * across;
      }
    }
  }

  private put(
    x: number,
    y: number,
    z: number,
    h: number,
    f: number,
    pose: number,
    rate: number,
    phase: number,
  ): void {
    this.people.push(this.look, x, y, z, h, GEAR, 0, 0, f, bodyOf(this.people.n + 3, false));
    const at = pose === WALK ? (phase + this.people.uTime.value * rate) % (2 * Math.PI) : phase;
    this.people.setPose(pose, at, rate, GEAR, 0);
  }

  dispose(): void {
    this.people.mesh.removeFromParent();
    this.people.dispose();
    this.hoses.removeFromParent();
    this.hoses.geometry.dispose();
    (this.hoses.material as THREE.Material).dispose();
  }
}
