// Agents on screen: one instanced box mesh for every vehicle and person near the camera, and one
// point-sprite cloud for the far ones. Each instance carries a dither range (blend.ts), so models and
// sprites cross-fade with the same id, and spawns, despawns and the draw-distance edge dissolve
// through the shared screen-door noise (render/fade.ts) instead of popping.
import * as THREE from 'three';
import { FLAG_DRAPE, FLAG_UNDERGROUND, POSE_MASK, POSE_SHIFT } from '../../sim/protocol';
import { kindLook, KIND_LOOK } from '../../sim/kinds';
import { distancePresence, modelShare } from './blend';
import type { SimClient } from './sim-client';
import { ModelBatch, RANGE_DECL } from './batch';
import { boxShape, carShape, personShape } from './shapes';
import { KIND } from '../../sim/kinds';

/** Common car paint colours (linear RGB): white, black, greys, silver, dark blue, red, beige. */
const CAR_COLORS = (() => {
  const out = new Float32Array(8 * 3);
  const c = new THREE.Color();
  [0xe9e9e6, 0x1d1f22, 0x6d7177, 0xb4b8bc, 0x9aa0a6, 0x24345a, 0x8c1f1f, 0xc9bfa6].forEach((hex, i) => {
    c.setHex(hex);
    out.set([c.r, c.g, c.b], i * 3);
  });
  return out;
})();

/** Everyday clothing colours (linear RGB) for people without a uniform. */
const CLOTHES = (() => {
  const out = new Float32Array(8 * 3);
  const c = new THREE.Color();
  [0x2b3a55, 0x6b6f75, 0x8c3b32, 0x3d5a45, 0xb9ab92, 0x1f2124, 0x5a4a6e, 0xc7c2b8].forEach((hex, i) => {
    c.setHex(hex);
    out.set([c.r, c.g, c.b], i * 3);
  });
  return out;
})();
const PED_POLICE = KIND.ped + 3;
const PED_JOGGER = KIND.ped + 4;
const PED_DOG = KIND.ped + 5;
const PED_PRAM = KIND.ped + 6;

export interface AgentLayerOptions {
  /** Agents dissolve out towards this camera distance (m). */
  draw: number;
  /** Models nearer than this, sprites beyond (m). */
  modelDist: number;
}

export class AgentLayer {
  readonly models: ModelBatch;
  /** Cars and taxis (body and cabin). */
  readonly cars: ModelBatch;
  /** People (pose-animated). */
  readonly peds: ModelBatch;
  /** Underground vehicles in the x-ray view, drawn through the ground. */
  readonly under: ModelBatch;
  readonly points: THREE.Points;
  private readonly pPos: THREE.BufferAttribute;
  private readonly pCol: THREE.BufferAttribute;
  private readonly pRange: THREE.BufferAttribute;
  private readonly pSize: THREE.BufferAttribute;
  private readonly pAttrs: THREE.BufferAttribute[];
  private readonly uScale = { value: 1 };
  private readonly colors: Float32Array;
  /** Agents drawn this frame (models + sprites), for stats. */
  drawn = 0;
  xray = false;

