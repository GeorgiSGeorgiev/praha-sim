// Fire, smoke, dust and sparks of the film sets (user 2026-12-27: soft layered volumes, no squares, no dots): quads that
// face the camera, their edge eaten away by the noise the fires of the city use, sorted from back to front. What each
// looks like follows from its kind and its age, so everything is a function of time. One draw for all of it.
import * as THREE from 'three';
import { noiseTexture } from '../fx/flame-material';
import { shared } from '../materials';

/** Burning gas, smoke or dust, a glow, a streak along its way, the star of a muzzle. */
export const SOFT = { fire: 0, smoke: 1, glow: 2, streak: 3, star: 4 } as const;
const MOST = 1100;
const F = 16;

const VERT = /* glsl */ `
attribute vec4 aAt; // x, y, z, seed
attribute vec4 aWay; // the way of a streak (m), the height of the ground
attribute vec4 aSize; // wide, high, kind, age 0-1
attribute vec4 aTint; // colour, how much
varying vec2 vQ;
varying vec4 vTint;
varying vec4 vF; // kind, age, seed, over the ground
#include <logdepthbuf_pars_vertex>
void main() {
  vec3 p = aAt.xyz;
  vec3 toCam = normalize(cameraPosition - p);
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
  vec3 up = normalize(cross(toCam, right));
  vQ = position.xy * 2.0;
  if (aSize.z > 2.5 && aSize.z < 3.5) {
    vec3 side = normalize(cross(aWay.xyz, toCam) + vec3(0.0, 1e-5, 0.0));
    // never thinner than a pixel or so
    float w = max(aSize.y, distance(cameraPosition, p) * 0.0016);
    p += aWay.xyz * position.x + side * position.y * w;
  } else {
    float a = aAt.w * 6.28 + (fract(aAt.w * 31.0) - 0.5) * 1.8 * aSize.w;
    vec2 q = aSize.z > 1.5 && aSize.z < 2.5 ? position.xy : vec2(position.x * cos(a) - position.y * sin(a), position.x * sin(a) + position.y * cos(a));
    p += (right * q.x + up * q.y) * aSize.x * vec3(1.0, 1.0, 1.0);
    p.y += q.y * (aSize.y - aSize.x) * up.y;
    vQ = position.xy * 2.0;
  }
  vF = vec4(aSize.z, aSize.w, aAt.w, p.y - aWay.w);
  vTint = aTint;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  vTint.a *= exp(mvPosition.z / 2600.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform float uNight;
varying vec2 vQ;
varying vec4 vTint;
varying vec4 vF;
#include <logdepthbuf_pars_fragment>
vec3 hot(float h) {
  vec3 c = mix(vec3(0.10, 0.012, 0.0), vec3(0.78, 0.13, 0.01), smoothstep(0.02, 0.32, h));
  c = mix(c, vec3(1.0, 0.42, 0.05), smoothstep(0.28, 0.58, h));
  return mix(c, vec3(1.0, 0.86, 0.5), smoothstep(0.58, 1.0, h));
}
void main() {
  #include <logdepthbuf_fragment>
  float d = length(vQ);
  if (d > 1.0 && (vF.x < 2.5 || vF.x > 3.5)) discard;
  float seed = vF.z;
  float age = vF.y;
  vec3 c = vTint.rgb;
  float a;
  float cover = 1.0;
  if (vF.x < 1.5) {
    vec2 uv = vQ * 0.16 + vec2(seed * 9.7, seed * 4.1 - age * 0.22);
    float n = texture2D(uNoise, uv).r * 0.62 + texture2D(uNoise, uv * 2.3 + 0.21).g * 0.38;
    if (vF.x < 0.5) {
      float f = (1.0 - d) * 1.5 + (n - 0.5) * 1.7 - age * 1.05;
      a = smoothstep(0.0, 0.34, f) * smoothstep(1.0, 0.72, d);
      float h = f * 0.85 + 0.42 - age * 0.95;
      float soot = smoothstep(0.35, 0.95, age) * smoothstep(0.6, 0.15, h);
      c = mix(hot(clamp(h, 0.0, 1.0)) * vTint.rgb, vec3(0.028, 0.022, 0.02), soot);
      cover = mix(0.55, 1.0, soot);
    } else {
      float f = (1.0 - d) * 1.25 + (n - 0.5) * 1.15 - age * age * 0.5;
      a = smoothstep(0.0, 0.75, f) * smoothstep(1.0, 0.55, d);
      // lit from above, darker below and in its folds
      float light = 0.62 + 0.3 * vQ.y * cos(seed * 6.28) + 0.75 * (n - 0.5);
      c *= clamp(light, 0.25, 1.25) * mix(1.0, 0.2, uNight);
    }
    // (no hard line where it meets the ground)
    a *= smoothstep(-0.05, 0.45, vF.w);
  } else if (vF.x < 2.5) {
    a = (1.0 - d) * (1.0 - d);
    cover = 0.0;
  } else if (vF.x < 3.5) {
    a = (1.0 - vQ.y * vQ.y) * smoothstep(-1.0, 0.9, vQ.x) * smoothstep(1.0, 0.96, vQ.x);
    cover = 0.1;
  } else {
    // spikes round a hot middle
    float w = atan(vQ.y, vQ.x);
    float r = 0.34 + 0.4 * pow(abs(cos(w * 2.5 + seed * 6.0)), 6.0) + 0.24 * pow(abs(cos(w * 1.5 + seed * 11.0)), 9.0);
    a = smoothstep(r, r * 0.25, d);
    c = mix(c, vec3(1.0, 0.95, 0.8), smoothstep(0.35, 0.0, d));
    cover = 0.3;
  }
  a *= vTint.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)) * a, a * cover);
}`;

