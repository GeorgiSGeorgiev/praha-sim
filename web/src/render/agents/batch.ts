// One instanced mesh of agents with per-instance colour, dither range (blend.ts) and part mask.
// Geometries from geo-builder.ts carry per-vertex fixed colours (glass, tyres, lights, skin) and
// optional parts (cab ends, a taxi sign, accessories) that only show where the instance mask has their
// bit. People batches also pose (walk, sit, photo) and get a second colour for the trousers.
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from '../fade';
import { shared } from '../materials';
import { PORTAL_A, PORTAL_B, PORTAL_DECL, PORTAL_N } from '../tiles/portal-mask';
import type { KindLook } from '../../sim/kinds';

/** Instance mask bit: lamps stay dark at night (a parked car, user 2026-12-09). */
export const LIGHTS_OFF = 1 << 12;
/** Instance mask bits: the left or right turn signal flashes (traffic/blink.ts, FLAG_BLINK_L/R). */
export const BLINK_L = 1 << 13;
/** Instance mask bits: crumpled in front or at the back (traffic/impact.ts, FLAG_WRECK). */
export const DENT_F = 1 << 15;
export const DENT_R = 1 << 16;
export const BLINK_R = 1 << 14;
/** Seconds, for the turn signals' flashing (set once a frame by the agent layer). */
export const BLINK_CLOCK = { value: 0 };

/**
 * Agents entering a tunnel vanish into its mouth front first (user 2026-12-09: "fading from the front
 * towards the back as the vehicle enters the darkness"): a fragment inside the tube of one of the
 * nearest portals (tiles/portal-mask.ts, the same boxes the ground shader opens) and below its crown
 * is dropped. Underground agents near a mouth are drawn too (agent-layer.ts), so a vehicle coming
 * out appears rear last instead of popping in.
 */
/** Depth into a mouth that is clipped (m): beyond it an agent is underground and hidden anyway. */
export const MOUTH_CLIP_M = 40;
/** Vertex: vMouth = 1 for an instance standing near a portal's mouth (only those clip per fragment). */
const MOUTH_NEAR = /* glsl */ `
vMouth = 0.0;
#ifdef USE_INSTANCING
vec2 agentO = (modelMatrix * instanceMatrix[3]).xz;
for (int i = 0; i < ${PORTAL_N}; i++) {
  vec4 pa = uPortA[i];
  vec4 pb = uPortB[i];
  if (pb.w <= 0.0) continue;
  vec2 pr = agentO - pa.xy;
  float pAlong = dot(pr, pa.zw);
  if (pAlong > -30.0 && pAlong < ${MOUTH_CLIP_M.toFixed(1)} + 30.0 && abs(pr.y * pa.z - pr.x * pa.w) < pb.z + 30.0) vMouth = 1.0;
}
#endif
`;
const MOUTH_CLIP = /* glsl */ `
if (vMouth > 0.5) for (int i = 0; i < ${PORTAL_N}; i++) {
  vec4 pa = uPortA[i];
  vec4 pb = uPortB[i];
  if (pb.w <= 0.0) continue;
  vec2 pr = vAgentWp.xz - pa.xy;
  float pAlong = dot(pr, pa.zw);
  float pSide = abs(pr.y * pa.z - pr.x * pa.w);
  if (pAlong > 0.0 && pAlong < ${MOUTH_CLIP_M.toFixed(1)} && pSide < pb.z + 0.5 && vAgentWp.y < pb.y + 0.3 && vAgentWp.y > pb.x - 2.0) discard;
}
`;

export const RANGE_DECL = /* glsl */ `
varying vec2 vRange;
bool rangeDiscard() {
  if (vRange.x <= 0.0 && vRange.y >= 0.999) return false;
  float n = ${FADE_NOISE_GLSL};
  return n < vRange.x || n >= vRange.y;
}
`;

