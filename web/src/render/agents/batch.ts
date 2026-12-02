// One instanced box mesh of agents with per-instance colour and dither range (blend.ts).
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import type { KindLook } from '../../sim/kinds';

export const RANGE_DECL = /* glsl */ `
varying vec2 vRange;
bool rangeDiscard() {
  if (vRange.x <= 0.0 && vRange.y >= 0.999) return false;
  float n = ${FADE_NOISE_GLSL};
  return n < vRange.x || n >= vRange.y;
}
`;

/** Person pose in unit model space (x forward, y up 0–1, z right): see shapes.ts personShape. */
const POSE_VERTEX = /* glsl */ `
float part = aPart;
float pose = aPose.x;
float acc = aPose.z;
if ((part > 5.5 && part < 6.5 && acc != 1.0) || (part > 6.5 && acc != 2.0)) transformed = vec3(0.0);
bool leg = part > 0.5 && part < 2.5;
bool arm = part > 2.5 && part < 4.5;
if (pose < 0.5) {
  float sw = sin(uTime * aPose.w + aPose.y);
  if (leg) transformed.x += sw * (part < 1.5 ? 1.0 : -1.0) * (0.47 - transformed.y) * 0.9;
  if (arm) transformed.x -= sw * (part < 3.5 ? 1.0 : -1.0) * (0.8 - transformed.y) * 0.8;
} else if (pose > 1.5 && pose < 2.5) {
  // sitting: thighs forward at seat height, the body lowered
  if (leg) {
    float t = clamp((0.47 - transformed.y) / 0.47, 0.0, 1.0);
    transformed.x += t * 1.2;
    transformed.y = 0.26 + (1.0 - t) * 0.2 - t * 0.02;
  } else if (part < 6.0) transformed.y -= 0.21;
} else if (pose > 2.5 && arm) {
  // taking a photo: forearms up in front of the face
  transformed.y = 0.74 + (transformed.y - 0.48) * 0.25;
  transformed.x += 0.75;
  transformed.z *= 0.6;
}
`;

/** Skin, dog and pram colours for those parts (the instance colour is the clothing). */
const POSE_FRAGMENT = /* glsl */ `
if (vPart > 4.5 && vPart < 5.5) diffuseColor.rgb = vec3(0.62, 0.45, 0.36);
else if (vPart > 5.5 && vPart < 6.5) diffuseColor.rgb = vec3(0.32, 0.22, 0.14);
else if (vPart > 6.5) diffuseColor.rgb = vec3(0.08, 0.09, 0.11);
`;

export class ModelBatch {
  readonly mesh: THREE.InstancedMesh;
  private readonly range: THREE.InstancedBufferAttribute;
  private readonly m: Float32Array;
  private readonly col: Float32Array;
  private readonly rng: Float32Array;
  private readonly pose: THREE.InstancedBufferAttribute | null = null;
  private readonly pz: Float32Array | null = null;
  /** Seconds, for the walk cycle (people batches). */
  readonly uTime = { value: 0 };
  n = 0;

  /** `xray`: drawn through the ground, after everything else (underground vehicles). */
  constructor(capacity: number, name: string, geo: THREE.BufferGeometry, xray = false, poses = false) {
    this.range = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    this.range.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRange', this.range);
    if (poses) {
      this.pose = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      this.pose.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aPose', this.pose);
      this.pz = this.pose.array as Float32Array;
    }
    const mat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      vertexColors: true,
      depthTest: !xray,
      depthWrite: !xray,
    });
    mat.onBeforeCompile = (s) => {
      const pv = poses
        ? 'attribute float aPart;\nattribute vec4 aPose;\nuniform float uTime;\nvarying float vPart;'
        : '';
      if (poses) s.uniforms.uTime = this.uTime;
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          `#include <common>\nattribute vec2 aRange;\nvarying vec2 vRange;\n${pv}`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\nvRange = aRange;\n${poses ? `vPart = aPart;\n${POSE_VERTEX}` : ''}`,
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\n${RANGE_DECL}${poses ? '\nvarying float vPart;' : ''}`,
        )
        .replace('#include <color_fragment>', `#include <color_fragment>\n${poses ? POSE_FRAGMENT : ''}`)
        .replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\nif (rangeDiscard()) discard;',
        );
    };
    mat.customProgramCacheKey = () => (poses ? 'agent-person' : 'agent-model');
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = name;
    if (xray) this.mesh.renderOrder = 10;
    this.m = this.mesh.instanceMatrix.array as Float32Array;
    this.col = this.mesh.instanceColor.array as Float32Array;
    this.rng = this.range.array as Float32Array;
  }

  /** Add a box along heading h (atan2(dz, dx)) standing at (x, y, z), keeping noise in [lo, hi). */
  push(
    look: KindLook,
    x: number,
    y: number,
    z: number,
    h: number,
    colors: Float32Array,
    k: number,
    lo: number,
    hi: number,
  ): void {
    const e = this.n * 16;
    const m = this.m;
    const ch = Math.cos(h);
    const sh = Math.sin(h);
    // columns: heading × length, up × height, side × width, translation
    m[e] = ch * look.length;
    m[e + 1] = 0;
    m[e + 2] = sh * look.length;
    m[e + 3] = 0;
    m[e + 4] = 0;
    m[e + 5] = look.height;
    m[e + 6] = 0;
    m[e + 7] = 0;
    m[e + 8] = -sh * look.width;
    m[e + 9] = 0;
    m[e + 10] = ch * look.width;
    m[e + 11] = 0;
    m[e + 12] = x;
    m[e + 13] = y + look.lift;
    m[e + 14] = z;
    m[e + 15] = 1;
    const c = this.n * 3;
    this.col[c] = colors[k * 3]!;
    this.col[c + 1] = colors[k * 3 + 1]!;
    this.col[c + 2] = colors[k * 3 + 2]!;
    this.rng[this.n * 2] = lo;
    this.rng[this.n * 2 + 1] = hi >= 0.999 ? 1 : hi;
    this.n++;
  }

  /** Pose of the instance just pushed: pose id, cycle offset, accessory (1 dog, 2 pram), cycle rate. */
  setPose(pose: number, offset: number, acc: number, rate: number): void {
    const p = this.pz;
    if (!p) return;
    const o = (this.n - 1) * 4;
    p[o] = pose;
    p[o + 1] = offset;
    p[o + 2] = acc;
    p[o + 3] = rate;
  }

  commit(): void {
    const n = this.n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, n * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.clearUpdateRanges();
    this.mesh.instanceColor!.addUpdateRange(0, n * 3);
    this.mesh.instanceColor!.needsUpdate = true;
    this.range.clearUpdateRanges();
    this.range.addUpdateRange(0, n * 2);
    this.range.needsUpdate = true;
    if (this.pose) {
      this.pose.clearUpdateRanges();
      this.pose.addUpdateRange(0, n * 4);
      this.pose.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
