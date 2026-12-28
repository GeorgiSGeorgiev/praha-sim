// The chosen person or vehicle on the map: a ring round them and the way they will take, as the simulation has it
// (sim/peds/journey.ts, sim/traffic/profile.ts, sim/transit/profile.ts), asked again every second. A new way fades in after the old one has faded out.
import * as THREE from 'three';
import { isPedKind, kindLook } from '../../sim/kinds';
import { slotOf, standsAt } from './pick-person';
import type { SimClient } from './sim-client';

const COLOR = 0x0072b2;
const ASK_MS = 1000;
const FADE_S = 0.35;
const LIFT_M = 0.22;
const WIDTH_M = 0.45;
/** ... and never thinner than this share of the camera's distance. */
const WIDTH_SHARE = 0.0035;

/** What the simulation answers of both. */
interface Way {
  way: number[];
  goal: { x: number; z: number } | null;
}

export class PersonWay {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly end: THREE.Mesh;
  private readonly line: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly mat = new THREE.MeshBasicMaterial({
    color: COLOR,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false,
  });
  private readonly ringMat = this.mat.clone();
  private id = 0;
  private asked = 0;
  private want: Way | null = null;
  private key = '';
  private drawn = '';
  private width = 0;

  constructor(
    private readonly sim: SimClient,
    private readonly ground: (x: number, z: number) => number,
  ) {
    const disc = new THREE.RingGeometry(0.75, 1, 40).rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(disc, this.ringMat);
    this.end = new THREE.Mesh(disc, this.mat);
    this.line = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    for (const m of [this.ring, this.end, this.line]) {
      m.frustumCulled = false;
      m.renderOrder = 6;
      this.group.add(m);
    }
    this.group.visible = false;
    this.group.name = 'person-way';
  }

  update(
    sel: { person?: number; vehicle?: number } | null,
    now: number,
    dt: number,
    camera: THREE.Camera,
  ): void {
    const id = sel?.person ?? sel?.vehicle ?? 0;
    if (id !== this.id) {
      this.id = id;
      this.asked = 0;
      this.want = null;
      this.key = '';
    }
    if (!id && this.mat.opacity <= 0 && this.ringMat.opacity <= 0) {
      this.group.visible = false;
      return;
    }
    if (id && now - this.asked > ASK_MS) {
      this.asked = now;
      void this.sim.query(`${sel?.vehicle ? 'vehicle' : 'who'}:${id}`).then((j) => {
        if (id !== this.id) return;
        this.want = j as Way | null;
        const g = this.want?.goal;
        this.key = g ? `${id}:${g.x},${g.z}` : '';
        if (this.key && this.key === this.drawn) this.build(this.want!);
      });
    }
    const s = id ? slotOf(this.sim, id) : -1;
    const step = dt / FADE_S;
    const size = (x: number, z: number): number => Math.hypot(camera.position.x - x, camera.position.z - z);
    if (s >= 0) {
      const [x, z] = [this.sim.pos[s * 4]!, this.sim.pos[s * 4 + 2]!];
      this.ring.position.set(x, standsAt(this.sim, s, this.ground) + LIFT_M, z);
      const kind = this.sim.kind[s]!;
      const round = isPedKind(kind) ? 0.8 : kindLook(kind).length * 0.62;
      this.ring.scale.setScalar(Math.max(round, size(x, z) * 0.012));
      this.width = Math.max(WIDTH_M, size(x, z) * WIDTH_SHARE);
    }
    this.ringMat.opacity = toward(this.ringMat.opacity, s >= 0 ? 0.95 : 0, step);
    const same = this.key !== '' && this.key === this.drawn && s >= 0;
    this.mat.opacity = toward(this.mat.opacity, same ? 0.8 : 0, step);
    if (!same && this.mat.opacity <= 0 && this.want && this.key && s >= 0) {
      this.drawn = this.key;
      this.build(this.want);
    }
    this.line.visible = this.end.visible = this.mat.opacity > 0;
    this.group.visible = true;
  }

  /** The ribbon along the way, on the drawn ground or the deck. */
  private build(j: Way): void {
    const p = j.way;
    const n = p.length / 3;
    const pos = new Float32Array(n * 6);
    const index: number[] = [];
    let y = 0;
    for (let i = 0; i < n; i++) {
      const [x, z] = [p[i * 3]!, p[i * 3 + 2]!];
      const g = this.ground(x, z);
      if (Number.isFinite(g)) y = Math.max(g, p[i * 3 + 1]! || 0) + LIFT_M;
      const a = Math.max(0, i - 1) * 3;
      const b = Math.min(n - 1, i + 1) * 3;
      const [dx, dz] = [p[b]! - p[a]!, p[b + 2]! - p[a + 2]!];
      const f = this.width / 2 / (Math.hypot(dx, dz) || 1);
      pos.set([x - dz * f, y, z + dx * f, x + dz * f, y, z - dx * f], i * 6);
      if (i) index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
    }
    this.line.geometry.dispose();
    this.line.geometry = new THREE.BufferGeometry();
    this.line.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.line.geometry.setIndex(index);
    this.end.position.set(p[n * 3 - 3]!, y, p[n * 3 - 1]!);
    this.end.scale.setScalar(Math.max(1.2, this.width * 3));
  }

  dispose(): void {
    this.line.geometry.dispose();
    this.ring.geometry.dispose();
    this.mat.dispose();
    this.ringMat.dispose();
  }
}

function toward(v: number, to: number, step: number): number {
  return v < to ? Math.min(to, v + step) : Math.max(to, v - step);
}
