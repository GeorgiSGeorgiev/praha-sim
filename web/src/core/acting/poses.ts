// What someone does, as a body (rig.ts): standing, walking, aiming, lying. The hands are given on the trunk, the feet as
// they would like to stand; feet.ts puts them on the ground.
import { ANKLE_Y, HIP_Y, LEG_Z, R, rest, type Rig } from './rig';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const ease = (x: number): number => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

export const hands = (
  r: Rig,
  lx: number,
  ly: number,
  lz: number,
  rx: number,
  ry: number,
  rz: number,
): Rig => {
  r[R.handL] = lx;
  r[R.handL + 1] = ly;
  r[R.handL + 2] = lz;
  r[R.handR] = rx;
  r[R.handR + 1] = ry;
  r[R.handR + 2] = rz;
  return r;
};
export const feet = (r: Rig, lx: number, lz: number, rx: number, rz: number): Rig => {
  r[R.footL] = lx;
  r[R.footL + 2] = lz;
  r[R.footR] = rx;
  r[R.footR + 2] = rz;
  return r;
};

/** Upright, breathing, the weight now on one leg, now on the other. */
export function standing(r: Rig, t: number, seed: number): Rig {
  rest(r);
  const w = Math.sin(t * 0.55 + seed);
  r[R.hipZ] = 0.022 * w;
  r[R.hipY] = HIP_Y - 0.012;
  r[R.side] = -0.03 * w;
  r[R.lean] = 0.012 * Math.sin(t * 1.5 + seed);
  r[R.look] = 0.22 * Math.sin(t * 0.37 + seed * 2.1);
  hands(r, 0.05, 0.86, -0.25, 0.05, 0.86, 0.25);
  feet(r, 0.04, -LEG_Z - 0.02, -0.04, LEG_Z + 0.02);
  return r;
}

/** Knees bent, fists up, half turned to the other: what every move starts from and comes back to. */
export function guard(r: Rig, t: number, seed: number): Rig {
  rest(r);
  const b = Math.sin(t * 5.2 + seed);
  r[R.hipY] = 0.765 + 0.012 * b;
  r[R.lean] = 0.14;
  r[R.twist] = 0.26;
  r[R.nod] = 0.06;
  r[R.look] = -0.26;
  hands(r, 0.36, 1.33 + 0.015 * b, -0.06, 0.25, 1.36 - 0.015 * b, 0.12);
  feet(r, 0.23, -0.13, -0.22, 0.14);
  r[R.toeR] = 0.18;
  r[R.elbowL] = r[R.elbowR] = 0.15;
  return r;
}

/** `step`: metres gone on the whole way; `v` m/s. The feet are put down by feet.ts; here the trunk and the arms. */
export function going(r: Rig, step: number, v: number, turn: number): Rig {
  rest(r);
  const run = ease((v - 1.9) / 1.3);
  const cycle = 1.24 + run * 1.1;
  const ph = (step / cycle) * Math.PI * 2;
  const go = clamp(v / 1.1);
  const sw = Math.sin(ph) * go;
  r[R.hipY] = HIP_Y - (0.04 + 0.03 * run + 0.016 * Math.cos(2 * ph)) * go;
  r[R.lean] = (0.035 + 0.17 * run) * go;
  r[R.nod] = -0.1 * run;
  r[R.twist] = 0.1 * sw * (1 + run);
  r[R.side] = clamp(turn * v * 0.09, -0.24, 0.24);
  const [far, high] = [0.17 + 0.09 * run, 0.86 + 0.24 * run];
  hands(
    r,
    0.05 + 0.1 * run + far * sw,
    high + 0.03 * go + 0.12 * run * sw,
    -0.24 + 0.04 * run,
    0.05 + 0.1 * run - far * sw,
    high + 0.03 * go - 0.12 * run * sw,
    0.24 - 0.04 * run,
  );
  return r;
}

/** Both hands on the weapon before the eyes; `up`: how far above the level it points (rad). */
export function aiming(r: Rig, t: number, seed: number, up: number): Rig {
  rest(r);
  r[R.hipY] = 0.785;
  r[R.lean] = 0.07 - 0.3 * up;
  r[R.nod] = 0.05 - 0.4 * up;
  feet(r, 0.21, -0.14, -0.2, 0.14);
  const w = 0.004 * Math.sin(t * 2.3 + seed);
  const [c, s] = [Math.cos(up), Math.sin(up)];
  hands(r, 0.46 * c, 1.4 + 0.47 * s + w - 0.02, -0.025, 0.48 * c, 1.41 + 0.48 * s + w, 0.03);
  r[R.aimUp] = up;
  r[R.elbowL] = r[R.elbowR] = 0.3;
  return r;
}

/** Down on one knee behind something. */
export function ducked(r: Rig, t: number, seed: number, armed: boolean): Rig {
  rest(r);
  r[R.hipY] = 0.44 + 0.006 * Math.sin(t * 2 + seed);
  r[R.lean] = 0.3;
  r[R.nod] = -0.2;
  feet(r, 0.24, -0.13, -0.24, 0.13);
  r[R.footR + 1] = 0.13;
  r[R.toeR] = 0.75;
  if (armed) {
    hands(r, 0.27, 1.2, -0.02, 0.29, 1.22, 0.05);
    r[R.aimUp] = 0.7;
  } else hands(r, 0.34, 1.02, -0.12, 0.3, 1.0, 0.13);
  return r;
}

