// How a person moves: the joints of each pose, solved in the vertex shader in metres (x ahead, y up, z to the right, feet
// at the origin). Every leg has a hip, a knee and a foot that stands on the ground, every arm a shoulder, an elbow and a
// hand, so nothing comes off and nothing slides. Groups (aPart): 0 body, 1–2 left and right leg and between them the
// cloth over both, 3–4 arms, 5 head, 6 what the right hand holds, turned where it points, 7 what hangs from it, 9 from the
// left one (each built round GRIP: the fist closes there in every pose), 10 a phone between both hands, while one takes a
// photo; the dog's (companions.ts) 1, 2, 5 and 8.
// aPose: pose, phase, style, rate. Poses: 0 walking … 1 standing and all between, 2 sits, 3 takes a photo, 4 braced on a
// hose, 5 at work, 6 runs, 7 cheers, 8 holds something up, 9 … 10 beside and on two wheels (riders.ts), 11 plays the
// guitar, 12 aims, 13 fights, 14 goes down (style: how far), 15 points (style: how high), 16 crouches, 17 a dog,
// 18 picks grapes, 20 as worked out ahead (rig-table.ts), 19 a costume lying by itself: as it was built. Styles of 0 … 1: 1 after a drink, 2 holds something before the chest, 3 both hands on a pram,
// 4 something heavy in the right hand; of 3: 1 with a loudhailer in the right hand.
import { GRIP } from '../../core/acting/held';
import { COAT, DRESS, GOWN, LOOK_SHIFT, SKIRT, TIGHTS, WOMAN } from './wardrobe';

export const POSE_RUN = 6;
export const POSE_DOG = 17;
export const POSE_PICK = 18;
export const POSE_THING = 19;
/** A step: half of what a foot covers on the ground (m) at the usual pace, so a foot that stands does not slide. */
export const STEP_M = 0.31;
/** ... and so the phase (rad) for a metre walked. */
export const STRIDE = Math.PI / (2 * STEP_M);
/** The same of a runner. */
export const RUN_M = 0.42;

/** The hand with a dog's lead, and how far its fist is from there (companions.ts). */
export const LEAD_HAND = [0.14, 0.92, 0.26] as const;
const [BAGS, CASE, DOG] = [8, 16, 1]; // (person-shape.ts ACC_…)

