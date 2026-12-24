// Draws the aircraft of core/aviation.ts: planes far out on their approach (one instanced draw), their lights
// at night (points of a few pixels), and the air ambulance at Zítkovy sady (body, blades).
import * as THREE from 'three';
import { HELI, heliAt, heliHour, HELIPAD, HELI_S, PLANES, planesAt, type HeliPose, type Plane } from '../../core/aviation'; // prettier-ignore
import { FADE_NOISE_GLSL } from '../fade';
import { shared } from '../materials';
import { heliGeometry, planeGeometry, rotorGeometry } from './shapes';

const MOST = 4;
const LIGHTS = 5;
/** The clock's hour runs on while it flies in; it sets out this much earlier (s of its own time). */
const BLADES_HZ = 6.5;

function material(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = shared.uNight;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aFixed;\nattribute float aOn;\nvarying vec4 vFix;\nvarying float vOn;',
      ) // prettier-ignore
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFix = aFixed;\nvOn = aOn;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec4 vFix;\nvarying float vOn;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vFix.rgb;\nif (vFix.a > 1.5) diffuseColor.rgb *= 0.25;') // prettier-ignore
      .replace('#include <emissivemap_fragment>', 'if (vFix.a > 1.5) totalEmissiveRadiance += vFix.rgb * 0.8 * uNight;') // prettier-ignore
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (vOn < 0.999 && ${FADE_NOISE_GLSL} >= vOn) discard;`); // prettier-ignore
  };
  m.customProgramCacheKey = () => 'aircraft';
  return m;
}

export class AviationLayer {
  readonly planes: Plane[] = [];
  /** Seconds since the helicopter set out; negative: it is not here. */
  heliT = -1;
  readonly heli: HeliPose = { x: 0, up: 0, z: 0, h: 0, pitch: 0, rotor: 0, on: 0 };
  /** Height of the lawn (NaN until its tile is there). */
  ground = NaN;
  private readonly plane: THREE.InstancedMesh;
  private readonly on: THREE.InstancedBufferAttribute;
  private readonly lights: THREE.Points;
  private readonly body: THREE.Mesh;
  private readonly blades: THREE.Mesh;
  private readonly bodyOn: THREE.BufferAttribute;
  private readonly bladesOn: THREE.BufferAttribute;
  private readonly at = new THREE.Object3D();
  private readonly v = new THREE.Vector3();
  /** Its own time, begun in the middle of the traffic. */
  private s = 100_000;
  private hourWas = NaN;
  private spin = 0;

  constructor(
    scene: THREE.Scene,
    private readonly groundAt: (x: number, z: number) => number,
  ) {
    const m = material();
    const g = planeGeometry();
    this.on = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    g.setAttribute('aOn', this.on);
    this.plane = new THREE.InstancedMesh(g, m, MOST);
    this.plane.name = 'aircraft';
    this.plane.frustumCulled = false;
    this.plane.count = 0;
    const one = (geo: THREE.BufferGeometry, name: string): [THREE.Mesh, THREE.BufferAttribute] => {
      const a = new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count).fill(1), 1);
      geo.setAttribute('aOn', a);
      const mesh = new THREE.Mesh(geo, m);
      mesh.name = name;
      mesh.castShadow = true;
      mesh.visible = false;
      return [mesh, a];
    };
    [this.body, this.bodyOn] = one(heliGeometry(), 'air-ambulance');
    [this.blades, this.bladesOn] = one(rotorGeometry(), 'air-ambulance-rotor');
    this.body.rotation.order = 'YXZ';
    this.blades.position.y = 3.35;
    this.body.add(this.blades);
    const p = new THREE.BufferGeometry();
    p.setAttribute('position', new THREE.BufferAttribute(new Float32Array((MOST + 1) * LIGHTS * 3), 3).setUsage(THREE.DynamicDrawUsage)); // prettier-ignore
    p.setAttribute('color', new THREE.BufferAttribute(new Float32Array((MOST + 1) * LIGHTS * 3), 3).setUsage(THREE.DynamicDrawUsage)); // prettier-ignore
    this.lights = new THREE.Points(
      p,
      new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), // prettier-ignore
    );
    this.lights.name = 'aircraft-lights';
    this.lights.frustumCulled = false;
    scene.add(this.plane, this.body, this.lights);
  }

  /** The helicopter sets out now (unless it is on its way). */
  callHeli(): void {
    if (this.heliT < 0) this.heliT = 0;
  }

  /** `pace`: seconds as agents move; `clear`: 0 in thick fog … 1. */
  update(pace: number, hour: number, day: number, clear: number): void {
    this.s += pace;
    planesAt(this.s, hour, day, this.planes);
    const at = heliHour(day);
    if (at >= 0 && this.hourWas < at && hour >= at && hour - this.hourWas < 0.5) this.callHeli();
    this.hourWas = hour;
    this.lamp = 0;
    let n = 0;
    for (const p of this.planes) {
      const on = p.up * clear;
      if (on <= 0.01 || n >= MOST) continue;
      const L = PLANES[p.kind]!.length;
      this.at.position.set(p.x, p.y, p.z);
      this.at.rotation.set(0, -p.h, p.pitch, 'YZX');
      this.at.scale.setScalar(L);
      this.at.updateMatrix();
      this.plane.setMatrixAt(n, this.at.matrix);
      this.on.setX(n, on);
      n++;
      this.shine(this.at.matrix, 0.47, 0.012, 0.47, -0.5, on, p.landing);
    }
    this.plane.count = n;
    this.plane.visible = n > 0;
    this.plane.instanceMatrix.needsUpdate = this.on.needsUpdate = n > 0;
    this.flyHeli(pace, clear);
    const night = shared.uNight.value;
    this.lights.visible = this.lamp > 0 && night > 0.05;
    (this.lights.material as THREE.PointsMaterial).opacity = night;
    this.lights.geometry.setDrawRange(0, this.lamp);
    for (const k of ['position', 'color']) this.lights.geometry.getAttribute(k).needsUpdate = this.lamp > 0;
  }

  private lamp = 0;
  /** Red on the left, green on the right, white at the tail and in front, a flash each second. */
  private shine(
    m: THREE.Matrix4,
    tip: number,
    y: number,
    nose: number,
    tail: number,
    on: number,
    landing: boolean,
  ): void {
    // prettier-ignore
    const P = this.lights.geometry.getAttribute('position') as THREE.BufferAttribute;
    const C = this.lights.geometry.getAttribute('color') as THREE.BufferAttribute;
    const flash = this.s % 1.1 < 0.08 ? 1 : 0;
    const put = (x: number, yy: number, z: number, r: number, g: number, b: number): void => {
      this.v.set(x, yy, z).applyMatrix4(m);
      P.setXYZ(this.lamp, this.v.x, this.v.y, this.v.z);
      C.setXYZ(this.lamp++, r * on, g * on, b * on);
    };
    put(-0.12, y, -tip, 0.9, 0.08, 0.05);
    put(-0.12, y, tip, 0.05, 0.8, 0.2);
    put(tail, y, 0, 0.5, 0.5, 0.5);
    put(nose, -0.02, 0, landing ? 1 : 0.3, landing ? 0.95 : 0.3, landing ? 0.85 : 0.3);
    put(0, -0.06, 0, flash, flash * 0.2, flash * 0.15);
  }

  private flyHeli(pace: number, clear: number): void {
    const { heli, body } = this;
    if (this.heliT >= 0) this.heliT += pace;
    if (this.heliT >= HELI_S) this.heliT = -1;
    const here = this.heliT >= 0 && heliAt(this.heliT, heli);
    if (here) {
      const g = this.groundAt(HELIPAD.x, HELIPAD.z);
      if (!Number.isNaN(g)) this.ground = g;
    }
    body.visible = here && !Number.isNaN(this.ground);
    if (!body.visible) return;
    body.position.set(heli.x, this.ground + heli.up, heli.z);
    body.rotation.set(0, -heli.h, heli.pitch, 'YZX');
    this.spin = (this.spin + pace * heli.rotor * BLADES_HZ * 6.283) % 6.283;
    this.blades.rotation.y = this.spin;
    const on = Math.min(1, heli.on) * clear;
    if (this.bodyOn.getX(0) !== on)
      for (const a of [this.bodyOn, this.bladesOn]) {
        (a.array as Float32Array).fill(on);
        a.needsUpdate = true;
      }
    body.updateMatrixWorld(true);
    this.shine(body.matrixWorld, 1.1, 1.6, 3.4, -7, on, true);
  }

  /** Whether the helicopter stands on the lawn or is about it. */
  get heliHere(): boolean {
    return this.heliT >= 0 && this.heliT < HELI.in + HELI.stand;
  }

  /** For the tests. */
  stats(): Record<string, number> {
    return { planes: this.planes.length, drawn: this.plane.count, heli: this.heliT, heliUp: this.body.visible ? this.heli.up : -1 }; // prettier-ignore
  }

  dispose(): void {
    for (const o of [this.plane, this.body, this.blades, this.lights]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
      o.removeFromParent();
    }
    this.plane.dispose();
  }
}
