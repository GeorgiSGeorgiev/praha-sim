// One instanced mesh of agents with per-instance colour, dither range (blend.ts) and part mask.
// Geometries from geo-builder.ts carry per-vertex fixed colours (glass, tyres, lights, skin) and
// optional parts (cab ends, a taxi sign, accessories) that only show where the instance mask has their
// bit. People batches also pose (walk, sit, photo) and get a second colour for the trousers.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { LOOKS } from '../../core/skin';
import { FADE_NOISE_GLSL } from '../fade';
import { MOVES_GLSL } from '../moves';
import { shared } from '../materials';
import { PORTAL_A, PORTAL_B, PORTAL_DECL, PORTAL_N } from '../tiles/portal-mask';
import type { KindLook } from '../../sim/kinds';
import { POSE_FUNCTIONS, POSE_VERTEX } from './person-pose';
import { RIG_TEX } from './rig-table';

/**
 * Instance mask bit: the lamps are off, dark glass by day and by night (a parked car, user 2026-12-09 and 2026-12-26:
 * unlit lamps kept their bright white and red, and looked lit).
 */
export const LIGHTS_OFF = 1 << 12;
/** Instance mask bit: the lamps shine by day too, as the law asks of whoever drives (Czech road rules, § 32). */
export const LIGHTS_DAY = 1 << 17;
/** An unlit lamp keeps this share of its colour; a lit one shines this much by day (of its light at night). */
const UNLIT = 0.16;
const BY_DAY = 0.6;
/** Instance mask bits: the left or right turn signal flashes (traffic/blink.ts, FLAG_BLINK_L/R). */
export const BLINK_L = 1 << 13;
/** Instance mask bits: crumpled in front or at the back (traffic/impact.ts, FLAG_WRECK). */
export const DENT_F = 1 << 15;
export const DENT_R = 1 << 16;
export const BLINK_R = 1 << 14;
/** Hit from the right (+z) or the left; its panes crazed and partly gone; which of four ways it is bent (user 2026-12-27:
 * wrecks that differ). */
export const DENT_RIGHT = 1 << 18;
export const DENT_LEFT = 1 << 19;
export const SHATTER = 1 << 20;
export const BENT = (k: number): number => (k & 3) << 21;
const glColors = (k: 0 | 1): string =>
  `vec3[16](${LOOKS.map((l) => {
    const c = new THREE.Color(l[k]);
    return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
  }).join(', ')})`;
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
int sideBits = int(aMask + 0.5) & ${DENT_RIGHT | DENT_LEFT};
float bentK = float((int(aMask + 0.5) >> 21) & 3);
if (sideBits != 0) {
  // the doors pushed in between the axles, deepest low down; the roof edge comes along a little
  float sd = sideBits == ${DENT_RIGHT} ? 1.0 : -1.0;
  float at = 0.06 - 0.09 * bentK;
  float in1 = smoothstep(0.1, 0.5, transformed.z * sd) * exp(-pow((transformed.x - at) / 0.17, 2.0));
  float fold = 0.5 + 0.5 * sin(transformed.x * 61.0 + transformed.y * 19.0 + bentK * 2.1);
  transformed.z -= sd * in1 * (0.15 + 0.06 * fold) * (1.0 - 0.55 * smoothstep(0.5, 1.0, transformed.y));
  transformed.x += in1 * 0.02 * sin(transformed.y * 31.0 + bentK);
}
vWreck = (int(aMask + 0.5) & ${SHATTER}) != 0 ? vec4(position, 1.0 + bentK) : vec4(0.0);
`;

/** Panes full of cracks, some of their pieces out: dark holes, pale lines. */
const SHATTERED = /* glsl */ `
if (vWreck.w > 0.5 && vFixed.w > 0.5 && vFixed.w < 1.5 && vWreck.y > 0.56) {
  vec2 q = vec2(vWreck.x * 64.0 + vWreck.y * 9.0, vWreck.y * 24.0 + vWreck.z * 25.0) + vWreck.w * 3.7;
  vec2 c = floor(q);
  float best = 9.0;
  float next = 9.0;
  float who = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 o = c + vec2(float(i), float(j));
    vec2 r = fract(sin(vec2(dot(o, vec2(12.99, 78.23)), dot(o, vec2(39.35, 11.13)))) * 43758.5);
    float d = distance(q, o + r);
    if (d < best) { next = best; best = d; who = r.x; } else if (d < next) next = d;
  }
  diffuseColor.rgb = who < 0.42 ? vec3(0.006) : mix(diffuseColor.rgb + 0.05, vec3(0.62, 0.7, 0.72), smoothstep(0.07, 0.0, next - best));
}
`;

export interface BatchOptions {
  /** Drawn through the ground, see-through and tinted (underground vehicles in the x-ray view). */
  xray?: boolean;
  /** People: poses and the trousers colour. */
  poses?: boolean;
  /** Never moves (stalls, signals): the picture is steadier so (render/moves.ts). */
  still?: boolean;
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
  uTime = { value: 0 };
  n = 0;

  constructor(
    readonly capacity: number,
    name: string,
    shape: THREE.BufferGeometry,
    opts: BatchOptions = {},
  ) {
    const { xray = false, poses = false, still = false } = opts;
    ensureAttrs(shape);
    // (people are many, and their joints cost: the corners a flat panel shares are posed once)
    const geo = poses && !shape.index ? mergeVertices(shape) : shape;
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
        ? 'attribute vec4 aPose;\nattribute vec3 aCol2;\nuniform float uTime;\nuniform highp sampler2D uRig;\nvarying vec3 vCol2;\n' +
          `const vec3 SKIN_OF[16] = ${glColors(0)};\nconst vec3 HAIR_OF[16] = ${glColors(1)};\n${POSE_FUNCTIONS}`
        : '';
      if (poses) {
        s.uniforms.uTime = this.uTime;
        s.uniforms.uRig = RIG_TEX;
      }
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
varying float vDay;
varying float vBlink;
${poses ? '' : 'varying vec4 vWreck;'}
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
vDay = (int(aMask + 0.5) & ${LIGHTS_DAY}) != 0 ? ${BY_DAY.toFixed(2)} : 0.0;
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
          `#include <common>\n${RANGE_DECL}\nvarying vec4 vFixed;\nvarying float vLit;\nvarying float vDay;\nvarying float vBlink;\nuniform float uNight;\nuniform float uBlinkT;${xray ? '' : `\nvarying vec3 vAgentWp;\nvarying float vMouth;\n${PORTAL_DECL}`}${poses ? '\nvarying vec3 vCol2;' : '\nvarying vec4 vWreck;'}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vFixed.rgb * (vFixed.w > 1.5 ? mix(${UNLIT.toFixed(2)}, 1.0, vLit) : 1.0), min(vFixed.w, 1.0));
