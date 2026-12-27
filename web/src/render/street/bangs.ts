// Explosions, rockets and shots of the film sets, in their stages (user 2026-12-27): a flash, a ball of fire that grows
// and turns to soot, a wave of dust over the ground, pieces that fly, bounce and stay, dark smoke that rises and thins
// out, a burnt patch. All of it follows from the seconds since, so a pause stops it and nothing is remembered.
import { clamp01, hash } from '../fx/crowd-util';
import { GLOW } from './glow';
import { SOFT } from './soft';
import type { Stage } from './stage';

const TAU = Math.PI * 2;
const G = 9.81;
const [SOOT, GREY, PALE, DUST] = [0x16120f, 0x6a6660, 0xc9c6c0, 0x9a8d78];
/** What flies off a car, how many. */
const PARTS = ['door', 'bonnet', 'bumper', 'tyre', 'scrap', 'scrap', 'scrap', 'glassbit', 'glassbit', 'scrap', 'glassbit', 'scrap', 'glassbit', 'scrap', 'scrap'] as const; // prettier-ignore

/** Height of what is thrown up at `v` m/s from `y`, after `t`: it bounces, each time to less, and lies. */
export function bounce(v: number, y: number, t: number): { up: number; rest: boolean } {
  let fall = (v + Math.sqrt(v * v + 2 * G * y)) / G;
  if (t < fall) return { up: y + v * t - 0.5 * G * t * t, rest: false };
  let s = t - fall;
  let hit = Math.sqrt(v * v + 2 * G * y);
  for (let k = 0; k < 3; k++) {
    hit *= 0.36;
    fall = (2 * hit) / G;
    if (s < fall) return { up: hit * s - 0.5 * G * s * s, rest: false };
    s -= fall;
  }
  return { up: 0, rest: true };
}

/** A piece that flies: where it is after `t`, turning, then flat on the ground. */
function flying(
  S: Stage,
  name: string,
  x: number,
  y: number,
  z: number,
  t: number,
  way: number,
  out: number,
  v: number,
  seed: number,
  hi: number,
): void {
  const { up, rest } = bounce(v, 0.8, t);
  const far = (out * (1 - Math.exp(-1.5 * Math.min(t, 3)))) / 1.5;
  const [px, pz] = [x + Math.cos(way) * far, z + Math.sin(way) * far];
  const g = S.ground(px, pz);
  const ground = Number.isNaN(g) ? y : g;
  const spin = rest ? 0 : (5 + 7 * hash(seed, 9)) * t;
  S.kit.put(name, px, ground + up + 0.02, pz, way + seed + (rest ? 0 : t * 3), 0, hi);
  if (!rest) S.kit.tilt(name, spin, spin * 0.6);
}