/** Person pose in unit model space (x forward, y up 0–1, z right): see person-shape.ts. */
const POSE_VERTEX = /* glsl */ `
float part = aPart;
float pose = aPose.x;
bool leg = part > 0.5 && part < 2.5;
bool arm = part > 2.5 && part < 4.5;
if (pose < 0.5) {
  float sw = sin(uTime * aPose.w + aPose.y);
  if (leg) transformed.x += sw * (part < 1.5 ? 1.0 : -1.0) * (0.477 - transformed.y) * 0.9;
  if (arm) transformed.x -= sw * (part < 3.5 ? 1.0 : -1.0) * (0.81 - transformed.y) * 0.8;
} else if (pose > 1.5 && pose < 2.5) {
  // sitting: thighs forward at seat height, the body lowered
  if (leg) {
    float t = clamp((0.477 - transformed.y) / 0.477, 0.0, 1.0);
    transformed.x += t * 1.2;
    transformed.y = 0.26 + (1.0 - t) * 0.2 - t * 0.02;
  } else if (part < 6.0) transformed.y -= 0.21;
} else if (pose > 2.5 && pose < 3.5 && arm) {
  // taking a photo: forearms up in front of the face
  transformed.y = 0.74 + (transformed.y - 0.48) * 0.25;
  transformed.x += 0.75;
  transformed.z *= 0.6;
} else if (pose > 3.5 && pose < 4.5) {
  // braced on a hose nozzle: one leg forward, both hands on it before the belly, giving with its push
  float sway = sin(uTime * aPose.w + aPose.y) + 0.5 * sin(uTime * aPose.w * 2.3 + aPose.y * 3.0);
  if (leg) transformed.x += (part < 1.5 ? -0.75 : 0.65) * (0.477 - transformed.y);
  else {
    if (arm) {
      float d = max(0.81 - transformed.y, 0.0);
      transformed.x += d * 2.1;
      transformed.y += d * 0.6;
      transformed.z *= 1.0 - d * 1.5;
    }
    transformed.x += (transformed.y - 0.477) * (0.28 + 0.05 * sway);
    transformed.z += (transformed.y - 0.477) * 0.04 * sway;
  }
} else if (pose > 5.5 && pose < 6.5) {
  // running: long strides, the lower leg kicked up behind, arms bent and swinging, both feet off the ground
  float ph = uTime * aPose.w + aPose.y;
  float sw = sin(ph);
  if (leg) {
    float sd = part < 1.5 ? 1.0 : -1.0;
    float d = max(0.477 - transformed.y, 0.0);
    float knee = max(d - 0.22, 0.0);
    float kick = max(-cos(ph) * sd, 0.0);
    transformed.x += sw * sd * d * 1.7 - knee * kick * 2.4;
    transformed.y += knee * kick * 0.75;
  } else if (arm) {
    float sd = part < 3.5 ? 1.0 : -1.0;
    float d = max(0.81 - transformed.y, 0.0);
    float fore = max(d - 0.17, 0.0);
    transformed.x += -sw * sd * d * 1.3 + fore * 3.4;
    transformed.y += fore * 1.1;
  }
  transformed.x += max(transformed.y - 0.477, 0.0) * 0.35;
  transformed.y += 0.03 * abs(cos(ph));
} else if (pose > 6.5 && pose < 7.5) {
  // cheering: both arms up, waving, a hop now and then
  float ph = uTime * aPose.w + aPose.y;
  if (arm) {
    float d = max(0.81 - transformed.y, 0.0);
    float sd = part < 3.5 ? -1.0 : 1.0;
    transformed.y += d * (1.75 + 0.15 * sin(ph));
    transformed.z += sd * d * (0.35 + 0.3 * sin(ph + aPose.y));
  }
  transformed.y += 0.045 * max(sin(ph * 0.5), 0.0) * step(0.4, sin(uTime * 0.31 + aPose.y * 7.0));
} else if (pose > 7.5) {
  // holding something up in the right hand (fx/crowd-layer.ts: a flag, a sign)
  if (part > 3.5 && part < 4.5) transformed.y += max(0.81 - transformed.y, 0.0) * 1.9;
  if (part > 2.5 && part < 3.5) transformed.x += sin(uTime * 0.7 + aPose.y) * max(0.81 - transformed.y, 0.0) * 0.25;
} else if (pose > 4.5) {
  // at work: bent over, straightening up between the strokes, the arms going down and up
  float k = 0.5 + 0.5 * sin(uTime * aPose.w + aPose.y);
  if (leg) transformed.x += (part < 1.5 ? -0.35 : 0.35) * (0.477 - transformed.y);
  else {
    if (arm) {
      float d = max(0.81 - transformed.y, 0.0);
      transformed.x += d * (1.1 + 0.9 * k);
      transformed.y += d * 0.35 * k;
      transformed.z *= 1.0 - d * 0.9;
    }
    float b = transformed.y - 0.477;
    float bend = 0.35 + 0.75 * (1.0 - k);
    transformed.x += b * bend * 2.2;
    transformed.y -= b * bend * 0.35;
  }
}
// trousers (vertex shade 0.6, no fixed colour) take the second colour
vCol2 = color.r < 0.65 && aFixed.w < 0.5 ? aCol2 : vec3(-1.0);
`;

