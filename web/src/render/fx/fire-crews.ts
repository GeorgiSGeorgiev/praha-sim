// Firefighters at a fire (M6b Part 4b, user decision A: "jets plus firefighters"): at each working
// pumper a pump operator stands at its side, and a hose crew of two stands out towards the burning
// facade on a hose run from the engine; at the ladder truck one stands at its turntable. They come from
// the spray layer's jets (spray-layer.ts `crew`) and dissolve in and out with the jet's strength (the
// blend-detail rule). People drawn here are not simulated walkers: they stand at work. One draw for the
// people, one for the hoses.
import * as THREE from 'three';
import { KIND, kindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { personShape } from '../agents/person-shape';
import { CREW_STRIDE, MAX_JETS, type SprayLayer } from './spray-layer';

const PER_JET = 3;
/** Pose id "stand" (peds/archetypes.ts POSE). */
const STAND = 1;
/** The hose crew stands this share of the way to the facade, at least this far from it (m). */
const HOSE_SHARE = 0.6;
const HOSE_CLEAR_M = 4;
const HOSE_W = 0.09;
/** Turnout gear: dark navy jacket and trousers (CZ fire service); helmets are not modelled. */
const GEAR = new Float32Array([0.13, 0.16, 0.24]);

export class FireCrews {
  private readonly people: ModelBatch;
  private readonly hoses: THREE.InstancedMesh;
  private readonly look = kindLook(KIND.ped);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly spray: SprayLayer,
  ) {
    this.people = new ModelBatch(
      MAX_JETS * PER_JET,
      'fx-firefighters',
      personShape(this.look.length, this.look.width),
      {
        poses: true,
      },
    );
    scene.add(this.people.mesh);
    const hg = new THREE.BoxGeometry(1, 1, 1);
    hg.translate(0.5, 0.5, 0);
    this.hoses = new THREE.InstancedMesh(hg, new THREE.MeshLambertMaterial({ color: 0xcfc8b4 }), MAX_JETS);
    this.hoses.name = 'fx-hoses';
    this.hoses.count = 0;
    this.hoses.visible = false;
    this.hoses.frustumCulled = false;
    scene.add(this.hoses);
  }

  update(): void {
    const c = this.spray.crew;
    this.people.n = 0;
    let nh = 0;
    for (let j = 0; j < this.spray.crewN; j++) {
      const o = j * CREW_STRIDE;
      const ux = c[o]!;
      const uy = c[o + 1]!;
      const uz = c[o + 2]!;
      const ax = c[o + 3]!;
      const az = c[o + 4]!;
      const f = c[o + 5]!;
      const kind = c[o + 6]!;
      const h = c[o + 7]!;
      const dx = ax - ux;
      const dz = az - uz;
      const d = Math.hypot(dx, dz) || 1;
      const face = Math.atan2(dz, dx);
      // beside the engine, on the building's side, facing the pump panel
      const sx = -Math.sin(h);
      const sz = Math.cos(h);
      const side = sx * dx + sz * dz >= 0 ? 1.7 : -1.7;
      this.stand(ux + sx * side, uy, uz + sz * side, h + Math.PI / 2, f, j * 3);
      if (kind === KIND.ladder || kind === KIND.ladderUp) continue;
      // the hose crew out towards the facade, and the hose run from the engine to them
      const reach = Math.max(Math.min(d * HOSE_SHARE, d - HOSE_CLEAR_M), 2);
      const hx = ux + (dx / d) * reach;
      const hz = uz + (dz / d) * reach;
      this.stand(hx, uy, hz, face, f, j * 3 + 1);
      this.stand(
        hx - (dx / d) * 1.2 + (dz / d) * 0.6,
        uy,
        hz - (dz / d) * 1.2 - (dx / d) * 0.6,
        face,
        f,
        j * 3 + 2,
      );
      // the hose is laid out with the crew (its length grows with the jet's strength: no pop)
      const x0 = ux + sx * side;
      const z0 = uz + sz * side;
      const len = Math.hypot(hx - x0, hz - z0) * Math.min(1, f * 1.5);
      this.e.set(0, -Math.atan2(hz - z0, hx - x0), 0);
      this.q.setFromEuler(this.e);
      this.p.set(x0, uy + 0.02, z0);
      this.s.set(Math.max(len, 0.01), HOSE_W, HOSE_W * 1.6);
      this.m.compose(this.p, this.q, this.s);
      this.hoses.setMatrixAt(nh++, this.m);
    }
    this.people.commit();
    this.hoses.count = nh;
    this.hoses.visible = nh > 0;
    if (nh) this.hoses.instanceMatrix.needsUpdate = true;
  }

  private stand(x: number, y: number, z: number, h: number, f: number, seed: number): void {
    this.people.push(this.look, x, y, z, h, GEAR, 0, 0, f);
    this.people.setPose(STAND, seed * 0.37, 1, GEAR, 0);
  }

  dispose(): void {
    this.people.mesh.removeFromParent();
    this.people.dispose();
    this.hoses.removeFromParent();
    this.hoses.geometry.dispose();
    (this.hoses.material as THREE.Material).dispose();
  }
}