/** A thing blows up. `power` 1: a car; `lasts`: how long it burns; `parts`: pieces fly. */
export function explode(
  S: Stage,
  t: number,
  lasts: number,
  x: number,
  y: number,
  z: number,
  power = 1,
  seed = 1,
  parts = true,
): void {
  const { soft: Q, glow: L } = S;
  const p = power;
  const h = (q: number, k: number): number => hash(q + seed * 37, k);
  if (t < 0 || t > lasts + 14) return;
  // the flash, and its light on everything round it
  if (t < 0.22) {
    const f = 1 - t / 0.22;
    Q.put(SOFT.glow, x, y + 1.2 * p, z, y, 16 * p, 16 * p, 0xfff0c8, 1.6 * f * f, 0, 0);
    Q.put(SOFT.star, x, y + 1.1 * p, z, y, 7 * p, 7 * p, 0xffd890, f, 0, seed * 0.13);
  }
  const burn = clamp01(t * 12) * (Math.exp(-t * 1.5) + 0.34 * clamp01((lasts - t) / 6));
  const flick = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 9.1);
  // (the sun leaves little of its light on the street)
  const seen = 0.38 + 0.62 * L.night;
  L.put(GLOW.pool, x, y + 0.09, z, 0, 34 * p, 34 * p, 0xff8a34, 1.5 * burn * flick * p * seen);
  L.put(GLOW.ball, x, y + 2.4 * p, z, 0, 22 * p, 17 * p, 0xff8a34, 0.55 * burn * flick * seen);
  S.shakes(x, z, p * Math.exp(-t * 3.2) * clamp01(t * 30));
  // the wave: a ring that runs out over the ground, dust after it
  if (t < 0.5)
    L.put(GLOW.pool, x, y + 0.1, z, 0, 60 * p * t + 3, 60 * p * t + 3, 0xfff0dc, 0.55 * seen * (1 - t / 0.5));
  if (t < 3)
    for (let q = 0; q < 34; q++) {
      const a = (q / 34) * TAU + h(q, 1) * 0.2;
      const r = 1 + (9 + 3 * h(q, 2)) * p * (1 - Math.exp(-2.6 * t));
      const wide = (1.2 + 3.4 * (1 - Math.exp(-1.6 * t))) * (0.7 + 0.6 * h(q, 3)) * Math.sqrt(p);
      Q.put(SOFT.smoke, x + Math.cos(a) * r, y + 0.25 + wide * 0.2, z + Math.sin(a) * r, y, wide, wide * 0.62, DUST, 0.6 * clamp01(t * 8) * (1 - t / 3), t / 3, h(q, 4)); // prettier-ignore
    }
  // the ball of fire: it swells, rolls up and burns out to soot
  if (t < 2.4)
    for (let q = 0; q < 44; q++) {
      const late = 0.18 * h(q, 11);
      const life = 1.0 + 0.9 * h(q, 5);
      const u = (t - late) / life;
      if (u < 0 || u >= 1) continue;
      const a = h(q, 1) * TAU;
      const tilt = Math.acos(1 - h(q, 6));
      const r = (0.5 + 2.7 * h(q, 2) ** 0.6) * p * (1 - Math.exp(-5 * (t - late)));
      const wide = (1.5 + 2.6 * h(q, 8)) * p * (0.45 + 0.8 * Math.sqrt(u));
      Q.put(SOFT.fire, x + Math.cos(a) * Math.sin(tilt) * r, y + 0.7 * p + Math.cos(tilt) * r * 0.9 + 2.6 * u * u * p, z + Math.sin(a) * Math.sin(tilt) * r, y, wide, wide, 0xffffff, 1, u, h(q, 7)); // prettier-ignore
    }
  // sparks
  if (t < 1.5)
    for (let q = 0; q < 46; q++) {
      const life = 0.5 + 0.9 * h(q, 21);
      if (t > life) continue;
      const a = h(q, 22) * TAU;
      const [out, v] = [(4 + 11 * h(q, 23)) * p, (3 + 9 * h(q, 24)) * p];
      const slow = Math.exp(-1.2 * t);
      const up = y + 0.8 + v * t - 0.5 * G * t * t;
      if (up < y) continue;
      const [vx, vy, vz] = [Math.cos(a) * out * slow, v - G * t, Math.sin(a) * out * slow];
      const k = (out * (1 - slow)) / 1.2;
      Q.streak(
        x + Math.cos(a) * k,
        up,
        z + Math.sin(a) * k,
        vx * 0.05,
        vy * 0.05,
        vz * 0.05,
        0.05,
        0xffc060,
        1 - t / life,
      );
    }
  if (parts)
    PARTS.forEach((name, q) => {
      // (gone when the set is put back)
      const hi = clamp01((lasts + 12 - t) / 2);
      flying(
        S,
        name,
        x,
        y,
        z,
        t,
        h(q, 31) * TAU,
        (3 + 6.5 * h(q, 32)) * p,
        (3.5 + 5.5 * h(q, 33)) * p,
        q + seed,
        hi,
      );
    });
  fireAt(S, t, lasts, x, y, z, p, seed);
  // what is left on the ground
  L.put(
    GLOW.shade,
    x,
    y + 0.075,
    z,
    seed,
    8.5 * p,
    7.5 * p,
    0,
    0.85 * clamp01(t * 4) * clamp01((lasts + 13 - t) / 3),
  );
}

