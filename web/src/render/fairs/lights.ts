// Festive lights: every bulb a soft point that glows by night (and shows a little by day), the lights of
// the trees, the strings over the streets, and warm light on the paving before the stalls. All additive, no
// real light sources, so the shading of the city costs nothing more.
import * as THREE from 'three';
import { shared } from '../materials';
import { hash } from '../fx/crowd-util';
import { spruceR } from './shapes';

/** Metres per pixel at one metre from the camera, and seconds: set once a frame (layer.ts). */
export const LIGHT_VIEW = { scale: { value: 1 }, time: { value: 0 } };

/** Glow on the paving before a stall (m across), and how bright. */
const POOL_M = 9.5;
const POOL = 0.11;

export class Bulbs {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  /** size (m), phase, height share (for the light show). */
  private readonly at: number[] = [];
  private readonly c = new THREE.Color();
  /** 0–1: how far they are lit; a light show running over them. */
  readonly on = { value: 0 };
  readonly show = { value: 0 };

  add(x: number, y: number, z: number, hex: number, size: number, phase: number, high = 0): void {
    this.c.setHex(hex);
    this.pos.push(x, y, z);
    this.col.push(this.c.r, this.c.g, this.c.b);
    this.at.push(size, phase, high);
  }

  get count(): number {
    return this.at.length / 3;
  }