// turn signal: the lamps on that side flash amber at 1.5 Hz
float blinkOn = vBlink * step(1.5, vFixed.w) * step(0.5, fract(uBlinkT * 1.5));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.45, 0.02), blinkOn);
${poses ? 'if (vCol2.r >= 0.0) diffuseColor.rgb = vCol2;' : SHATTERED}
${xray ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.8, 1.0), 0.35);' : ''}`,
        )
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>\nif (rangeDiscard()) discard;\n${xray ? '' : MOUTH_CLIP}`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          // head and tail lamps (aFixed weight 2, geo-builder.ts lamp) light up at night (user, 2026-12-04)
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vFixed.rgb * step(1.5, vFixed.w) * max(uNight, vDay) * vLit * 1.6 * (1.0 - blinkOn);\ntotalEmissiveRadiance += vec3(1.0, 0.45, 0.02) * blinkOn * (2.0 + uNight);\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.7, 0.4) * 0.3 * uNight;',
        );
    };
    const compiled = mat.onBeforeCompile;
    if (!xray && !still)
      mat.onBeforeCompile = (s, r) => {
        compiled(s, r);
        s.fragmentShader = s.fragmentShader.replace(
          '#include <dithering_fragment>',
          // (a parked car stands still)
          `#include <dithering_fragment>\n${poses ? '' : 'if (vLit > 0.5) '}${MOVES_GLSL}`,
        );
      };
    mat.customProgramCacheKey = () =>
      `agent-${poses ? 'person' : 'model'}${xray ? '-xray' : still ? '-still' : ''}`;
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

  /** Tilts the instance just pushed: up in front, over to the right, and round (rad); each side keeps its length. */
  tiltLast(up: number, over: number): void {
    const e = (this.n - 1) * 16;
    const m = this.m;
    const [a, b, w] = [0, 4, 8].map((o) => Math.hypot(m[e + o]!, m[e + o + 1]!, m[e + o + 2]!)) as [number, number, number]; // prettier-ignore
    const [cu, su, co, so] = [Math.cos(up), Math.sin(up), Math.cos(over), Math.sin(over)];
    for (let k = 0; k < 3; k++) {
      const [x, y, z] = [m[e + k]! / a, m[e + 4 + k]! / b, m[e + 8 + k]! / w];
      const x1 = x * cu + y * su;
      const y1 = y * cu - x * su;
      m[e + k] = x1 * a;
      m[e + 4 + k] = (y1 * co + z * so) * b;
      m[e + 8 + k] = (z * co - y1 * so) * w;
    }
  }

  /** Turns the instance just pushed about its own axis across the way (a roller; as long as it is high). */
  turnLast(a: number): void {
    const e = (this.n - 1) * 16;
    const m = this.m;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    for (let k = 0; k < 3; k++) {
      const x = m[e + k]!;
      const y = m[e + 4 + k]!;
      m[e + k] = c * x + s * y;
      m[e + 4 + k] = c * y - s * x;
    }
  }

  /** The instance just pushed takes the pose of the last one of `o`. */
  samePose(o: ModelBatch): void {
    if (!this.pz || !o.pz || !this.c2 || !o.c2) return;
    const [i, k] = [this.n - 1, o.n - 1];
    for (let j = 0; j < 4; j++) this.pz[i * 4 + j] = o.pz[k * 4 + j]!;
    for (let j = 0; j < 3; j++) this.c2[i * 3 + j] = this.col[i * 3 + j]!;
  }

  /** Pose of the person just pushed: pose id, cycle offset, cycle rate, and the trousers colour. */
  setPose(pose: number, offset: number, rate: number, colors: Float32Array, k: number, style = 0): void {
    const p = this.pz;
    const c2 = this.c2;
    if (!p || !c2) return;
    const o = (this.n - 1) * 4;
    p[o] = pose;
    p[o + 1] = offset;
    p[o + 2] = style;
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