/** It burns on: tongues over the wreck, a leaning column of dark smoke. */
export function fireAt(
  S: Stage,
  t: number,
  lasts: number,
  x: number,
  y: number,
  z: number,
  p = 1,
  seed = 1,
): void {
  const Q = S.soft;
  const h = (q: number, k: number): number => hash(q + seed * 37, k);
  const go = clamp01((t - 0.3) * 1.5) * clamp01((lasts - t) / 5);
  if (go > 0)
    for (let q = 0; q < 20; q++) {
      const u = (t * (0.85 + 0.5 * h(q, 41)) + q / 20) % 1;
      const a = h(q, 42) * TAU;
      const r = (0.2 + 0.95 * h(q, 43)) * p;
      const wide = (0.9 + 0.9 * h(q, 44)) * p * (0.6 + 0.4 * go) * (1 - 0.45 * u);
      Q.put(SOFT.fire, x + Math.cos(a) * r * 1.3, y + 0.55 * p + u * 2.1 * p, z + Math.sin(a) * r * 0.8, y, wide, wide * 1.5, 0xffffff, go * clamp01(u * 7), 0.12 + 0.72 * u, h(q, 45)); // prettier-ignore
    }
  const puffs = 42;
  const smoke = clamp01((lasts + 9 - t) / 9);
  for (let q = 0; q < puffs; q++) {
    // (each climbs for eight seconds; the first ones leave with the ball of fire)
    const u = ((t - 0.35) / 8 + q / puffs) % 1;
    if (t < 0.35 || u * 8 > t - 0.35) continue;
    const born = t - u * 8;
    const dense = born < 1.6 ? 1 : clamp01((lasts + 1 - born) / 6);
    if (dense <= 0) continue;
    const wide = (1.7 + 5.6 * u ** 0.75) * p * (0.8 + 0.5 * h(q, 51));
    const lean = u * u * 5.5;
    Q.put(SOFT.smoke, x + lean + (h(q, 52) - 0.5) * (1.2 + u * 3) * p, y + (1.5 + 13 * (1 - Math.exp(-1.6 * u))) * p, z + lean * 0.35 + (h(q, 53) - 0.5) * (1.2 + u * 3) * p, y, wide, wide, u < 0.5 ? SOOT : 0x2a2622, smoke * dense * 0.92 * clamp01(u * 14) * (1 - u) ** 0.8, u, h(q, 54)); // prettier-ignore
  }
}

/** Thin smoke of something that smoulders. */
export function smoulder(
  S: Stage,
  t: number,
  lasts: number,
  x: number,
  y: number,
  z: number,
  hex: number,
  much: number,
): void {
  const go = clamp01(t / 2) * clamp01((lasts + 5 - t) / 4);
  const g = S.ground(x, z);
  for (let q = 0; q < 18; q++) {
    const u = (t * 0.15 + q / 18) % 1;
    const wide = 0.6 + 2.2 * u;
    S.soft.put(SOFT.smoke, x + u * 1.6 + (hash(q, 3) - 0.5) * 0.6 * u, y + u * 5, z + (hash(q, 5) - 0.5) * (0.3 + u), g, wide, wide, hex, go * much * clamp01(u * 8) * (1 - u), u, hash(q, 6)); // prettier-ignore
  }
}

/** The flame behind a rocket at (x, y, z) that flies along (ux, uy, uz). */
export function rocketFlame(
  S: Stage,
  t: number,
  x: number,
  y: number,
  z: number,
  ux: number,
  uy: number,
  uz: number,
): void {
  const g = S.ground(x, z);
  for (let q = 0; q < 7; q++) {
    const k = q / 7;
    const back = 0.45 + k * 1.5;
    const w = 0.42 * (1 - k * 0.7) * (0.85 + 0.3 * hash(q + Math.floor(t * 30), 3));
    S.soft.put(
      SOFT.fire,
      x - ux * back,
      y - uy * back,
      z - uz * back,
      g - 1,
      w,
      w,
      0xffffff,
      1,
      0.08 + 0.5 * k,
      hash(q, 5),
    );
  }
}