/** Before main(): the joints. */
export const POSE_FUNCTIONS = /* glsl */ `
const float THIGH = 0.38;
const float HIP_Y = 0.84;
const float ANKLE_Y = 0.08;
const float LEG2 = 0.576; // (a stretched leg, squared)
struct Body { vec2 hip; float lean; vec3 footL; vec3 footR; float wide; };
// a point y high on a leg whose hip and foot (x, y, toe down) are given, x0 before its middle line; side: how far the
// foot is beside the hip. Thigh and shin are THIGH long whatever is asked: a foot too far away is not reached.
vec2 legAt(float y, float x0, vec2 hip, vec3 foot, float side) {
  if (y >= HIP_Y) return hip + vec2(x0, y - HIP_Y);
  vec2 way = foot.xy - hip;
  float len = max(length(way), 0.01);
  float far = sqrt(max(4.0 * THIGH * THIGH - side * side, 0.01));
  way *= min(1.0, far / len);
  len = min(len, far);
  foot.xy = hip + way;
  float bend = 0.5 * sqrt(max(far * far - len * len, 0.0));
  vec2 knee = 0.5 * (hip + foot.xy) + vec2(-way.y, way.x) / len * bend;
  if (y > 0.46) {
    vec2 d = normalize(knee - hip);
    return mix(hip, knee, (HIP_Y - y) / THIGH) + vec2(-d.y, d.x) * x0;
  }
  if (y > ANKLE_Y) {
    vec2 d = normalize(foot.xy - knee);
    return mix(knee, foot.xy, (0.46 - y) / (0.46 - ANKLE_Y)) + vec2(-d.y, d.x) * x0;
  }
  float c = cos(foot.z);
  float s = sin(foot.z);
  float dy = y - ANKLE_Y;
  return foot.xy + vec2(x0 * c + dy * s, dy * c - x0 * s);
}
// where a foot is while walking or running: along the ground, then through the air to the front
vec3 footAt(float ph, float step, float stand, float lift) {
  float u = fract(ph * 0.1591549);
  if (u < stand) {
    float t = u / stand;
    float toe = smoothstep(0.62, 1.0, t) * 0.55 * step / 0.31;
    return vec3(step * (1.0 - 2.0 * t), ANKLE_Y * cos(toe) + 0.15 * sin(toe), toe - 0.2 * (1.0 - smoothstep(0.0, 0.16, t)) * step / 0.31);
  }
  float t = (u - stand) / (1.0 - stand);
  float toe = (0.55 * (1.0 - smoothstep(0.0, 0.5, t)) - 0.2 * smoothstep(0.6, 1.0, t)) * step / 0.31;
  return vec3(-step + 2.0 * step * (t * t * (3.0 - 2.0 * t)), ANKLE_Y + 0.082 * (1.0 - smoothstep(0.0, 0.45, t)) * step / 0.31 + lift * sin(3.14159 * t), toe);
}
// a point of an arm: shoulder, hand, and the way its elbow points; o: across the arm, y: how high it is at rest
vec3 armAt(vec3 o, float y, vec3 sh, vec3 hand, vec3 hint) {
  vec3 way = hand - sh;
  float len = max(length(way), 0.02);
  vec3 dir = way / len;
  float far = min(len, 0.55);
  vec3 side = hint - dir * dot(hint, dir);
  vec3 el = sh + dir * far * 0.5 + normalize(side + vec3(0.0, 0.0, 1e-4)) * sqrt(max(0.0784 - 0.25 * far * far, 0.0));
  vec3 hd = sh + dir * far;
  vec3 a = y > 1.1 ? sh : el;
  vec3 b = y > 1.1 ? el : hd;
  float t = y > 1.1 ? (1.4 - y) / 0.3 : (1.1 - y) / 0.27;
  vec3 d = normalize(b - a);
  vec3 n = normalize(cross(vec3(0.0, 0.0, 1.0), d) + vec3(1e-4, 0.0, 0.0));
  return a + (b - a) * t + n * o.x + cross(d, n) * o.z;
}
vec2 turned(vec2 q, float a) { return vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a)); }
// (the same joints in TypeScript: core/acting/rig.ts)
vec3 onTrunk(vec3 q, vec4 r0, vec4 r1) {
  q.y -= HIP_Y;
  float a = r1.x * smoothstep(0.0, 0.42, q.y);
  q.xz = vec2(q.x * cos(a) - q.z * sin(a), q.x * sin(a) + q.z * cos(a));
  q.yz = vec2(q.y * cos(r1.y) - q.z * sin(r1.y), q.z * cos(r1.y) + q.y * sin(r1.y));
  q.xy = vec2(q.x * cos(r0.w) + q.y * sin(r0.w), q.y * cos(r0.w) - q.x * sin(r0.w));
  return q + r0.xyz;
}
`;

