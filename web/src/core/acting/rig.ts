// The body of someone who plays a scene (user 2026-12-27: matching moves, blows that land, feet that stand): where the
// hips, the hands and the feet are and how the back, the head and the held thing are turned, as 32 numbers. Worked out
// ahead (bake.ts), drawn by the same joints in the shader (render/agents/person-pose.ts, pose 20). Metres of a person
// of 1.72 m: x ahead, y up, z to the right, the feet's ground at 0. No three.js, no DOM.

export const RIG = 32;
/** Where each number stands; hands and feet take three, and their fourth is something else. */
export const R = {
  hipX: 0,
  hipY: 1,
  hipZ: 2,
  /** The back: forward, turned to the right, over to the right (rad). */
  lean: 3,
  twist: 4,
  side: 5,
  /** The head: down, to the right. */
  nod: 6,
  look: 7,
  handL: 8,
  /** The held thing: up, to the right. */
  aimUp: 11,
  handR: 12,
  aimTo: 15,
  footL: 16,
  toeL: 19,
  footR: 20,
  toeR: 23,
  /** The whole body head over heels about the hips, and over to the right. */
  spin: 24,
  roll: 25,
  /** Which way the elbows point: 0 down and back, 1 out. */
  elbowL: 26,
  elbowR: 27,
} as const;

export const HIP_Y = 0.84;
export const ANKLE_Y = 0.08;
export const LEG_Z = 0.1;
const SHOULDER_Y = 1.4;
const SHOULDER_Z = 0.205;
/** How far a hand and a foot reach from the shoulder and the hip (m). */
export const ARM_M = 0.55;
export const LEG_M = 0.755;

export type Rig = Float32Array;
export type V3 = [number, number, number];
export const newRig = (): Rig => rest(new Float32Array(RIG));

/** At rest: upright, the arms down. */
export function rest(r: Rig): Rig {
  r.fill(0);
  r[R.hipY] = HIP_Y;
  for (const [k, s] of [[R.handL, -1], [R.handR, 1]] as const) { r[k] = 0.03; r[k + 1] = 0.84; r[k + 2] = s * 0.24; } // prettier-ignore
  for (const [k, s] of [[R.footL, -1], [R.footR, 1]] as const) { r[k + 1] = ANKLE_Y; r[k + 2] = s * LEG_Z; } // prettier-ignore
  return r;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A point of the upright trunk (hands at the side at 0.84) where the bent and turned back has it. */
export function onTrunk(r: Rig, x: number, y: number, z: number, out: V3): V3 {
  y -= HIP_Y;
  const t = r[R.twist]! * smooth(0, 0.42, y);
  let [c, s] = [Math.cos(t), Math.sin(t)];
  [x, z] = [x * c - z * s, x * s + z * c];
  [c, s] = [Math.cos(r[R.side]!), Math.sin(r[R.side]!)];
  [y, z] = [y * c - z * s, z * c + y * s];
  [c, s] = [Math.cos(r[R.lean]!), Math.sin(r[R.lean]!)];
  out[0] = x * c + y * s + r[R.hipX]!;
  out[1] = y * c - x * s + r[R.hipY]!;
  out[2] = z + r[R.hipZ]!;
  return out;
}

/** The middle of the head. */
export function headOf(r: Rig, out: V3): V3 {
  const [n, l] = [r[R.nod]!, r[R.look]!];
  const up = 0.13;
  const f = 0.02 + Math.sin(n) * up;
  return onTrunk(r, f * Math.cos(l), 1.46 + Math.cos(n) * up, f * Math.sin(l), out);
}

export const shoulder = (r: Rig, right: boolean, out: V3): V3 =>
  onTrunk(r, 0, SHOULDER_Y, right ? SHOULDER_Z : -SHOULDER_Z, out);

/** Hands given on the trunk (as at rest) are put where the bent back has them. */
export function carryHands(r: Rig): Rig {
  const p: V3 = [0, 0, 0];
  for (const k of [R.handL, R.handR]) {
    onTrunk(r, r[k]!, r[k + 1]!, r[k + 2]!, p);
    r[k] = p[0];
    r[k + 1] = p[1];
    r[k + 2] = p[2];
  }
  return r;
}

/** A hand or a foot no further from its joint than it reaches: where it really is. */
export function within(r: Rig): Rig {
  const p: V3 = [0, 0, 0];
  for (const [k, right] of [
    [R.handL, false],
    [R.handR, true],
  ] as const) {
    // prettier-ignore
    shoulder(r, right, p);
    pull(r, k, p, ARM_M);
  }
  for (const [k, s] of [
    [R.footL, -1],
    [R.footR, 1],
  ] as const) {
    // prettier-ignore
    p[0] = r[R.hipX]!;
    p[1] = r[R.hipY]!;
    // (a leg is solved in its own plane; to the side it just goes)
    p[2] = r[k + 2]!;
    pull(r, k, p, LEG_M);
    r[k + 2] = Math.max(-0.75, Math.min(0.75, r[k + 2]!)) || s * LEG_Z;
  }
  return r;
}
function pull(r: Rig, k: number, p: V3, far: number): void {
  const d = [r[k]! - p[0], r[k + 1]! - p[1], r[k + 2]! - p[2]] as const;
  const len = Math.hypot(...d);
  if (len <= far) return;
  for (let i = 0; i < 3; i++) r[k + i] = p[i]! + (d[i]! * far) / len;
}

export function mix(a: Rig, b: Rig, u: number, out: Rig): Rig {
  for (let i = 0; i < RIG; i++) out[i] = a[i]! + (b[i]! - a[i]!) * u;
  return out;
}