export class Soft {
  readonly mesh: THREE.InstancedMesh;
  private readonly rows = new Float32Array(MOST * F);
  private readonly far = new Float32Array(MOST);
  private readonly order: number[] = [];
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private readonly c = new THREE.Color();
  private readonly eye = new THREE.Vector3();
  n = 0;

  constructor(scene: THREE.Scene) {
    const g = new THREE.PlaneGeometry(1, 1);
    this.attrs = ['aAt', 'aWay', 'aSize', 'aTint'].map((name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    const m = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noiseTexture() }, uNight: shared.uNight },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(g, m, MOST);
    this.mesh.name = 'street-soft';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 7;
    scene.add(this.mesh);
  }

  begin(eye: THREE.Vector3): void {
    this.n = 0;
    this.eye.copy(eye);
  }

  /** `age` 0–1; `much`: how dense. The ground there keeps it from ending in a hard line. */
  put(
    kind: number,
    x: number,
    y: number,
    z: number,
    ground: number,
    wide: number,
    high: number,
    hex: number,
    much: number,
    age: number,
    seed: number,
  ): void {
    this.row(kind, x, y, z, 0, 0, 0, ground, wide, high, hex, much, age, seed);
  }

  /** A line of light from (x, y, z) − way/2 to + way/2; brightest at its front. */
  streak(
    x: number,
    y: number,
    z: number,
    wx: number,
    wy: number,
    wz: number,
    thick: number,
    hex: number,
    much: number,
  ): void {
    this.row(SOFT.streak, x, y, z, wx, wy, wz, 0, 1, thick, hex, much, 0, 0);
  }

  private row(
    kind: number,
    x: number,
    y: number,
    z: number,
    wx: number,
    wy: number,
    wz: number,
    ground: number,
    wide: number,
    high: number,
    hex: number,
    much: number,
    age: number,
    seed: number,
  ): void {
    if (this.n >= MOST || much <= 0.004 || age >= 1) return;
    const o = this.n * F;
    const r = this.rows;
    r[o] = x;
    r[o + 1] = y;
    r[o + 2] = z;
    r[o + 3] = seed;
    r[o + 4] = wx;
    r[o + 5] = wy;
    r[o + 6] = wz;
    r[o + 7] = ground;
    r[o + 8] = wide;
    r[o + 9] = high;
    r[o + 10] = kind;
    r[o + 11] = age;
    this.c.setHex(hex);
    r[o + 12] = this.c.r;
    r[o + 13] = this.c.g;
    r[o + 14] = this.c.b;
    r[o + 15] = much;
    this.far[this.n] = (x - this.eye.x) ** 2 + (y - this.eye.y) ** 2 + (z - this.eye.z) ** 2;
    this.n++;
  }

  commit(): void {
    const { n, order, far, rows, attrs } = this;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    order.length = n;
    for (let i = 0; i < n; i++) order[i] = i;
    order.sort((a, b) => far[b]! - far[a]!);
    for (let k = 0; k < 4; k++) {
      const a = attrs[k]!;
      const to = a.array as Float32Array;
      for (let i = 0; i < n; i++) {
        const o = order[i]! * F + k * 4;
        for (let j = 0; j < 4; j++) to[i * 4 + j] = rows[o + j]!;
      }
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