/** In main(), after the parts that do not show are gone: from the model's own box to the posed one. */
export const POSE_VERTEX = /* glsl */ `
int wears = int(aMask + 0.5);
bool lady = (wears & ${WOMAN}) != 0;
float part = aPart;
float pose = aPose.x;
if (pose > 16.5 && pose < 17.5) {
  // a dog (companions.ts; aPose.z: how far it walks): legs by pairs, a wagging tail, its nose down when it stops
  float ph = uTime * aPose.w + aPose.y;
  if (part > 0.5 && part < 2.5) transformed.x += sin(ph) * (part < 1.5 ? 1.0 : -1.0) * (0.47 - transformed.y) * 0.62 * aPose.z;
  else transformed.y += 0.025 * abs(sin(ph)) * aPose.z;
  if (part > 7.5) transformed.z += sin(uTime * 13.0 + aPose.y) * (-0.3 - transformed.x) * 2.2;
  if (part > 4.5 && part < 5.5) {
    float d = max(transformed.x - 0.24, 0.0);
    float nose = (1.0 - aPose.z) * smoothstep(-0.1, 0.5, sin(uTime * 0.5 + aPose.y * 1.7));
    transformed.y -= d * 2.1 * nose;
    transformed.z += (1.0 - nose) * (1.0 - aPose.z) * d * 0.9 * sin(uTime * 0.7 + aPose.y);
  }
} else if ((pose < 18.5 || pose > 19.5) && (opt == 0 || (wears & opt) != 0)) {
  vec3 p = vec3(transformed.x * 0.45, transformed.y * 1.72, transformed.z * 0.5);
  bool leg = part > 0.5 && part < 2.5;
  bool arm = part > 2.5 && part < 4.5;
  bool phone = part > 9.5;
  bool hangs = part > 6.5 && part < 9.5;
  bool tool = part > 5.5;
  float sd = part < 3.5 || (part > 8.5 && !phone) ? -1.0 : 1.0; // left, right
  float broad = 0.212;
  if (lady) {
    // narrower shoulders, a waist, wider hips
    broad = 0.183;
    float up = smoothstep(1.06, 1.34, p.y);
    if (arm) p.x *= 0.86;
    else if (part < 0.5) {
      float waist = 1.0 - smoothstep(0.0, 0.17, abs(p.y - 1.07));
      p.z *= (1.0 - 0.15 * up) * (1.0 - 0.17 * waist) * (1.0 + 0.07 * (1.0 - smoothstep(0.8, 1.0, p.y)));
      p.x *= 1.0 - 0.14 * waist;
      if (p.x > 0.0) p.x += 0.028 * (1.0 - smoothstep(0.0, 0.13, abs(p.y - 1.27)));
    } else if (leg && p.y < 0.5) p.x *= p.y < ${(0.1).toFixed(1)} ? 0.92 : 0.86;
  }
  // at rest
  float t = uTime * aPose.w + aPose.y;
  Body B = Body(vec2(0.0, HIP_Y), 0.0, vec3(0.0, ANKLE_Y, 0.0), vec3(0.0, ANKLE_Y, 0.0), 1.0);
  vec3 hand = vec3(0.03, 0.84, sd * (broad + 0.03));
  vec3 hint = vec3(-1.0, 0.0, 0.2 * sd);
  vec3 sway = vec3(0.0);
  float down = 0.0;
  float hop = 0.0;
  vec2 beside = vec2(0.0); // the foot beside the hip; all of them beside where they are
  bool right = sd > 0.0;
  bool rig = pose > 19.5;
  vec4 r0, r1, r6;
  float aimUp = 0.0;
  float aimTo = 0.0;
  if (rig) {
    // worked out ahead (core/acting): the row of rig-table.ts has it
    int row = int(aPose.y + 0.5);
    r0 = texelFetch(uRig, ivec2(0, row), 0);
    r1 = texelFetch(uRig, ivec2(1, row), 0);
    vec4 r2 = texelFetch(uRig, ivec2(2, row), 0);
    vec4 r3 = texelFetch(uRig, ivec2(3, row), 0);
    vec4 r4 = texelFetch(uRig, ivec2(4, row), 0);
    vec4 r5 = texelFetch(uRig, ivec2(5, row), 0);
    r6 = texelFetch(uRig, ivec2(6, row), 0);
    B.hip = r0.xy;
    B.footL = vec3(r4.xy, r4.w);
    B.footR = vec3(r5.xy, r5.w);
    hand = right ? r3.xyz : r2.xyz;
    hint = vec3(-0.45, mix(-1.0, -0.15, right ? r6.w : r6.z), mix(0.45, 1.0, right ? r6.w : r6.z) * sd);
    aimUp = r2.w;
    aimTo = r3.w;
    // the hips to the side over the feet, a foot to the side of its place
    if (leg) {
      float w = part - 1.0;
      float foot = mix(r4.z + 0.1, r5.z - 0.1, w);
      // (half of it at the knee: both bones lean alike)
      sway.z = mix(foot, r0.z, 0.5 * (clamp((p.y - ANKLE_Y) / 0.38, 0.0, 1.0) + clamp((p.y - 0.46) / 0.38, 0.0, 1.0)));
      beside.x = foot - r0.z;
    }
  } else if (pose < 1.01) {
    // 0 walking (aPose.y: where in a step, gait.ts) … 1 standing (aPose.w: each in their own time), and between
    float go = 1.0 - pose;
    B.footL = footAt(aPose.y, ${STEP_M} * go, 0.5, 0.05 * go);
    B.footR = footAt(aPose.y + 3.14159, ${STEP_M} * go, 0.5, 0.05 * go);
    B.hip.y -= go * (0.034 + 0.016 * cos(2.0 * aPose.y));
    B.lean = 0.03 * go;
    float sw = cos(aPose.y) * go;
    // (an arm with something heavy hangs, and swings little; the one with a lead is held out)
    bool heavy = (wears & ${BAGS}) != 0 || (right && ((wears & ${CASE}) != 0 || aPose.z > 3.5));
    float loose = heavy ? 0.25 : 1.0;
    hand += vec3(0.2 * sw * sd * loose + 0.05 * go, (heavy ? 0.0 : 0.035) * go, -0.02 * go * sd);
    if (right && (wears & ${DOG}) != 0) hand = vec3(${LEAD_HAND.join(', ')});
    // standing: the weight goes from leg to leg, and now and then a hand comes up (a word, a sip)
    float ph = uTime * 0.8 + aPose.w;
    sway = vec3(0.009 * sin(ph * 0.63), 0.0, 0.017 * sin(ph)) * pose;
    if (right && aPose.z < 0.5 && (wears & ${DOG | BAGS | CASE}) == 0) {
      float k = smoothstep(0.35, 0.85, sin(ph * 0.45 + aPose.w * 3.0)) * pose * pose;
      hand = mix(hand, vec3(0.27, 1.2, 0.13), k);
      hint = mix(hint, vec3(-0.5, -1.0, 0.4), k);
    }
    if (aPose.z > 0.5 && aPose.z < 1.5) {
      // after a drink: a slow lean from side to side
      float l = 0.13 * sin(uTime * 1.1 + aPose.w) + 0.05 * sin(uTime * 0.43 + aPose.w * 3.0);
      sway += vec3(0.055, 0.0, 0.5 * l) * p.y / 1.72;
    } else if (aPose.z > 2.5 && aPose.z < 3.5) {
      hand = vec3(0.28, 1.01, sd * 0.21);
      hint = vec3(-0.4, -1.0, 0.5 * sd);
    } else if (right && aPose.z > 1.5 && aPose.z < 2.5) {
      hand = vec3(0.21, 1.1, 0.15);
      hint = vec3(-0.5, -1.0, 0.5);
    }
  } else if (pose < 2.5) {
    // 1 standing … 2 sitting on a bench (aPose.z 5: on the ground, the knees up; 6: on a stair), and between
    float u = pose - 1.0;
    bool stair = aPose.z > 5.5;
    bool low = aPose.z > 4.5 && !stair;
    down = (low ? 0.69 : stair ? 0.5 : 0.36) * u;
    B.footL = B.footR = vec3((low ? 0.42 : stair ? 0.5 : 0.37) * u, ANKLE_Y, 0.0);
    B.footL.x += (low ? 0.12 : 0.03) * u;
    B.lean = 0.22 * sin(3.14159 * u) + (low ? -0.06 : 0.0) * u;
    hand = mix(hand, low || stair ? vec3(0.33, 1.12, sd * 0.16) : vec3(0.27, 0.99, sd * 0.13), u);
    hint = mix(hint, vec3(-1.0, 0.1, 0.8 * sd), u);
    // now and then the weight goes over, and the head turns to the street
    sway = vec3(0.012 * sin(uTime * 0.31 + aPose.y * 2.0), 0.0, 0.014 * sin(uTime * 0.23 + aPose.y)) * u * smoothstep(0.5, 1.1, p.y);
  } else if (pose < 3.5) {
    hand = vec3(0.3, 1.5, sd * 0.075);
    hint = vec3(-0.2, -1.0, 0.7 * sd);
    if (aPose.z > 0.5) hand = right ? vec3(0.2, 1.46, 0.07) : vec3(0.03, 0.84, -0.24);
  } else if (pose < 4.5) {
    // giving with the push of the water
    float s = sin(t) + 0.5 * sin(uTime * aPose.w * 2.3 + aPose.y * 3.0);
    B.footL.x = 0.24;
    B.footR.x = -0.2;
    down = 0.04;
    B.lean = 0.12 + 0.02 * s;
    sway.z = 0.015 * s;
    hand = vec3(0.33, 1.14, sd * 0.09);
    hint = vec3(-0.6, -1.0, 0.6 * sd);
  } else if (pose < 5.5) {
    // bent over, straightening up between the strokes, the arms going down and up
    float k = 0.5 + 0.5 * sin(t);
    B.footL.x = -0.13;
    B.footR.x = 0.13;
    down = 0.05;
    B.lean = 0.34 + 0.34 * (1.0 - k);
    hand = vec3(0.24 + 0.1 * k, 0.88 + 0.16 * k, sd * (right ? 0.12 : 0.05));
  } else if (pose < 6.5) {
    // (style: how far from a run, 1 stands)
    float go = 1.0 - aPose.z;
    B.footL = footAt(t, ${RUN_M} * go, 0.36, 0.2 * go);
    B.footR = footAt(t + 3.14159, ${RUN_M} * go, 0.36, 0.2 * go);
    B.lean = 0.16 * go;
    down = 0.05 * go;
    hop = 0.045 * abs(sin(t + 0.3)) * go;
    float sw = cos(t) * sd;
    float up = min(go * 1.5, 1.0);
    hand = mix(hand, vec3(0.16 + 0.2 * sw, 1.1 + 0.12 * sw, sd * 0.19), up);
    hint = mix(hint, vec3(-1.0, -0.5, 0.3 * sd), up);
  } else if (pose < 7.5) {
    // both arms up, waving, a hop now and then
    hand = vec3(0.06, 1.88 + 0.04 * sin(t), sd * (0.3 + 0.08 * sin(t + aPose.y)));
    hint = vec3(-0.3, 0.0, sd);
    hop = 0.08 * max(sin(t * 0.5), 0.0) * step(0.4, sin(uTime * 0.31 + aPose.y * 7.0));
  } else if (pose < 8.5) {
    if (aPose.z > 0.5) {
      // (walking with it, aPose.y the step: a parade, street/kit.ts)
      B.footL = footAt(aPose.y, ${STEP_M}, 0.5, 0.05);
      B.footR = footAt(aPose.y + 3.14159, ${STEP_M}, 0.5, 0.05);
      B.hip.y -= 0.045;
    }
    if (right) {
      hand = vec3(0.08, 1.86, 0.18);
      hint = vec3(0.3, 0.0, 1.0);
    } else hand.x += 0.06 * sin(uTime * 0.7 + aPose.y);
  } else if (pose < 10.5) {
    // on two wheels: 9 walks beside it, 10 rides; metres from the vehicle's middle at the ground
    float on = pose - 9.0;
    float st = aPose.z;
    vec2 hip = st < 0.5 ? vec2(-0.24, 0.93) : st < 1.5 ? vec2(-0.25, 0.84) : st < 2.5 ? vec2(-0.3, 0.84) : vec2(-0.1, 0.92);
    vec2 grip = st < 0.5 ? vec2(0.32, 1.03) : st < 1.5 ? vec2(0.38, 1.0) : st < 2.5 ? vec2(0.38, 1.07) : vec2(0.33, 1.1);
    float lean = st < 0.5 ? 0.42 : st < 1.5 ? 0.34 : st < 2.5 ? 0.26 : 0.08;
    vec3 fl = st < 0.5 ? vec3(-0.08 + 0.17 * cos(aPose.y), 0.3 + 0.17 * sin(aPose.y), 0.0)
      : st < 1.5 ? vec3(-0.12, 0.32, 0.0) : st < 2.5 ? vec3(0.06, 0.38, 0.0) : vec3(0.05, 0.22, 0.0);
    vec3 fr = st < 0.5 ? vec3(-0.08 - 0.17 * cos(aPose.y), 0.3 - 0.17 * sin(aPose.y), 0.0) : st > 2.5 ? vec3(-0.21, 0.22, 0.0) : fl;
    B.footL = mix(footAt(aPose.y, 0.24, 0.5, 0.05) - vec3(0.1, 0.0, 0.0), fl, on);
    B.footR = mix(footAt(aPose.y + 3.14159, 0.24, 0.5, 0.05) - vec3(0.1, 0.0, 0.0), fr, on);
    B.hip = mix(vec2(-0.1, HIP_Y - 0.03), hip, on);
    B.lean = lean * on;
    B.wide = mix(1.0, st > 0.5 && st < 2.5 ? 1.5 : 1.0, on);
    beside.y = -0.42 * (1.0 - on);
    // (the hand on the bar: seen from the body, which leans)
    float gy = grip.y - hip.y + HIP_Y;
    vec3 bar = vec3(grip.x - 0.045 - hip.x - (gy - HIP_Y) * lean, gy, sd * 0.25);
    vec3 side = right ? vec3(0.45, 1.0, 0.28) : vec3(0.03 - 0.1 * cos(aPose.y), 0.86, sd * 0.25);
    hand = mix(side, bar, on);
    hint = vec3(-0.3, -1.0, 0.6 * sd);
  } else if (pose < 11.5) {
    // the left hand on the neck, the right one strumming, a foot tapping
    hand = right ? vec3(0.27, 1.08 + 0.05 * sin(t * 1.0 + uTime * 5.5), 0.04) : vec3(0.24, 1.21, -0.4);
    hint = vec3(-0.3, -1.0, 0.5 * sd);
    B.footL.z = -0.18 * max(sin(uTime * 2.75 + aPose.y), 0.0);
  } else if (pose < 12.5) {
    // aims with both hands
    B.footL.x = 0.17;
    B.footR.x = -0.15;
    down = 0.03;
    B.lean = 0.06;
    hand = vec3(0.5, 1.37, sd * 0.03);
    hint = vec3(0.0, -1.0, 0.5 * sd);
  } else if (pose < 13.5) {
    float hit = max(sin(t) * -sd, 0.0);
    B.footL.x = 0.2;
    B.footR.x = -0.2;
    down = 0.05;
    B.lean = 0.12 + 0.06 * sin(t);
    sway.z = 0.05 * sin(t * 0.5) * p.y;
    hand = vec3(0.24 + 0.27 * hit * hit, 1.36, sd * (0.13 - 0.1 * hit));
    hint = vec3(-0.2, -1.0, 0.4 * sd);
  } else if (pose < 14.5) {
    // over backwards round the heels, the arms thrown out
    hand = mix(hand, vec3(-0.05, 1.3, sd * 0.68), aPose.z);
    B.footR.x = 0.14 * aPose.z;
  } else if (pose < 15.5) {
    // points with a straight arm (aPose.z: how high)
    if (right) {
      hand = vec3(0.54 - 0.28 * aPose.z, 1.3 + 0.52 * aPose.z + 0.01 * sin(uTime * 5.0 + aPose.y), 0.17);
      hint = vec3(0.0, -1.0, 0.2);
    }
    sway.z = 0.015 * sin(uTime * 0.8 + aPose.y);
  } else if (pose < 16.5) {
    // crouches behind something, the hands on the knee
    down = 0.4;
    B.footL = vec3(0.17, ANKLE_Y, 0.0);
    B.footR = vec3(-0.2, 0.16, 0.6);
    B.lean = 0.42;
    hand = vec3(0.3, 0.98, sd * 0.08);
    hint = vec3(-0.5, -0.5, 0.8 * sd);
  } else {
    // picks grapes: bent a little, both hands busy among the leaves
    float s = uTime * 2.2 + aPose.y;
    B.lean = 0.22;
    hand = vec3(0.36, 1.14 + 0.1 * sin(s + sd * 1.9), sd * (0.14 + 0.05 * cos(s * 0.7 + sd)));
    hint = vec3(-0.3, -1.0, 0.6 * sd);
  }
  B.hip.y -= down;
  // the hips come down as far as both feet need it
  if (!rig) {
    vec2 l = B.footL.xy - B.hip;
    vec2 r = B.footR.xy - B.hip;
    B.hip.y = min(B.hip.y, min(B.footL.y + sqrt(max(LEG2 - l.x * l.x, 0.0)), B.footR.y + sqrt(max(LEG2 - r.x * r.x, 0.0))));
  }
  if (leg) {
    // cloth between the legs goes with both; what hangs lower than a crouching knee lies on it
    float w = part - 1.0;
    vec2 q = w < 0.001 ? legAt(p.y, p.x, B.hip, B.footL, beside.x) : w > 0.999 ? legAt(p.y, p.x, B.hip, B.footR, beside.x)
      : mix(legAt(p.y, p.x, B.hip, B.footL, beside.x), legAt(p.y, p.x, B.hip, B.footR, beside.x), w);
    p.xy = q;
    p.z *= mix(B.wide, 1.0, clamp((p.y - 0.1) / 0.7, 0.0, 1.0));
    p.xz += sway.xz * (rig ? 1.0 : clamp(p.y / 0.84, 0.0, 1.0));
  } else if (rig) {
    if (arm) p = armAt(vec3(p.x, 0.0, p.z - sd * 0.225), p.y, onTrunk(vec3(0.0, 1.4, sd * broad), r0, r1), hand, hint);
    else if (tool) {
      vec3 q = p - vec3(${GRIP[0]}, ${GRIP[1]}, sd * ${GRIP[2]});
      if (hangs) q.xy = turned(q.xy, 0.35 * (B.footL.x - B.footR.x) * sd * 0.5);
      else {
        q.xy = turned(q.xy, aimUp);
        q.xz = vec2(q.x * cos(aimTo) - q.z * sin(aimTo), q.x * sin(aimTo) + q.z * cos(aimTo));
      }
      p = q + armAt(vec3(0.0), ${GRIP[1]}, onTrunk(vec3(0.0, 1.4, sd * broad), r0, r1), hand, hint);
    } else {
      if (part > 4.5 && part < 5.5) {
        vec2 q = vec2(p.x, p.y - 1.46);
        q = vec2(q.x * cos(r1.z) + q.y * sin(r1.z), q.y * cos(r1.z) - q.x * sin(r1.z));
        p = vec3(q.x * cos(r1.w) - p.z * sin(r1.w), q.y + 1.46, q.x * sin(r1.w) + p.z * cos(r1.w));
      }
      p = onTrunk(p, r0, r1);
    }
  } else {
    if (arm) p = armAt(vec3(p.x, 0.0, p.z - sd * 0.225), p.y, vec3(0.0, 1.4, sd * broad), hand, hint);
    float up = p.y - HIP_Y;
    if (tool) {
      // the fist, and what it holds round it (what hangs swings a little as one walks)
      vec3 fist = armAt(vec3(0.0), ${GRIP[1]}, vec3(0.0, 1.4, sd * broad), hand, hint);
      vec3 q = p - vec3(${GRIP[0]}, ${GRIP[1]}, sd * ${GRIP[2]});
      if (hangs) q.xy = turned(q.xy, 0.35 * (B.footL.x - B.footR.x) * sd * 0.5);
      if (phone) {
        // (between both hands, before the eyes; not there in any other pose)
        fist = vec3(0.35, 1.52, 0.0);
        q *= pose > 2.5 && pose < 3.5 && aPose.z < 0.5 ? 1.0 : 0.0;
      }
      up = fist.y - HIP_Y;
      p = q + fist;
    }
    p.x += up * B.lean + B.hip.x;
    p.y += B.hip.y - HIP_Y - 0.4 * abs(B.lean * B.lean * up);
    p += sway;
  }
  p.y += hop;
  p.z += beside.y;
  if (rig && r6.x != 0.0) {
    vec2 q = p.xy - r0.xy;
    p.xy = r0.xy + vec2(q.x * cos(r6.x) + q.y * sin(r6.x), q.y * cos(r6.x) - q.x * sin(r6.x));
  }
  if (pose > 13.5 && pose < 14.5) {
    float a = 1.5 * aPose.z;
    p.xy = vec2(p.x * cos(a) - p.y * sin(a), max(p.x * sin(a) + p.y * cos(a) + 0.13 * sin(a), 0.01));
  }
  transformed = vec3(p.x / 0.45, p.y / 1.72, p.z / 0.5);
}
// trousers (vertex shade 0.6, no fixed colour) take the second colour; a dress that of the top
vCol2 = color.r < 0.65 && aFixed.w < 0.5 ? aCol2 : vec3(-1.0);
// skin and hair of this person's look
int look = (wears >> ${LOOK_SHIFT}) & 15;
if (aFixed.w > 0.5 && aFixed.w < 1.5 && color.r < 0.85) vFixed.rgb = color.r > 0.75 ? SKIN_OF[look] : HAIR_OF[look];
bool skirts = (wears & ${SKIRT | DRESS}) != 0;
if (opt == ${SKIRT | DRESS}) vCol2 = (wears & ${DRESS}) != 0 ? vec3(-1.0) : aCol2;
else if ((skirts || (wears & ${GOWN}) != 0) && part > 0.5 && part < 2.5 && opt == 0 && aFixed.w < 0.5)
  vCol2 = (wears & ${TIGHTS}) != 0 ? vec3(0.018, 0.016, 0.02) : SKIN_OF[look] * 0.94;
// under an open coat: a pullover or a shirt
if ((wears & ${COAT}) != 0 && opt == 0 && part < 0.5 && color.r > 0.95 && aFixed.w < 0.5)
{
  int k = (look * 5 + int(instanceColor.b * 97.0)) & 3;
  vCol2 = k == 0 ? vec3(0.62, 0.64, 0.66) : k == 1 ? vec3(0.03, 0.035, 0.045) : k == 2 ? vec3(0.09, 0.14, 0.24) : vec3(0.2, 0.21, 0.23);
}
`;
