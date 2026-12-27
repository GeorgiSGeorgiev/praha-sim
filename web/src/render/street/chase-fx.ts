// Rockets, smoke, slicks and burning cars of the agent chase (M9 part 13 B). Everything follows from the time and the
// cues of the simulation (sim/events/chase.ts), so a pause stops it and nothing has to be remembered.
import { CUE, type ChaseView } from '../../sim/events/chase';
import { clamp01, hash } from '../fx/crowd-util';
import type { Stage } from './stage';

const ROCKET_S = 0.9;
const PUFF_S = 7;
/** Colours of looks.ts HEX. */
const GREY = 15;
const DARK = 18;
const BLACK = 1;

export function puff(
  S: Stage,
  x: number,
  y: number,
  z: number,
  size: number,
  hi: number,
  color: number,
  mask = 4,
): void {
  S.kit.put('puff', x, y, z, (x + z) % 6, color, hi, mask, size);
}

/** `t`: seconds since "action". */
export function chaseFx(S: Stage, view: ChaseView, t: number): void {
  const c = view.cues;
  for (let k = 0; k < c.length; k += 7) {
    const [what, from, to, x0, z0, x1, z1] = [
      c[k]!,
      c[k + 1]!,
      c[k + 2]!,
      c[k + 3]!,
      c[k + 4]!,
      c[k + 5]!,
      c[k + 6]!,
    ];
    if (t < from || t > to + PUFF_S) continue;
    const y0 = S.ground(x0, z0);
    const y1 = S.ground(x1, z1);
    if (Number.isNaN(y0) || Number.isNaN(y1)) continue;
    const h = Math.atan2(z1 - z0, x1 - x0);
    if (what === CUE.rocket) {
      const u = (t - from) / ROCKET_S;
      if (u < 1) S.kit.put('rocket', x0 + (x1 - x0) * u, y0 + 0.8, z0 + (z1 - z0) * u, h, 0, 1);
      for (let q = 0; q < 14; q++) {
        const v = q / 14;
        const age = t - from - v * ROCKET_S;
        if (age < 0 || age > 3) continue;
        puff(
          S,
          x0 + (x1 - x0) * v,
          y0 + 0.85 + age * 0.3,
          z0 + (z1 - z0) * v,
          0.35 + age * 0.5,
          0.7 * (1 - age / 3),
          GREY,
        );
      }
    } else if (what === CUE.smoke) {
      for (let q = 0; q < 46; q++) {
        const v = q / 46;
        const age = t - from - v * 1.8;
        if (age < 0 || age > PUFF_S) continue;
        const o = (hash(q, 3) - 0.5) * 3.4;
        const grow = 0.9 + 2.2 * Math.sqrt(age);
        puff(
          S,
          x0 + (x1 - x0) * v - Math.sin(h) * o,
          y0 + 0.5 + grow * 0.3 + age * 0.12,
          z0 + (z1 - z0) * v + Math.cos(h) * o,
          grow,
          clamp01(age * 3) * (1 - age / PUFF_S) * 0.85,
          GREY,
        );
      }
    } else if (what === CUE.slick) {
      const up = clamp01((t - from) * 2) * clamp01((to + PUFF_S - t) / 5);
      for (let q = 0; q < 5; q++) {
        const v = 0.3 + q * 0.14;
        S.kit.put(
          'puff',
          x0 + (x1 - x0) * v,
          y0 + 0.02,
          z0 + (z1 - z0) * v,
          q,
          BLACK,
          up,
          4,
          2.6 + hash(q, 5),
          2.2,
          0.03,
        );
      }
    } else if (what === CUE.steam) {
      // a bonnet pushed in: white steam that thins out
      const go = clamp01((to - t) / 12);
      for (let q = 0; q < 9; q++) {
        const u = ((t - from) * 0.4 + q / 9) % 1;
        if (u * 2.5 > t - from) continue;
        puff(S, x0 + u * 0.8 + (hash(q, 2) - 0.5) * 0.7, y0 + 0.9 + u * 2.6, z0 + (hash(q, 4) - 0.5) * 0.7, 0.25 + u * 1.1, go * 0.7 * (1 - u), 0, 4); // prettier-ignore
      }
    } else blast(S, t - from, to - from, x0, y0, z0);
  }
}

/** A car that blows up: a ball of fire, then flames and a column of smoke that thins out. */
export function blast(S: Stage, t: number, lasts: number, x: number, y: number, z: number): void {
  const go = clamp01((lasts - t) / 9);
  if (t < 1.8)
    for (let q = 0; q < 16; q++) {
      const a = hash(q, 1) * Math.PI * 2;
      const r = (0.4 + 2.8 * hash(q, 2)) * Math.sqrt(t);
      const up = 0.7 + (0.6 + 2.6 * hash(q, 4)) * Math.sqrt(t);
      puff(S, x + Math.cos(a) * r, y + up, z + Math.sin(a) * r, 0.9 + 1.8 * t, 1 - t / 1.8, 0, q % 3 ? 1 : 2);
    }
  if (go <= 0) return;
  for (let q = 0; q < 7; q++) {
    const u = (t * 1.1 + q / 7) % 1;
    const a = hash(q, 6) * Math.PI * 2;
    puff(
      S,
      x + Math.cos(a) * 0.8,
      y + 0.7 + u * 1.5,
      z + Math.sin(a) * 0.5,
      (1 - u) * 1.0 + 0.15,
      go * (1 - u),
      0,
      q % 2 ? 1 : 2,
    );
  }
  for (let q = 0; q < 16; q++) {
    const life = (t * 0.16 + q / 16) % 1;
    if (life * 6.2 > t) continue;
    const lean = life * life * 4;
    puff(
      S,
      x + lean + (hash(q, 7) - 0.5),
      y + 1.5 + life * 11,
      z + lean * 0.4,
      0.9 + life * 3.2,
      go * 0.75 * (1 - life),
      DARK,
    );
  }
}
