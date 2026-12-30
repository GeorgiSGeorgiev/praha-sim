// The material of all animals: one draw for all species (THREE.BatchedMesh). What each animal does at the moment
// stands in a small float texture, five texels a slot; the vertex shader moves the parts (body.ts PART), and the
// fragment shader draws the coat from the place on the resting body, so that stripes and spots never swim.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { lampLit, MAX_OUTAGES, shared, XRAY, XRAY_DECL, XRAY_DISCARD } from '../materials';

export const TEXELS = 5;
export const WIDE = 320;

/**
 * Texels of a slot:
 * 0: step (cycles), its length (m), how much of it (0–1), head down (rad)
 * 1: lying 0–1, or sitting -1–0; head to the side (rad); tail (rad); fade (fade.ts)
 * 2: wings open 0–1; beat (rad); trunk (rad); gait (0 walk, 1 both hind legs at once, 2 on two legs)
 * 3: front and hind feet's place, height of the belly, kind of coat (and, after the point, the neck's stretch / 8 m)
 * 4: the coat's colour (linear) and its size
 */
export class Poses {
  readonly data: Float32Array;
  readonly texture: THREE.DataTexture;
  constructor(readonly slots: number) {
    const rows = Math.ceil((slots * TEXELS) / WIDE);
    this.data = new Float32Array(WIDE * rows * 4);
    this.texture = new THREE.DataTexture(this.data, WIDE, rows, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
  }
  set(slot: number, texel: number, a: number, b: number, c: number, d: number): void {
    const o = (slot * TEXELS + texel) * 4;
    this.data[o] = a;
    this.data[o + 1] = b;
    this.data[o + 2] = c;
    this.data[o + 3] = d;
  }
}

/** The share of a step for which a foot stands (animal-look and herd.ts agree on it). */
export const STANCE = 0.62;

const VERTEX_DECL = /* glsl */ `
attribute vec4 aCol;
attribute vec4 aRig;
attribute vec3 aPivot;
uniform highp sampler2D uPose;
varying vec4 vAc;
varying vec3 vRest;
varying vec3 vRestN;
varying vec3 vAw;
varying float vPart;
flat varying float vFadeA;
flat varying vec4 vCoat;
flat varying vec4 vFrame;
vec4 poseTexel(int slot, int k) {
  int i = slot * ${TEXELS} + k;
  return texelFetch(uPose, ivec2(i % ${WIDE}, i / ${WIDE}), 0);
}
vec3 bend(vec3 p, vec3 o, float a) {
  // about the axis to the side: positive goes down in front
  float c = cos(a);
  float s = sin(a);
  vec2 d = p.xy - o.xy;
  return vec3(o.x + c * d.x + s * d.y, o.y - s * d.x + c * d.y, p.z);
}
vec3 sway(vec3 p, vec3 o, float a) {
  float c = cos(a);
  float s = sin(a);
  vec2 d = p.xz - o.xz;
  return vec3(o.x + c * d.x - s * d.y, p.y, o.z + s * d.x + c * d.y);
}
`;

const VERTEX_MAIN = /* glsl */ `
int slot = int(getIndirectIndex(gl_DrawID) + 0.5);
vec4 q0 = poseTexel(slot, 0);
vec4 q1 = poseTexel(slot, 1);
vec4 q2 = poseTexel(slot, 2);
vec4 q3 = poseTexel(slot, 3);
vCoat = poseTexel(slot, 4);
vFrame = q3;
vFadeA = q1.w;
vAc = aCol;
vPart = aRig.x;
vRest = transformed;
vRestN = objectNormal;
{
  float part = aRig.x;
  float w = aRig.y / 255.0;
  vec3 p = transformed;
  float lie = max(q1.x, 0.0);
  float sit = max(-q1.x, 0.0);
  float drop = q3.z * 0.95;
  float rear = clamp((q3.x - p.x) / max(q3.x - q3.y, 0.05), 0.0, 1.0);
  if (part > 0.5 && part < 4.5) {
    bool front = part < 2.5;
    float off = q2.w > 1.5 ? (part > 3.5 ? 0.5 : 0.0) : q2.w > 0.5 ? (front ? 0.45 : 0.0) : part > 3.5 ? 0.5 : part > 2.5 ? 0.0 : part > 1.5 ? 0.75 : 0.25;
    float u = fract(q0.x + off);
    float swing = max(u - ${STANCE}, 0.0) / ${(1 - STANCE).toFixed(2)};
    float reach = u < ${STANCE} ? 0.5 - u / ${STANCE} : -0.5 + swing * swing * (3.0 - 2.0 * swing);
    float up = sin(3.14159 * swing);
    p.x += q0.y * reach * w * q0.z;
    p.y += up * w * w * q0.y * 0.2 * q0.z;
    // the knee gives way while the foot is in the air
    p.x += (front ? 1.0 : 0.6) * up * 4.0 * w * (1.0 - w) * q0.y * 0.12 * q0.z;
    float fold = front ? lie : max(lie, sit);
    p.y *= 1.0 - 0.86 * fold;
    p.x += fold * w * q3.z * (front ? 0.3 : 0.42);
    p.z += fold * w * sign(p.z) * q3.z * 0.12;
  } else {
    if (part > 9.5) p = sway(p, aPivot, 0.0);
    if (part > 8.5 && part < 9.5) p = bend(sway(p, aPivot, q1.y * 0.4 * w), aPivot, q2.z * w);
    if (part > 4.5 && part < 5.5 || part > 8.5) {
      // neck, head, ears and trunk go down and turn together
      float t = part > 8.5 ? 1.0 : w;
      p = bend(p, aPivot, q0.w * t);
      p = sway(p, aPivot, q1.y * t);
      p.y -= fract(q3.w) * 8.0 * t * smoothstep(0.35, 1.3, q0.w);
    }
    if (part > 5.5 && part < 6.5) p = sway(p, aPivot, q1.z * w);
    if (part > 6.5 && part < 8.5) {
      float side = part > 7.5 ? -1.0 : 1.0;
      if (w > 0.01) {
        vec3 d = (p - aPivot) * q2.x;
        float a = q2.y * w;
        p = aPivot + vec3(d.x, d.y * cos(a) + abs(d.z) * sin(a), d.z * cos(a));
      }
    }
    p.y -= drop * (lie + sit * rear);
    p.y += q0.z * abs(q0.y) * 0.018 * sin(12.566 * q0.x);
  }
  // nothing that lies hangs into the ground
  if (lie + sit > 0.01) p.y = max(p.y, 0.012);
  transformed = p;
}
`;

const NOISE = /* glsl */ `
float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 aHash2(vec2 p) { return vec2(aHash(p), aHash(p + 17.3)); }
float aNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(aHash(i), aHash(i + vec2(1.0, 0.0)), f.x), mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
/** Nearest and second nearest of scattered points. */
vec3 aCells(vec2 p) {
  vec2 i = floor(p);
  vec3 best = vec3(9.0, 9.0, 0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(float(x), float(y));
    vec2 q = c + 0.15 + 0.7 * aHash2(c);
    float d = distance(p, q);
    if (d < best.x) best = vec3(d, best.x, aHash(c + 5.0));
    else if (d < best.y) best.y = d;
  }
  return best;
}
`;

const COAT_GLSL = /* glsl */ `
{
  vec3 ac = vAc.rgb * vAc.rgb;
  float worn = vAc.a;
  int kind = int(vFrame.w);
  float size = max(vCoat.w, 0.004);
  // round the body: along it, and up over its side
  vec2 p = vec2(vRest.x, vRest.y + abs(vRest.z) * 0.6) / size;
  float far = max(fwidth(p.x), fwidth(p.y));
  float seen = 1.0 - smoothstep(0.35, 1.1, far);
  float mark = 0.0;
  float grain = aNoise(vRest.xy * 60.0 / max(vFrame.z, 0.15) * vec2(0.3, 0.8)) - 0.5;
  bool belly = vRestN.y < -0.35;
  if (worn > 0.5) {
    if (kind == 1) {
      // upright stripes on the trunk and the neck, level ones on the legs
      bool leg = vPart > 0.5 && vPart < 4.5 && vRest.y < vFrame.z * 0.95;
      float a = leg ? vRest.y * 1.15 : vRest.x + 0.25 * vRest.y + 0.012 * sin(vRest.y * 9.0);
      float s = sin(a / size * 3.14159 + 1.2 * (aNoise(p * 0.22) - 0.5));
      mark = smoothstep(-0.15, 0.15, s) * (belly ? 0.0 : 1.0);
      mark = mix(0.45 * (belly ? 0.0 : 1.0), mark, seen);
    } else if (kind == 2) {
      vec3 c = aCells(p * vec2(1.0, 0.9));
      mark = smoothstep(0.05, 0.13, c.y - c.x) * step(vFrame.z * 0.48, vRest.y);
      mark *= belly ? 0.35 : 1.0;
    } else if (kind == 3) {
      float a = vRest.x / size + 1.1 * (aNoise(p * vec2(0.35, 0.6)) - 0.5) * 2.0;
      float s = sin(a * 3.14159);
      float broken = aNoise(vec2(floor(a) * 3.7, p.y * 0.5));
      mark = smoothstep(0.55, 0.8, s) * smoothstep(0.25, 0.42, broken) * (belly ? 0.5 : 1.0);
      mark = mix(0.24, mark, seen);
    } else if (kind == 4) {
      vec3 c = aCells(p);
      mark = 1.0 - smoothstep(0.24, 0.33, c.x);
      mark = mix(0.22, mark, seen);
    } else if (kind == 5) {
      vec3 c = aCells(p);
      float ring = smoothstep(0.17, 0.25, c.x) * (1.0 - smoothstep(0.36, 0.44, c.x));
      bool edge = vPart > 0.5 || vRest.y < vFrame.z * 1.1;
      mark = edge ? 1.0 - smoothstep(0.24, 0.32, c.x) : ring * (0.45 + 0.55 * step(0.35, aNoise(p * 3.0)));
      ac = mix(ac, ac * 0.82, edge ? 0.0 : 1.0 - smoothstep(0.2, 0.3, c.x));
      mark = mix(0.3, mark, seen);
    } else if (kind == 6) {
      float s = abs(fract(vRest.x / size) - 0.5);
      mark = vPart < 0.5 && !belly ? 1.0 - smoothstep(0.045, 0.085, s + 0.03 * (aNoise(p * 2.0) - 0.5)) : 0.0;
      mark = mix(0.12 * float(vPart < 0.5), mark, seen);
    } else if (kind == 7) {
      if (vPart > 5.5 && vPart < 6.5) mark = smoothstep(-0.12, 0.12, sin(vRest.x / size * 3.14159));
    } else if (kind == 8) {
      vec3 c = aCells(p);
      if (vPart < 0.5) {
        mark = 1.0 - smoothstep(0.02, 0.12, c.y - c.x);
        ac *= 0.85 + 0.3 * smoothstep(0.1, 0.5, c.x);
      }
    } else if (kind == 9) {
      vec3 c = aCells(p * 1.6);
      mark = (1.0 - smoothstep(0.02, 0.1, c.y - c.x)) * 0.7 * seen + 0.4 * step(0.62, aNoise(p * 0.35)) * seen;
    } else if (kind == 10) {
      vec2 g = vec2(p.x, p.y * 1.4);
      g.x += 0.5 * mod(floor(g.y), 2.0);
      vec2 h = fract(g) - vec2(0.5, 0.0);
      mark = 0.6 * smoothstep(0.34, 0.5, length(h * vec2(1.0, 0.8))) * seen + 0.25 * (1.0 - seen);
    } else if (kind == 11) {
      // a saddle over the back and the flanks
      float a = smoothstep(vFrame.y - size * 0.6, vFrame.y - size * 0.45, vRest.x) * (1.0 - smoothstep(vFrame.x - size * 0.7, vFrame.x - size * 0.5, vRest.x));
      mark = vPart < 0.5 ? a * smoothstep(vFrame.z * 0.95, vFrame.z * 1.15, vRest.y) : 0.0;
    } else if (kind == 12) {
      mark = smoothstep(0.52, 0.57, aNoise(p + 3.7));
    } else if (kind == 13) {
      float c = aNoise(p * 2.5) * aNoise(p * vec2(6.0, 9.0));
      mark = 0.45 * smoothstep(0.2, 0.5, c);
    } else if (kind == 14) {
      vec3 c = aCells(p);
      ac *= 0.86 + 0.3 * smoothstep(0.55, 0.0, c.x) * seen;
      mark = 0.35 * smoothstep(0.35, 0.65, c.x);
    } else if (kind == 15) {
      // a dark line between flank and belly
      float y = vRest.y - vFrame.z * 1.12;
      mark = vPart < 0.5 ? 1.0 - smoothstep(0.02 * vFrame.z, 0.09 * vFrame.z, abs(y)) : 0.0;
    } else {
      mark = 0.28 * smoothstep(0.3, 0.8, aNoise(p * vec2(0.8, 1.9)));
    }
  }
  ac = mix(ac, vCoat.rgb, clamp(mark, 0.0, 1.0));
  ac *= 1.0 + 0.16 * grain * (1.0 - smoothstep(0.0, 0.02, fwidth(vRest.x)));
  // darker under it, where no sky is seen
  ac *= 0.72 + 0.28 * smoothstep(-0.9, 0.15, vRestN.y);
  diffuseColor.rgb = ac;
}
`;

export function animalMaterial(poses: Poses): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  m.defines = { MAX_OUTAGES };
  m.onBeforeCompile = (s) => {
    lampLit(s, 'diffuseColor.rgb * 0.22'); // (as look.ts)
    s.uniforms.uPose = { value: poses.texture };
    s.uniforms.uNight = shared.uNight;
    s.uniforms.uXray = XRAY;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`)
      .replace('vLampP = (modelMatrix * vec4(', 'vLampP = (modelMatrix * batchingMatrix * vec4(');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec4 vAc;\nvarying vec3 vRest;\nvarying vec3 vRestN;\nvarying float vPart;\nflat varying float vFadeA;\nflat varying vec4 vCoat;\nflat varying vec4 vFrame;\n${XRAY_DECL}\n${NOISE}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\n${XRAY_DISCARD}\nif (vFadeA < 0.999) { float zn = ${FADE_NOISE_GLSL}; if (vFadeA >= 0.0 ? zn >= vFadeA : zn < -vFadeA - 1.0) discard; }`,
      )
      .replace('#include <map_fragment>', COAT_GLSL);
  };
  m.customProgramCacheKey = () => 'zoo-animal-v2';
  return m;
}