const FLY_S = 0.9;
/** A rocket: out with a kick of smoke, faster and faster, flame and a trail that hangs in the air. */
export function rocketAt(
  S: Stage,
  t: number,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): void {
  if (t < 0 || t > FLY_S + 5) return;
  const Q = S.soft;
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const far = Math.hypot(dx, dy, dz) || 1;
  const u = Math.min(1, (t / FLY_S) ** 1.7);
  // (it drops a hand's breadth before the motor takes it)
  const at = (k: number): [number, number, number] => [a[0] + dx * k, a[1] + dy * k - 0.12 * Math.sin(Math.min(1, k * 5) * Math.PI), a[2] + dz * k]; // prettier-ignore
  const g = S.ground(a[0], a[2]);
  if (u < 1) {
    const [x, y, z] = at(u);
    S.kit.put('rocket', x, y, z, Math.atan2(dz, dx), 0, 1);
    S.kit.tilt('rocket', Math.asin(dy / far), 0);
    rocketFlame(S, t, x, y, z, dx / far, dy / far, dz / far);
    Q.put(SOFT.glow, x - dx / far, y, z - dz / far, g, 3.4, 3.4, 0xffb050, 0.9, 0, 0);
    S.glow.put(GLOW.pool, x, g + 0.09, z, 0, 9, 9, 0xff9a40, 0.8);
  }
  const n = Math.min(44, Math.ceil(far * 1.6));
  for (let q = 0; q < n; q++) {
    const k = (q + 0.5) / n;
    const age = t - FLY_S * k ** (1 / 1.7);
    if (age < 0 || age > 4.5) continue;
    const [x, y, z] = at(k);
    const w = 0.35 + 1.1 * Math.sqrt(age);
    Q.put(SOFT.smoke, x + age * 0.15 + (hash(q, 7) - 0.5) * 0.3 * age, y + age * 0.22, z + (hash(q, 8) - 0.5) * 0.3 * age, g, w, w, PALE, 0.7 * clamp01(age * 10) * (1 - age / 4.5), age / 4.5, hash(q, 9)); // prettier-ignore
  }
  // the kick
  if (t < 2.4)
    for (let q = 0; q < 14; q++) {
      const v = 1 - Math.exp(-4 * t);
      const o = (hash(q, 12) - 0.5) * 1.5 * v;
      const back = (0.4 + 2.6 * hash(q, 11)) * v;
      const w = 0.5 + 1.5 * Math.sqrt(t);
      Q.put(SOFT.smoke, a[0] - (dx / far) * back - (dz / far) * o, a[1] + 0.3 * t, a[2] - (dz / far) * back + (dx / far) * o, g, w, w, PALE, 0.65 * (1 - t / 2.4), t / 2.4, hash(q, 13)); // prettier-ignore
    }
}

export type P3 = readonly [number, number, number];
/** A shot: the flash at the muzzle, the bullet's line, and what it does where it hits. */
export function shotAt(S: Stage, t: number, a: P3, b: P3, what: string, seed: number): void {
  if (t < 0 || t > 1.8) return;
  const Q = S.soft;
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const far = Math.hypot(dx, dy, dz) || 1;
  const [ux, uy, uz] = [dx / far, dy / far, dz / far];
  const ga = S.ground(a[0], a[2]);
  if (t < 0.075) {
    const f = 1 - t / 0.075;
    Q.put(
      SOFT.star,
      a[0] + ux * 0.09,
      a[1] + uy * 0.09,
      a[2] + uz * 0.09,
      ga,
      0.34,
      0.34,
      0xffc860,
      f,
      0,
      seed * 0.37,
    );
    Q.streak(
      a[0] + ux * 0.17,
      a[1] + uy * 0.17,
      a[2] + uz * 0.17,
      ux * 0.36,
      uy * 0.36,
      uz * 0.36,
      0.07,
      0xffd890,
      f,
    );
    Q.put(SOFT.glow, a[0], a[1], a[2], ga, 1.5, 1.5, 0xffc070, 0.55 * f, 0, 0);
    S.glow.put(GLOW.pool, a[0], ga + 0.09, a[2], 0, 4, 4, 0xffb860, 0.35 * f);
  }
  if (t < 1.4) {
    const w = 0.09 + t * 0.4;
    for (let q = 0; q < 3; q++)
      Q.put(SOFT.smoke, a[0] + ux * (0.1 + 0.14 * q) * (1 + t), a[1] + t * 0.22 + q * 0.02, a[2] + uz * (0.1 + 0.14 * q) * (1 + t), ga - 1, w, w, PALE, 0.4 * (1 - t / 1.4), t / 1.4, hash(q, seed)); // prettier-ignore
  }
  const fly = Math.min(0.07, far / 260);
  if (t < fly) {
    const k = t / fly;
    const len = Math.min(2.2, far * 0.4);
    const m = Math.min(far - len / 2, Math.max(len / 2, k * far));
    Q.streak(
      a[0] + ux * m,
      a[1] + uy * m,
      a[2] + uz * m,
      ux * len,
      uy * len,
      uz * len,
      0.018,
      0xffe6b0,
      0.75,
    );
    return;
  }
  hitAt(S, t - fly, b, [-ux, -uy, -uz], what, seed);
}