  constructor(
    capacity: number,
    private readonly opts: AgentLayerOptions,
  ) {
    this.models = new ModelBatch(capacity, 'agents', boxShape());
    this.cars = new ModelBatch(capacity, 'agents-cars', carShape());
    this.under = new ModelBatch(capacity, 'agents-underground', boxShape(), true);
    this.peds = new ModelBatch(capacity, 'agents-peds', personShape(), false, true);
    const pg = new THREE.BufferGeometry();
    this.pPos = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.pCol = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.pRange = new THREE.BufferAttribute(new Float32Array(capacity * 2), 2).setUsage(
      THREE.DynamicDrawUsage,
    );
    this.pSize = new THREE.BufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    pg.setAttribute('position', this.pPos);
    pg.setAttribute('color', this.pCol);
    pg.setAttribute('aRange', this.pRange);
    pg.setAttribute('aSize', this.pSize);
    this.pAttrs = [this.pPos, this.pCol, this.pRange, this.pSize];
    pg.setDrawRange(0, 0);
    const pm = new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale },
      vertexShader: /* glsl */ `
        uniform float uScale;
        attribute vec3 color;
        attribute vec2 aRange;
        attribute float aSize;
        varying vec3 vColor;
        varying vec2 vRange;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(aSize * uScale / -mv.z, 1.5);
          vColor = color;
          vRange = aRange;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        ${RANGE_DECL}
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          if (dot(c, c) > 0.25 || rangeDiscard()) discard;
          gl_FragColor = vec4(vColor, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(pg, pm);
    this.points.frustumCulled = false;
    this.points.name = 'agent-sprites';

    // linear colours per kind (instance colours are linear)
    this.colors = new Float32Array(256 * 3);
    const c = new THREE.Color();
    for (const [k, l] of Object.entries(KIND_LOOK)) {
      c.setHex(l.color);
      this.colors.set([c.r, c.g, c.b], Number(k) * 3);
    }
  }

  /** Fill the instances from the client's interpolated slots (allocation-free). */
  /** `ground(x, z)`: the drawn terrain height (NaN where no tile is loaded) for draped agents. */
  update(
    sim: SimClient,
    camera: THREE.PerspectiveCamera,
    viewportHeight: number,
    ground: (x: number, z: number) => number,
    /** Global presence (fades around jumps). */
    global = 1,
  ): void {
    this.uScale.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    this.models.n = 0;
    this.cars.n = 0;
    this.under.n = 0;
    this.peds.n = 0;
    this.peds.uTime.value = (performance.now() / 1000) % 3600;
    const pp = this.pPos.array as Float32Array;
    const pc = this.pCol.array as Float32Array;
    const pr = this.pRange.array as Float32Array;
    const ps = this.pSize.array as Float32Array;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    const { draw, modelDist } = this.opts;
    let np = 0;
    for (let s = 0; s < sim.n; s++) {
      if (!sim.id[s]) continue;
      const under = (sim.flags[s]! & FLAG_UNDERGROUND) !== 0;
      if (under && !this.xray) continue;
      const o = s * 4;
      const x = sim.pos[o]!;
      const z = sim.pos[o + 2]!;
      if (Math.abs(x - cx) > draw || Math.abs(z - cz) > draw) continue;
      const y = sim.flags[s]! & FLAG_DRAPE ? ground(x, z) : sim.pos[o + 1]!;
      if (Number.isNaN(y)) continue;
      const d = Math.hypot(x - cx, y - cy, z - cz);
      if (d >= draw) continue;
      const f = sim.presence[s]! * distancePresence(d, draw) * global;
      if (f <= 0.001) continue;
      const k = sim.kind[s]!;
      const look = kindLook(k);
      const share = modelShare(d, modelDist);
      const fm = f * share;
      if (fm > 0.001) {
        const ped = k >= KIND.ped && k < KIND.ped + 8;
        const batch = under
          ? this.under
          : ped
            ? this.peds
            : k === KIND.car || k === KIND.taxi
              ? this.cars
              : this.models;
        // private cars in the usual spread of paint colours, people in everyday clothes (by id, so
        // each keeps its colour); police and joggers in their own
        const car = k === KIND.car;
        const plain = ped && k !== PED_POLICE && k !== PED_JOGGER;
        batch.push(
          look,
          x,
          y,
          z,
          sim.pos[o + 3]!,
          car ? CAR_COLORS : plain ? CLOTHES : this.colors,
          car || plain ? sim.id[s]! & 7 : k,
          0,
          fm,
        );
        if (ped && !under) {
          const id = sim.id[s]!;
          batch.setPose(
            (sim.flags[s]! & POSE_MASK) >> POSE_SHIFT,
            (id % 97) * 0.37,
            k === PED_DOG ? 1 : k === PED_PRAM ? 2 : 0,
            k === PED_JOGGER ? 11 : 6.5 + (id % 7) * 0.15,
          );
        }
      }
      if (f - fm > 0.001) {
        pp[np * 3] = x;
        pp[np * 3 + 1] = y + look.lift + look.height * 0.6;
        pp[np * 3 + 2] = z;
        pc[np * 3] = this.colors[k * 3]!;
        pc[np * 3 + 1] = this.colors[k * 3 + 1]!;
        pc[np * 3 + 2] = this.colors[k * 3 + 2]!;
        pr[np * 2] = fm;
        pr[np * 2 + 1] = f >= 0.999 ? 1 : f;
        ps[np] = look.sprite;
        np++;
      }
    }
    this.models.commit();
    this.cars.commit();
    this.under.commit();
    this.peds.commit();
    this.points.geometry.setDrawRange(0, np);
    this.points.visible = np > 0;
    if (np) {
      for (let i = 0; i < this.pAttrs.length; i++) {
        const a = this.pAttrs[i]!;
        a.addUpdateRange(0, np * a.itemSize);
        a.needsUpdate = true;
      }
    }
    this.drawn = this.models.n + this.cars.n + this.under.n + this.peds.n + np;
  }

  dispose(): void {
    this.models.dispose();
    this.cars.dispose();
    this.under.dispose();
    this.peds.dispose();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