/**
 * A crumpled end: pushed in, more on one side, the bonnet or boot lid buckled up and the bumper down. (The
 * shapes are one unit long, wide and high.)
 */
const DENT_VERTEX = /* glsl */ `
int dentBits = int(aMask + 0.5) & ${DENT_F | DENT_R};
if (dentBits != 0) {
  float end = dentBits == ${DENT_F} ? 1.0 : -1.0;
  float in0 = smoothstep(0.24, 0.5, transformed.x * end);
  float rough = 0.5 + 0.5 * sin(transformed.z * 23.0 + transformed.y * 17.0);
  transformed.x -= end * in0 * (0.055 + 0.05 * (transformed.z + 0.5) + 0.03 * rough);
  transformed.y += in0 * (transformed.y > 0.38 ? 0.05 + 0.07 * rough : -0.04) * step(transformed.y, 0.8);
  transformed.z *= 1.0 - 0.1 * in0;
}
`;

export interface BatchOptions {
  /** Drawn through the ground, see-through and tinted (underground vehicles in the x-ray view). */
  xray?: boolean;
  /** People: poses and the trousers colour. */
  poses?: boolean;
}

/** Fill the vertex attributes a plain geometry lacks (the old box shapes). */
function ensureAttrs(geo: THREE.BufferGeometry): void {
  const n = geo.getAttribute('position').count;
  if (!geo.getAttribute('aFixed'))
    geo.setAttribute('aFixed', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  if (!geo.getAttribute('aOpt')) geo.setAttribute('aOpt', new THREE.BufferAttribute(new Float32Array(n), 1));
  if (!geo.getAttribute('aPart'))
    geo.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n), 1));
}

export class ModelBatch {
  readonly mesh: THREE.InstancedMesh;
  private readonly range: THREE.InstancedBufferAttribute;
  private readonly mask: THREE.InstancedBufferAttribute;
  private readonly m: Float32Array;
  private readonly col: Float32Array;
  private readonly rng: Float32Array;
  private readonly msk: Float32Array;
  private readonly pose: THREE.InstancedBufferAttribute | null = null;
  private readonly pz: Float32Array | null = null;
  private readonly col2: THREE.InstancedBufferAttribute | null = null;
  private readonly c2: Float32Array | null = null;
  /** Seconds of agent time, for the walk cycle (people batches). */
  readonly uTime = { value: 0 };
  n = 0;