/** Sparks off metal, dust and chips off stone, splinters of glass, a puff off somebody's coat. */
function hitAt(S: Stage, t: number, b: P3, off: P3, what: string, seed: number): void {
  const Q = S.soft;
  const g0 = S.ground(b[0], b[2]);
  const g = Number.isNaN(g0) ? b[1] - 1 : Math.min(g0, b[1]);
  const chips =
    what === 'metal' ? 15 : what === 'glass' ? 18 : what === 'stone' ? 8 : what === 'water' ? 12 : 0;
  if (what === 'metal' && t < 0.09) Q.put(SOFT.star, b[0], b[1], b[2], g - 1, 0.3, 0.3, 0xffe0a0, 1 - t / 0.09, 0, seed * 0.7); // prettier-ignore
  for (let q = 0; q < chips; q++) {
    const life = 0.25 + 0.5 * hash(q + seed, 2);
    if (t > life) continue;
    const v = (what === 'metal' ? 4 : 2) * (0.5 + hash(q + seed, 3));
    const [vx, vz] = [
      off[0] * v + (hash(q + seed, 4) - 0.5) * 3.4,
      off[2] * v + (hash(q + seed, 5) - 0.5) * 3.4,
    ];
    const vy = 0.6 + 2.6 * hash(q + seed, 6) - G * t;
    const y = b[1] + (0.6 + 2.6 * hash(q + seed, 6)) * t - 0.5 * G * t * t;
    if (y < g) continue;
    const hex = what === 'metal' ? 0xffb850 : what === 'glass' || what === 'water' ? 0xd8ecf4 : 0x8a7c66;
    const s = what === 'metal' ? 0.035 : 0.02;
    Q.streak(b[0] + vx * t, y, b[2] + vz * t, vx * s, vy * s, vz * s, what === 'metal' ? 0.018 : 0.03, hex, (1 - t / life) * (what === 'metal' ? 1 : 0.9)); // prettier-ignore
  }
  const dust = what === 'stone' ? 1 : what === 'person' ? 0.5 : what === 'glass' ? 0.25 : 0.12;
  if (t < 1.5)
    for (let q = 0; q < 5; q++) {
      const v = 1 - Math.exp(-5 * t);
      const w = (0.16 + 0.75 * v) * (what === 'person' ? 0.55 : 1);
      Q.put(SOFT.smoke, b[0] + off[0] * v * (0.2 + 0.12 * q) + (hash(q + seed, 8) - 0.5) * 0.3 * v, b[1] + (hash(q, 9) - 0.3) * 0.4 * v, b[2] + off[2] * v * (0.2 + 0.12 * q), g - 1, w, w, what === 'person' ? GREY : DUST, dust * (1 - t / 1.5), t / 1.5, hash(q + seed, 10)); // prettier-ignore
    }
}

/** Water thrown up where something falls in: drops in the air, foam on the surface. */
export function splashAt(S: Stage, t: number, lasts: number, x: number, y: number, z: number): void {
  if (t > lasts) return;
  const Q = S.soft;
  for (let q = 0; q < 40; q++) {
    const w = hash(q, 1) * TAU;
    const v = 2.4 + 3.4 * hash(q, 2);
    const h = v * t - 4.9 * t * t;
    if (h < -0.1) continue;
    const r = (0.4 + 1.6 * hash(q, 4)) * t;
    Q.streak(x + Math.cos(w) * r, y + h, z + Math.sin(w) * r, Math.cos(w) * 0.05, (v - 9.8 * t) * 0.05, Math.sin(w) * 0.05, 0.05, 0xd8e4ee, 0.8); // prettier-ignore
  }
  for (let q = 0; q < 14; q++) {
    const w = hash(q, 6) * TAU;
    const r = 0.3 + 1.8 * (1 - Math.exp(-2 * t)) * hash(q, 7);
    const wide = 0.8 + 1.2 * t;
    Q.put(SOFT.smoke, x + Math.cos(w) * r, y + 0.2 + 0.9 * Math.sin(Math.min(1, t) * Math.PI) * hash(q, 8), z + Math.sin(w) * r, y - 0.4, wide, wide * 0.7, 0xdfe8f0, 0.8 * (1 - t / lasts), t / lasts, hash(q, 9)); // prettier-ignore
  }
}