export function sitting(r: Rig, t: number, seed: number): Rig {
  rest(r);
  r[R.hipY] = 0.48;
  r[R.lean] = 0.05 + 0.012 * Math.sin(t * 1.4 + seed);
  feet(r, 0.4, -0.12, 0.36, 0.12);
  return hands(r, 0.25, 0.98, -0.12, 0.25, 0.98, 0.12);
}

/** Half out of the open door of a car that is pushed along: on the sill, the heels dragging, the back to the cabin. */
export function dragged(r: Rig, t: number, seed: number): Rig {
  rest(r);
  const w = 0.6 * Math.sin(t * 9.3 + seed) + 0.4 * Math.sin(t * 15.1 + seed * 2);
  r[R.hipY] = 0.43 + 0.012 * w;
  r[R.lean] = 0.2;
  r[R.twist] = 0.35;
  r[R.nod] = 0.35;
  r[R.side] = 0.05 * w;
  feet(r, 0.7 + 0.03 * w, -0.13, 0.55 - 0.03 * w, 0.15);
  r[R.toeL] = r[R.toeR] = -0.5;
  // (one hand at the frame of the door, the gun before the chest)
  hands(r, 0.16, 1.02, -0.4, 0.3, 0.98, 0.1);
  r[R.aimUp] = 0.9;
  return r;
}

/** On something that slides: across the way, the knees bent, the arms out, never quite still. */
export function riding(r: Rig, t: number, seed: number): Rig {
  rest(r);
  const w = 0.6 * Math.sin(t * 4.3 + seed) + 0.4 * Math.sin(t * 7.1 + seed * 2);
  const f = Math.sin(t * 3.1 + seed * 1.3);
  r[R.hipY] = 0.6 + 0.02 * f;
  r[R.hipX] = -0.05;
  r[R.lean] = 0.3 + 0.06 * f;
  r[R.side] = 0.1 * w;
  r[R.hipZ] = -0.03 * w;
  // (looks where it goes: over the left shoulder)
  r[R.look] = -1.15;
  r[R.twist] = -0.3;
  feet(r, 0.04, -0.2, 0.0, 0.2);
  hands(r, 0.14, 1.36 - 0.12 * w, -0.72, 0.02 - 0.04 * f, 1.34 + 0.14 * w, 0.72);
  r[R.elbowL] = r[R.elbowR] = 0.2;
  return r;
}

/** In the air: `u` 0–1 from leaving to landing. */
export function flying(r: Rig, u: number): Rig {
  rest(r);
  const k = Math.sin(Math.PI * clamp(u));
  r[R.hipY] = 0.8;
  r[R.lean] = 0.2 + 0.18 * k;
  feet(r, 0.12 + 0.16 * k, -0.13, -0.02 + 0.05 * k, 0.13);
  r[R.footL + 1] = ANKLE_Y + 0.26 * k;
  r[R.footR + 1] = ANKLE_Y + 0.2 * k;
  r[R.toeL] = r[R.toeR] = 0.35 * k;
  hands(r, 0.2, 1.25 + 0.25 * k, -0.5, 0.05, 1.2 + 0.35 * k, 0.52);
  r[R.elbowL] = r[R.elbowR] = 0.5;
  return r;
}

/** Down on the back, the head away from where the blow came from. `s` seconds since; it rolls out and lies still. */
export function falling(r: Rig, s: number, seed: number, t: number): Rig {
  rest(r);
  // the knees give, the hips go down and back, then the shoulders hit, the arms after them
  const sink = ease(s / 0.46);
  const back = ease((s - 0.12) / 0.5);
  const hit = s > 0.56 ? Math.exp(-(s - 0.56) * 5) * Math.abs(Math.sin((s - 0.56) * 11)) : 0;
  const [m, o] = [Math.sin(seed * 5.1), Math.cos(seed * 3.3)];
  r[R.hipY] = HIP_Y + (0.125 - HIP_Y) * sink + 0.03 * hit;
  r[R.hipX] = -0.5 * sink;
  r[R.lean] = -0.25 * Math.sin(Math.min(1, s / 0.2) * 1.57) - 1.5 * back + 0.12 * hit;
  r[R.side] = 0.12 * m * back;
  r[R.nod] = 0.5 * Math.sin(clamp(s / 0.6) * Math.PI) - 0.02;
  r[R.look] = 0.7 * o * ease((s - 0.6) / 0.4);
  const [kl, kr] = [0.16 + 0.1 * m, 0.02 + 0.03 * o];
  feet(r, 0.2 * (1 - sink) + 0.14 * back, -0.13, -0.16 + 0.32 * back, 0.17);
  r[R.footL + 1] = ANKLE_Y + 0.16 * Math.sin(clamp((s - 0.1) / 0.55) * Math.PI) * (0.6 + kl);
  r[R.footR + 1] = ANKLE_Y + 0.3 * Math.sin(clamp((s - 0.05) / 0.6) * Math.PI) * (0.7 + kr);
  r[R.toeL] = -0.5 * back;
  r[R.toeR] = -0.6 * back;
  const out = ease((s - 0.08) / 0.3);
  const lie = ease((s - 0.42) / 0.3);
  // (on the back the ground is at x = -0.1 of the trunk)
  const breath = 0.004 * Math.sin(t * 2.4 + seed);
  hands(
    r,
    0.1 + 0.32 * out - 0.5 * lie,
    0.95 + 0.4 * out - (0.2 + 0.18 * m) * lie,
    -0.26 - 0.26 * out - 0.05 * lie,
    0.08 + 0.35 * out - 0.48 * lie + breath,
    0.95 + 0.45 * out - (0.05 + 0.22 * o) * lie,
    0.26 + 0.28 * out + 0.03 * lie,
  );
  r[R.elbowL] = r[R.elbowR] = out;
  return r;
}
/** How long until someone falling lies still. */
export const FALL_S = 1.15;