  build(name: string): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aAt', new THREE.Float32BufferAttribute(this.at, 3));
    const m = new THREE.ShaderMaterial({
      uniforms: {
        uOn: this.on,
        uShow: this.show,
        uNight: shared.uNight,
        uScale: LIGHT_VIEW.scale,
        uTime: LIGHT_VIEW.time,
      },
      vertexShader: /* glsl */ `
        uniform float uOn;
        uniform float uShow;
        uniform float uNight;
        uniform float uScale;
        uniform float uTime;
        attribute vec3 color;
        attribute vec3 aAt;
        varying vec3 vColor;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float px = aAt.x * uScale / max(-mv.z, 0.1);
          gl_PointSize = clamp(px, 1.6, 48.0);
          float small = min(px / 1.6, 1.0);
          float tw = 0.82 + 0.18 * sin(uTime * (1.1 + fract(aAt.y * 7.3) * 1.7) + aAt.y * 40.0);
          vec3 wave = 0.5 + 0.5 * cos(6.2832 * (aAt.z * 1.6 - uTime * 0.16 + vec3(0.0, 0.33, 0.67)));
          vec3 c = mix(color, wave * wave * 1.2, uShow * 0.85);
          vColor = c * tw * uOn * mix(0.25, 1.25, uNight) * small * sqrt(small) * exp(mv.z / 2600.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          float core = smoothstep(0.42, 0.12, r);
          float halo = (1.0 - r) * (1.0 - r) * 0.4;
          gl_FragColor = vec4(vColor * (core * 1.3 + halo), 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    g.computeBoundingSphere();
    const p = new THREE.Points(g, m);
    p.name = name;
    p.matrixAutoUpdate = false;
    p.renderOrder = 3;
    return p;
  }
}

/** Strings of warm bulbs round a spruce of height h at (x, y, z), with coloured baubles between them. */
export function treeLights(b: Bulbs, x: number, y: number, z: number, h: number, egg = false): void {
  if (egg) return;
  const n = Math.min(1400, Math.round(9 * h ** 1.55) + 40);
  const big = [0xff5a3c, 0xffc23c, 0x58c8ff, 0xff7ad0];
  for (let k = 0; k < n; k++) {
    // evenly over the cone's surface, along a spiral
    const t = 0.08 + 0.89 * (1 - Math.sqrt(1 - (k + 0.5) / n));
    const a = k * 2.39996 + 0.35 * hash(k, 3);
    const r = (spruceR(t) + 0.004) * h * (0.93 + 0.1 * hash(k, 5));
    const bauble = k % 11 === 0;
    b.add(
      x + Math.cos(a) * r,
      y + (t - 0.004) * h,
      z + Math.sin(a) * r,
      bauble ? big[((k / 11) % 4) | 0]! : 0xffd9a0,
      bauble ? 0.42 : 0.24,
      hash(k, 9),
      t,
    );
  }
}

/** A street tree wound with lights: up the trunk and out along the crown. */
export function woundTree(b: Bulbs, x: number, y: number, z: number, h: number, hex: number): void {
  const n = 64;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const trunk = t < 0.35;
    const u = trunk ? 0 : (t - 0.35) / 0.65;
    const a = k * (trunk ? 1.1 : 2.4);
    const r = trunk ? 0.2 : 0.3 + h * 0.2 * Math.sin(u * 2.7) * (0.5 + 0.5 * hash(k, 2));
    const up = trunk ? 0.4 + (t / 0.35) * h * 0.3 : h * (0.32 + 0.55 * u);
    b.add(x + Math.cos(a) * r, y + up, z + Math.sin(a) * r, hex, 0.17, hash(k, 4));
  }
}

export interface Row {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Height of its middle and of its ends. */
  y: number;
  form: number;
  hex: number;
}

/** A string across the street: the wire (pairs of points into `wire`) and its bulbs, by form. */
export function garland(b: Bulbs, wire: number[], r: Row, seed: number): void {
  const len = Math.hypot(r.x1 - r.x0, r.z1 - r.z0);
  const sag = Math.min(1.1, len * 0.06);
  const at = (t: number): [number, number, number] => [
    r.x0 + (r.x1 - r.x0) * t,
    r.y + sag * (2 * t - 1) ** 2,
    r.z0 + (r.z1 - r.z0) * t,
  ];
  const parts = 10;
  for (let k = 0; k < parts; k++) wire.push(...at(k / parts), ...at((k + 1) / parts));
  const ux = (r.x1 - r.x0) / len;
  const uz = (r.z1 - r.z0) / len;
  const step = r.form === 0 ? 0.75 : r.form === 1 ? 0.5 : 1.1;
  const n = Math.floor(len / step);
  for (let k = 0; k < n; k++) {
    const [x, y, z] = at((k + 0.5) / n);
    const size = r.form === 0 ? 0.34 : 0.17;
    b.add(x, y - 0.08, z, r.hex, size, hash(seed, k));
    // a canopy lets short strands hang down
    if (r.form === 1 && k % 2 === 0)
      for (let q = 1; q <= 2 + (k % 3); q++) b.add(x, y - 0.08 - q * 0.36, z, r.hex, 0.15, hash(seed + q, k));
  }
  if (r.form !== 2) return;
  // a star in the middle and a small one to each side
  for (const [t, R] of [[0.5, 0.95], [0.25, 0.5], [0.75, 0.5]] as const) {
    const [x, y, z] = at(t);
    if (R < 0.9 && len < 11) continue;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const out = k % 2 ? 0.55 : 1;
      for (let q = 1; q <= 5; q++) {
        const d = (q / 5) * R * out;
        const s = Math.cos(a) * d;
        b.add(x + ux * s, y - R * 0.95 + Math.sin(a) * d, z + uz * s, k % 2 ? r.hex : 0xffffff, 0.2, hash(k, q));
      }
    }
  } // prettier-ignore
}

/** Warm light on the paving: flat discs, brighter at night. */
export class Pools {
  readonly mesh: THREE.InstancedMesh;
  readonly on = { value: 0 };
  private readonly m = new THREE.Matrix4();

  constructor(capacity: number) {
    const g = new THREE.PlaneGeometry(POOL_M, POOL_M);
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNight: shared.uNight, uOn: this.on },
      vertexShader: /* glsl */ `
        varying vec2 vAt;
        varying float vFar;
        void main() {
          vAt = position.xz / ${(POOL_M / 2).toFixed(2)};
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vFar = smoothstep(700.0, 350.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uNight;
        uniform float uOn;
        varying vec2 vAt;
        varying float vFar;
        void main() {
          float r = dot(vAt, vAt);
          if (r > 1.0) discard;
          float k = (1.0 - r) * (1.0 - r) * (1.0 - r) * uNight * uOn * vFar * ${POOL.toFixed(2)};
          gl_FragColor = vec4(vec3(1.0, 0.66, 0.32) * k, 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -40,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, capacity);
    this.mesh.name = 'fair-pools';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  clear(): void {
    this.mesh.count = 0;
  }

  /** At (x, y, z), tilted with the ground: `gx`, `gz` its rise per metre along x and z. */
  put(x: number, y: number, z: number, gx: number, gz: number): void {
    const n = this.mesh.count;
    if (n >= this.mesh.instanceMatrix.count) return;
    this.m.set(1, 0, 0, x, gx, 1, gz, y + 0.05, 0, 0, 1, z, 0, 0, 0, 1);
    this.mesh.setMatrixAt(n, this.m);
    this.mesh.count = n + 1;
  }

  commit(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
