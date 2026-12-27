// One instanced mesh of agents with per-instance colour, dither range (blend.ts) and part mask.
// Geometries from geo-builder.ts carry per-vertex fixed colours (glass, tyres, lights, skin) and
// optional parts (cab ends, a taxi sign, accessories) that only show where the instance mask has their
// bit. People batches also pose (walk, sit, photo) and get a second colour for the trousers.
import * as THREE from 'three';
import { LOOKS, lookOf } from '../../core/skin';
import { FADE_NOISE_GLSL } from '../fade';
import { shared } from '../materials';
import { PORTAL_A, PORTAL_B, PORTAL_DECL, PORTAL_N } from '../tiles/portal-mask';
import type { KindLook } from '../../sim/kinds';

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
/** People: the look (core/skin.ts LOOKS, 0–15) from this bit on. (All bits stay under 2^23: the mask is a float.) */
export const LOOK_SHIFT = 19;
/** Mask bits for the look of the person with this id. */
export const lookMask = (id: number, visitor: boolean, old = false): number =>
  lookOf(id, visitor, old) << LOOK_SHIFT;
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

/** Person pose in unit model space (x forward, y up 0–1, z right): see person-shape.ts. */
const POSE_VERTEX = /* glsl */ `
float part = aPart;
float pose = aPose.x;
bool leg = part > 0.5 && part < 2.5;
bool arm = part > 2.5 && part < 4.5;
// under an umbrella (umbrellas.ts) the right hand holds it before the chest
bool pushes = pose < 1.5 && aPose.z > 2.5 && arm; // both hands on a pram (companions.ts)
bool holds = pushes || (pose < 1.5 && aPose.z > 1.5 && aPose.z < 2.5 && part > 3.5 && part < 4.5);
if (pushes) {
  float d = max(0.81 - transformed.y, 0.0);
  transformed.x += d * 1.05;
  transformed.y += d * 0.32;
} else
if (holds) {
  float d = max(0.81 - transformed.y, 0.0);
  transformed.x += d * 1.3;
  transformed.y += d * 0.55;
  transformed.z -= d * 0.7;
}
if (pose < 1.01) {
  // 0 walking (aPose.y: where in a step, gait.ts) … 1 standing (aPose.w: each in their own time), and between
  float go = 1.0 - pose;
  float sw = sin(aPose.y) * go;
  if (leg) transformed.x += sw * (part < 1.5 ? 1.0 : -1.0) * (0.477 - transformed.y) * 0.9;
  if (arm && !holds) transformed.x -= sw * (part < 3.5 ? 1.0 : -1.0) * (0.81 - transformed.y) * 0.8;
  // standing: the weight goes from leg to leg, and now and then a hand comes up (a word, a sip)
  float ph = uTime * 0.8 + aPose.w;
  transformed.z += 0.035 * sin(ph) * transformed.y * pose;
  transformed.x += 0.02 * sin(ph * 0.63) * transformed.y * pose;
  if (part > 3.5 && part < 4.5 && !holds) {
    float d = max(0.81 - transformed.y, 0.0) * smoothstep(0.35, 0.85, sin(ph * 0.45 + aPose.w * 3.0));
    d *= pose * pose;
    transformed.x += d * 1.5;
    transformed.y += d * 0.7;
    transformed.z -= d * 0.45;
  }
} else if (pose > 8.5 && pose < 9.5) {
  // a dog (companions.ts; aPose.z: how far it walks): legs by pairs, a wagging tail, its nose down when it stops
  float ph = uTime * aPose.w + aPose.y;
  if (leg) transformed.x += sin(ph) * (part < 1.5 ? 1.0 : -1.0) * (0.47 - transformed.y) * 0.62 * aPose.z;
  else transformed.y += 0.025 * abs(sin(ph)) * aPose.z;
  if (part > 7.5) transformed.z += sin(uTime * 13.0 + aPose.y) * (-0.3 - transformed.x) * 2.2;
  if (part > 4.5 && part < 5.5) {
    float d = max(transformed.x - 0.24, 0.0);
    float nose = (1.0 - aPose.z) * smoothstep(-0.1, 0.5, sin(uTime * 0.5 + aPose.y * 1.7));
    transformed.y -= d * 2.1 * nose;
    transformed.z += (1.0 - nose) * (1.0 - aPose.z) * d * 0.9 * sin(uTime * 0.7 + aPose.y);
  }
} else if (pose > 7.5 && pose < 8.5) {
  // picking grapes: bent a little, both hands busy among the leaves
  float ph = uTime * 2.2 + aPose.y;
  if (arm) {
    float d = max(0.81 - transformed.y, 0.0);
    transformed.x += d * 1.7;
    transformed.y += d * (0.5 + 0.28 * sin(ph + part * 1.9));
    transformed.z += d * 0.3 * cos(ph * 0.7 + part);
  }
  if (part < 0.5 || part > 2.5) transformed.x += max(transformed.y - 0.477, 0.0) * 0.4;
} else if (pose > 1.5 && pose < 2.5) {
  // sitting: thighs forward at seat height, the body lowered
  if (leg) {
    float t = clamp((0.477 - transformed.y) / 0.477, 0.0, 1.0);
    transformed.x += t * 1.2;
    transformed.y = 0.26 + (1.0 - t) * 0.2 - t * 0.02;
  } else if (part < 6.0) transformed.y -= 0.21;
} else if (pose > 2.5 && pose < 3.5 && arm) {
  // taking a photo: both hands up before the face, the arms from the shoulders
  float d = max(0.81 - transformed.y, 0.0);
  transformed.x += d * 2.15;
  transformed.y += d * 0.8;
  transformed.z *= 1.0 - d * 1.15;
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
} else if (pose > 11.5) {
  // actors of a film scene (street/film-acts.ts): 12 aims, 13 fights, 14 goes down (aPose.z: how far), 15 points
  // with a straight arm (aPose.z: how high), 16 crouches behind something
  float d = max(0.81 - transformed.y, 0.0);
  if (pose < 12.5) {
    if (arm) {
      transformed.x += d * 3.4;
      transformed.y += d * 0.92;
      transformed.z *= 1.0 - d * 1.9;
    }
    if (leg) transformed.x += (part < 1.5 ? 0.45 : -0.45) * (0.477 - transformed.y);
  } else if (pose < 13.5) {
    float sd = part < 3.5 ? 1.0 : -1.0;
    float ph = uTime * aPose.w + aPose.y;
    float hit = max(sin(ph) * sd, 0.0);
    if (arm) {
      transformed.x += d * (1.6 + 2.0 * hit * hit);
      transformed.y += d * (1.15 - 0.25 * hit);
      transformed.z *= 1.0 - d * 1.2;
    }
    if (leg) transformed.x += (part < 1.5 ? 0.6 : -0.6) * (0.477 - transformed.y);
    transformed.x += (0.1 + 0.16 * sin(ph)) * transformed.y;
    transformed.z += 0.12 * sin(ph * 0.5) * transformed.y;
  } else if (pose < 14.5) {
    // over backwards round the heels, arms thrown out
    if (arm) transformed.z += (part < 3.5 ? -1.0 : 1.0) * d * 0.9 * aPose.z;
    float a = 1.5 * aPose.z;
    vec2 p = vec2(transformed.x * 0.45, transformed.y * 1.72);
    float ca = cos(a);
    float sa = sin(a);
    transformed.x = (p.x * ca - p.y * sa) / 0.45;
    transformed.y = max((p.x * sa + p.y * ca) + 0.13 * sa, 0.01) / 1.72;
  } else if (pose < 15.5) {
    if (part > 3.5 && part < 4.5) {
      transformed.x += d * (3.3 - 1.9 * aPose.z);
      transformed.y += d * (0.95 + 0.9 * aPose.z) + 0.02 * d * sin(uTime * 5.0 + aPose.y);
    }
    float ph = uTime * 0.8 + aPose.y;
    transformed.z += 0.03 * sin(ph) * transformed.y;
  } else {
    float low = 0.24;
    if (leg) {
      float t = clamp((0.477 - transformed.y) / 0.477, 0.0, 1.0);
      transformed.x += sin(t * 3.14) * 0.62 + (part < 1.5 ? 0.25 : -0.3) * t;
      transformed.y = (1.0 - t) * (0.477 - low) + transformed.y * 0.0 + 0.02;
    } else {
      transformed.x += max(transformed.y - 0.477, 0.0) * 0.6;
      transformed.y -= low;
    }
  }
} else if (pose > 10.5) {
  // playing the guitar: the left hand on the neck, the right one strumming, a foot tapping
  float d = clamp((0.81 - transformed.y) / 0.38, 0.0, 1.0);
  float ph = uTime * 5.5 + aPose.y;
  if (part > 2.5 && part < 3.5)
    transformed += vec3(d * 0.5, d * 0.27, -d * 0.35 * smoothstep(0.3, 1.0, d) + 0.35 * d * (1.0 - d));
  if (part > 3.5 && part < 4.5) transformed += vec3(d * 0.62, d * (0.17 + 0.035 * sin(ph)), -d * 0.42);
  if (part > 4.5 && part < 5.5) transformed.z += 0.02 * sin(ph * 0.25);
  if (part > 0.5 && part < 1.5) transformed.y += 0.012 * max(sin(ph * 0.5), 0.0) * step(transformed.y, 0.1);
} else if (pose > 8.5) {
  // on two wheels (riders.ts): 9 walks beside it, 10 rides; metres from the vehicle's middle at the ground
  float on = pose - 9.0;
  float st = aPose.z;
  float sd = part < 0.5 || part > 4.5 ? 0.0 : (part < 1.5 || (part > 2.5 && part < 3.5) ? 1.0 : -1.0);
  float sw = sin(aPose.y);
  vec3 p = vec3(transformed.x * 0.45, transformed.y * 1.72, transformed.z * 0.5);
  vec3 walk = p;
  if (leg) walk.x += sw * sd * (0.82 - p.y) * 0.45;
  // the right hand holds the bar, the left arm swings
  if (arm) {
    float a = clamp((1.4 - p.y) / 0.64, 0.0, 1.0);
    if (part > 3.5) walk = mix(p, vec3(0.42, 1.02, 0.28) + vec3(p.x, 0.0, p.z - 0.25), a);
    else walk.x -= sw * (1.4 - p.y) * 0.4;
  }
  walk.z -= 0.42;
  walk.x -= 0.1;
  vec2 hip = st < 0.5 ? vec2(-0.24, 0.93) : st < 1.5 ? vec2(-0.28, 0.84) : st < 2.5 ? vec2(-0.42, 0.84) : vec2(-0.1, 1.0);
  vec2 foot = st < 0.5 ? vec2(-0.08 + 0.17 * cos(aPose.y) * sd, 0.3 + 0.17 * sin(aPose.y) * sd)
    : st < 1.5 ? vec2(-0.12, 0.3) : st < 2.5 ? vec2(0.12, 0.34) : vec2(-0.1 + 0.13 * sd, 0.18);
  vec2 hand = st < 0.5 ? vec2(0.32, 1.03) : st < 1.5 ? vec2(0.38, 1.0) : st < 2.5 ? vec2(0.38, 1.07) : vec2(0.33, 1.1);
  float lean = st < 0.5 ? 0.42 : st < 1.5 ? 0.3 : st < 2.5 ? 0.08 : 0.04;
  vec3 ride = p;
  if (leg) {
    float d = clamp((0.82 - p.y) / 0.82, 0.0, 1.0);
    vec2 mid = 0.5 * (hip + foot);
    vec2 along = foot - hip;
    float len = max(length(along), 0.01);
    float bend = sqrt(max(0.1849 - 0.25 * len * len, 0.0));
    vec2 knee = mid + vec2(-along.y, along.x) / len * bend;
    vec2 q = d < 0.5 ? mix(hip, knee, d * 2.0) : mix(knee, foot, d * 2.0 - 1.0);
    ride.xy = q + vec2(p.x * 0.9, 0.0);
    ride.z = p.z * (st > 0.5 && st < 1.5 ? 1.5 : 1.0);
  } else {
    float up = p.y - 0.82;
    ride.x = p.x + hip.x + up * lean;
    ride.y = hip.y + up * (1.0 - 0.4 * lean * lean);
    if (part > 4.5) ride.y -= 0.02;
    if (arm) {
      float a = clamp((1.4 - p.y) / 0.64, 0.0, 1.0);
      vec3 sh = vec3(hip.x + 0.58 * lean, hip.y + 0.58 * (1.0 - 0.4 * lean * lean), -sd * 0.23);
      vec3 hd = vec3(hand, -sd * 0.25);
      vec3 el = mix(sh, hd, 0.5) - vec3(0.02, 0.09, sd * 0.05);
      vec3 q = a < 0.5 ? mix(sh, el, a * 2.0) : mix(el, hd, a * 2.0 - 1.0);
      ride = q + vec3(p.x * 0.9, 0.0, p.z + sd * 0.25);
    }
  }
  p = mix(walk, ride, on);
  transformed = vec3(p.x / 0.45, p.y / 1.72, p.z / 0.5);
} else if (pose > 7.5) {
  // holding something up in the right hand (fx/crowd-layer.ts: a flag, a sign)
  if (part > 3.5 && part < 4.5) transformed.y += max(0.81 - transformed.y, 0.0) * 1.9;
  if (part > 2.5 && part < 3.5) transformed.x += sin(uTime * 0.7 + aPose.y) * max(0.81 - transformed.y, 0.0) * 0.25;
  // (walking with it, aPose.y the step: a parade, street/kit.ts)
  if (leg && aPose.z > 0.5) transformed.x += sin(aPose.y) * (part < 1.5 ? 1.0 : -1.0) * (0.477 - transformed.y) * 0.9;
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
// (aPose.z beside a two-wheeler is its kind) after a drink: a slow lean from side to side while walking
if (pose < 1.5 && aPose.z > 0.5 && aPose.z < 1.5) {
  float lean = 0.13 * sin(uTime * 1.1 + aPose.w) + 0.05 * sin(uTime * 0.43 + aPose.w * 3.0);
  transformed.z += lean * transformed.y * transformed.y;
  transformed.x += 0.12 * transformed.y * transformed.y;
}
// trousers (vertex shade 0.6, no fixed colour) take the second colour
vCol2 = color.r < 0.65 && aFixed.w < 0.5 ? aCol2 : vec3(-1.0);
// skin and hair of this person's look
if (aFixed.w > 0.5 && color.r < 0.85) {
  int look = (int(aMask + 0.5) >> ${LOOK_SHIFT}) & 15;
  vFixed.rgb = color.r > 0.75 ? SKIN_OF[look] : HAIR_OF[look];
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

  constructor(
    readonly capacity: number,
    name: string,
    geo: THREE.BufferGeometry,
    opts: BatchOptions = {},
  ) {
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
        ? 'attribute vec4 aPose;\nattribute vec3 aCol2;\nuniform float uTime;\nvarying vec3 vCol2;\n' +
          `const vec3 SKIN_OF[16] = ${glColors(0)};\nconst vec3 HAIR_OF[16] = ${glColors(1)};`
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
varying float vDay;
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
          `#include <common>\n${RANGE_DECL}\nvarying vec4 vFixed;\nvarying float vLit;\nvarying float vDay;\nvarying float vBlink;\nuniform float uNight;\nuniform float uBlinkT;${xray ? '' : `\nvarying vec3 vAgentWp;\nvarying float vMouth;\n${PORTAL_DECL}`}${poses ? '\nvarying vec3 vCol2;' : ''}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vFixed.rgb * (vFixed.w > 1.5 ? mix(${UNLIT.toFixed(2)}, 1.0, vLit) : 1.0), min(vFixed.w, 1.0));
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
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vFixed.rgb * step(1.5, vFixed.w) * max(uNight, vDay) * vLit * 1.6 * (1.0 - blinkOn);\ntotalEmissiveRadiance += vec3(1.0, 0.45, 0.02) * blinkOn * (2.0 + uNight);\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.7, 0.4) * 0.3 * uNight;',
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