  constructor(capacity: number, name: string, geo: THREE.BufferGeometry, opts: BatchOptions = {}) {
    const { xray = false, poses = false } = opts;
    ensureAttrs(geo);
    this.range = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    this.range.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRange', this.range);
    this.mask = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.mask.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aMask', this.mask);
    if (poses) {
      this.pose = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      this.pose.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aPose', this.pose);
      this.pz = this.pose.array as Float32Array;
      this.col2 = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      this.col2.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aCol2', this.col2);
      this.c2 = this.col2.array as Float32Array;
    }
    const mat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      vertexColors: true,
      depthTest: true, // x-ray: seen through the ground screen (materials.ts XRAY), not through buildings
      depthWrite: !xray,
      transparent: xray,
      opacity: xray ? 0.85 : 1,
    });
    if (xray) mat.emissive.setHex(0x0d2233);
    mat.onBeforeCompile = (s) => {
      const pv = poses
        ? 'attribute vec4 aPose;\nattribute vec3 aCol2;\nuniform float uTime;\nvarying vec3 vCol2;'
        : '';
      if (poses) s.uniforms.uTime = this.uTime;
      s.uniforms.uNight = shared.uNight;
      s.uniforms.uBlinkT = BLINK_CLOCK;
      if (!xray) {
        s.uniforms.uPortA = PORTAL_A;
        s.uniforms.uPortB = PORTAL_B;
      }
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec2 aRange;
attribute vec4 aFixed;
attribute float aPart;
attribute float aOpt;
attribute float aMask;
varying vec2 vRange;
varying vec4 vFixed;
varying float vLit;
varying float vBlink;
${xray ? '' : `varying vec3 vAgentWp;\nvarying float vMouth;\n${PORTAL_DECL}`}
${pv}`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vRange = aRange;
vFixed = aFixed;
int opt = int(aOpt + 0.5);
vLit = (int(aMask + 0.5) & ${LIGHTS_OFF}) == 0 ? 1.0 : 0.0;
// a lamp on the side whose turn signal is on (+z is the right of travel)
vBlink = ((int(aMask + 0.5) & ${BLINK_L}) != 0 && position.z < 0.0) || ((int(aMask + 0.5) & ${BLINK_R}) != 0 && position.z > 0.0) ? 1.0 : 0.0;
if (opt != 0 && (int(aMask + 0.5) & opt) == 0) transformed = vec3(0.0);
${poses ? POSE_VERTEX : DENT_VERTEX}`,
        )
        .replace(
          '#include <project_vertex>',
          xray
            ? '#include <project_vertex>'
            : `#include <project_vertex>
vec4 agentW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
agentW = instanceMatrix * agentW;
#endif
vAgentWp = (modelMatrix * agentW).xyz;
${MOUTH_NEAR}`,
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\n${RANGE_DECL}\nvarying vec4 vFixed;\nvarying float vLit;\nvarying float vBlink;\nuniform float uNight;\nuniform float uBlinkT;${xray ? '' : `\nvarying vec3 vAgentWp;\nvarying float vMouth;\n${PORTAL_DECL}`}${poses ? '\nvarying vec3 vCol2;' : ''}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vFixed.rgb, min(vFixed.w, 1.0));
// turn signal: the lamps on that side flash amber at 1.5 Hz
float blinkOn = vBlink * step(1.5, vFixed.w) * step(0.5, fract(uBlinkT * 1.5));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.45, 0.02), blinkOn);
${poses ? 'if (vCol2.r >= 0.0) diffuseColor.rgb = vCol2;' : ''}
${xray ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.8, 1.0), 0.35);' : ''}`,
        )
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>\nif (rangeDiscard()) discard;\n${xray ? '' : MOUTH_CLIP}`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          // head and tail lamps (aFixed weight 2, geo-builder.ts lamp) light up at night (user, 2026-12-04)
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vFixed.rgb * step(1.5, vFixed.w) * uNight * vLit * 1.6 * (1.0 - blinkOn);\ntotalEmissiveRadiance += vec3(1.0, 0.45, 0.02) * blinkOn * (2.0 + uNight);',
        );
    };
    mat.customProgramCacheKey = () => `agent-${poses ? 'person' : 'model'}${xray ? '-xray' : ''}`;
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
    this.msk = this.mask.array as Float32Array;
    this.dyn = [this.range, 2, this.mask, 1];
    if (this.pose && this.col2) this.dyn.push(this.pose, 4, this.col2, 3);
  }

  /** Per-instance attributes updated each frame and their item sizes (flat pairs, no per-frame array). */
  private readonly dyn: (THREE.InstancedBufferAttribute | number)[];

  /**
   * Add an instance along heading h (atan2(dz, dx)) standing at (x, y, z), coloured colors[k], keeping
   * noise in [lo, hi), showing the optional parts in `mask`.
   */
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
    mask = 0,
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
    this.msk[this.n] = mask;
    this.n++;
  }

  /** Pose of the person just pushed: pose id, cycle offset, cycle rate, and the trousers colour. */
  setPose(pose: number, offset: number, rate: number, colors: Float32Array, k: number): void {
    const p = this.pz;
    const c2 = this.c2;
    if (!p || !c2) return;
    const o = (this.n - 1) * 4;
    p[o] = pose;
    p[o + 1] = offset;
    p[o + 2] = 0;
    p[o + 3] = rate;
    const c = (this.n - 1) * 3;
    c2[c] = colors[k * 3]!;
    c2[c + 1] = colors[k * 3 + 1]!;
    c2[c + 2] = colors[k * 3 + 2]!;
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
    const dyn = this.dyn;
    for (let i = 0; i < dyn.length; i += 2) {
      const a = dyn[i] as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * (dyn[i + 1] as number));
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