/** From lying to standing: up on the hands, a knee, the feet. `u` 0–1. `lying`: how they lay. */
export function rising(r: Rig, u: number, lying: Rig, up: Rig, scratch: Rig): Rig {
  // sat up with a hand on the ground
  rest(scratch);
  scratch[R.hipY] = 0.15;
  scratch[R.hipX] = -0.42;
  scratch[R.lean] = -0.1;
  feet(scratch, 0.12, -0.14, 0.02, 0.16);
  hands(scratch, 0.12, 0.98, -0.2, -0.28, 0.88, 0.32);
  const k = clamp(u) * 3;
  if (k < 1) return blend(lying, scratch, ease(k), r);
  if (k >= 2) {
    crouch(scratch);
    return blend(scratch, up, ease(k - 2), r);
  }
  blend(scratch, crouch(SPARE), ease(k - 1), r);
  return r;
}
const SPARE = new Float32Array(32);
function crouch(r: Rig): Rig {
  rest(r);
  r[R.hipY] = 0.42;
  r[R.hipX] = -0.1;
  r[R.lean] = 0.62;
  feet(r, 0.13, -0.14, -0.14, 0.16);
  r[R.toeR] = 0.6;
  r[R.footR + 1] = 0.12;
  return hands(r, 0.3, 1.02, -0.13, 0.26, 1.06, 0.15);
}
function blend(a: Rig, b: Rig, u: number, out: Rig): Rig {
  for (let i = 0; i < out.length; i++) out[i] = a[i]! + (b[i]! - a[i]!) * u;
  return out;
}

/** Points with a straight arm; `to`: up (rad). */
export function pointing(r: Rig, t: number, seed: number, to: number): Rig {
  standing(r, t, seed);
  const s = 0.01 * Math.sin(t * 5 + seed);
  r[R.handR] = 0.5 * Math.cos(to);
  r[R.handR + 1] = 1.34 + 0.5 * Math.sin(to) + s;
  r[R.handR + 2] = 0.17;
  r[R.look] = 0;
  r[R.twist] = -0.12;
  return r;
}

/** Field glasses in both hands: at the eyes (`up`), or lowered before the chest, ready. */
export function glassing(r: Rig, t: number, seed: number, up: boolean): Rig {
  standing(r, t, seed);
  const s = 0.006 * Math.sin(t * 0.9 + seed);
  r[R.look] = 0;
  r[R.aimUp] = 0.7; // (level: bake.ts turns down what is only carried)
  if (up) {
    r[R.nod] = -0.02;
    r[R.twist] = 0.12 * Math.sin(t * 0.35 + seed);
    return hands(r, 0.174, 1.6 + s, -0.0985, 0.174, 1.6 + s, 0.0985);
  }
  r[R.nod] = 0.06;
  return hands(r, 0.24, 1.14 + s, -0.0985, 0.24, 1.14 + s, 0.0985);
}

export function cheering(r: Rig, t: number, seed: number): Rig {
  standing(r, t, seed);
  const s = Math.sin(t * 3 + seed);
  hands(r, 0.08, 1.84 + 0.04 * s, -0.33 - 0.06 * s, 0.08, 1.84 - 0.04 * s, 0.33 + 0.06 * s);
  r[R.elbowL] = r[R.elbowR] = 0.8;
  return r;
}

/** Over a wall and down through the air. `s` seconds. */
export function toppling(r: Rig, s: number): Rig {
  rest(r);
  r[R.lean] = 0.25 + 0.4 * ease(s / 0.6);
  r[R.spin] = Math.min(3.4, 1.9 * s * s + 0.5 * s);
  const w = Math.sin(s * 9);
  hands(r, 0.3, 1.5 + 0.12 * w, -0.5, 0.25, 1.5 - 0.12 * w, 0.5);
  feet(r, 0.1 + 0.14 * w, -0.14, -0.12 - 0.14 * w, 0.14);
  r[R.footL + 1] = 0.16;
  r[R.footR + 1] = 0.2;
  r[R.elbowL] = r[R.elbowR] = 0.9;
  return r;
}
