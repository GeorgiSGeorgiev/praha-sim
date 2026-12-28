// A bolt of lightning between the clouds and the city: a jagged channel with branches, some kilometres away, thin and
// white with a blue glow round it; it stands behind the houses in front of it. One draw, only while it flashes.
import * as THREE from 'three';
import { AIR_DECL, airUniform } from '../air';
import { CLOUDS } from '../gradient-sky';

const SEGMENTS = 260;
const NEAR_M = 1600;
const FAR_M = 5200;
/** Half widths (m) of the channel and of its glow at 1 km. */
const CORE_M = 0.8;
const GLOW_M = 15;

const VERT = /* glsl */ `
attribute vec3 aEnd;
attribute float aPower;
uniform float uPixel;
varying float vX;
varying float vPower;
varying float vCore;
void main() {
  vec3 a = position, b = aEnd;
  float end = uv.y;
  vec3 p = mix(a, b, end);
  vec3 way = p - cameraPosition;
  float d = length(way);
  vec3 side = normalize(cross(b - a, way) + 1e-4);
  float core = max(${CORE_M.toFixed(1)} * aPower, 0.6 * uPixel * d);
  float w = core + ${GLOW_M.toFixed(1)} * aPower * d * 0.001;
  vX = uv.x * w;
  vCore = core;
  vPower = aPower;
  p += side * uv.x * w + normalize(b - a + 1e-4) * (end * 2.0 - 1.0) * core * 0.7;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `
${AIR_DECL}
uniform float uNow;
varying float vX;
varying float vPower;
varying float vCore;
void main() {
  float r = abs(vX);
  float core = 1.0 - smoothstep(vCore * 0.5, vCore, r);
  float glow = exp(-2.2 * r / max(vCore * 3.5, 1.0)) * 0.35 * vPower;
  vec3 c = (vec3(1.0, 0.98, 1.0) * core * (0.35 + 0.65 * vPower) + vec3(0.45, 0.5, 1.0) * glow) * uNow;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Bolt {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Where it struck (scene m) and how far from the camera: for the sky's glow and the thunder. */
  readonly at = new THREE.Vector3();
  distance = 0;
  private readonly from: Float32Array;
  private readonly to: Float32Array;
  private readonly power: Float32Array;
  private n = 0;

  constructor(scene: THREE.Scene) {
    const g = new THREE.InstancedBufferGeometry();
    const quad = [-1, 0, 1, 0, 1, 1, -1, 1];
    g.setAttribute('uv', new THREE.Float32BufferAttribute(quad, 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.from = new Float32Array(3 * SEGMENTS);
    this.to = new Float32Array(3 * SEGMENTS);
    this.power = new Float32Array(SEGMENTS);
    g.setAttribute('position', new THREE.InstancedBufferAttribute(this.from, 3));
    g.setAttribute('aEnd', new THREE.InstancedBufferAttribute(this.to, 3));
    g.setAttribute('aPower', new THREE.InstancedBufferAttribute(this.power, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uAir: airUniform, uNow: { value: 0 }, uPixel: { value: 0.001 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'lightning';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0.95; // after the sky
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** A new one: mostly somewhere in the picture. `rnd`: 0 – 1. */
  strike(cam: THREE.PerspectiveCamera, ground: number, rnd: () => number): void {
    const look = cam.getWorldDirection(this.at);
    const wide = rnd() < 0.7 ? 1.1 : 2 * Math.PI;
    const h = Math.atan2(look.z, look.x) + (rnd() - 0.5) * wide;
    this.distance = NEAR_M + (FAR_M - NEAR_M) * rnd() ** 1.3;
    const x = cam.position.x + Math.cos(h) * this.distance;
    const z = cam.position.z + Math.sin(h) * this.distance;
    this.n = 0;
    const lean = (rnd() - 0.5) * 700;
    const top: V = [x + lean, CLOUDS.base + 150, z + (rnd() - 0.5) * 700];
    this.channel(top, [x, ground, z], 1, 6, rnd);
    for (const a of ['position', 'aEnd', 'aPower']) this.mesh.geometry.getAttribute(a).needsUpdate = true;
    this.mesh.geometry.instanceCount = this.n;
    this.at.set(x + 0.5 * lean, 0.6 * CLOUDS.base, z);
  }

  /** Halves the way again and again, each middle pushed aside; off some of them a weaker branch runs on. */
  private channel(a: V, b: V, power: number, depth: number, rnd: () => number): void {
    if (this.n >= SEGMENTS) return;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (depth === 0 || long < 14) {
      const i = this.n++;
      this.from.set(a, 3 * i);
      this.to.set(b, 3 * i);
      this.power[i] = power;
      return;
    }
    const j = 0.2 * long;
    const m: V = [
      (a[0] + b[0]) / 2 + (rnd() - 0.5) * j,
      (a[1] + b[1]) / 2 + (rnd() - 0.5) * j * 0.5,
      (a[2] + b[2]) / 2 + (rnd() - 0.5) * j,
    ];
    this.channel(a, m, power, depth - 1, rnd);
    if (power > 0.2 && depth > 1 && rnd() < 0.42) {
      const s = 0.5 + 0.5 * rnd();
      const off = (): number => (rnd() - 0.5) * long * 0.9;
      const e: V = [
        m[0] + (b[0] - m[0]) * s + off(),
        m[1] + (b[1] - m[1]) * s,
        m[2] + (b[2] - m[2]) * s + off(),
      ];
      this.channel(m, e, power * 0.42, depth - 1, rnd);
    }
    this.channel(m, b, power, depth - 1, rnd);
  }

  /** `now` 0 – 1.5: how bright it is at this moment. */
  show(now: number, cam: THREE.PerspectiveCamera, px: number): void {
    this.mesh.visible = now > 0.02;
    const u = this.mesh.material.uniforms;
    u.uNow!.value = 2.4 * now;
    u.uPixel!.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / px;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
type V = [number, number, number];
